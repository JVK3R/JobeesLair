// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
//
// Installs one PKG through the console's app-install service. An app may not use that service, so the
// engine sends this program to the payload loader (127.0.0.1:9021), which hands it the rest of the
// connection as standard input and output.
//
// Request lines: "PKI1", the package path, the name the home screen shows while it installs.
// Answers: "ready", then "started <content ID>", then "p <installed bytes> <total bytes> <status>"
// once a second, then "ok" or "fail <code as eight hex digits> <reason>".
// MODIFIED (Jobee'sLair 1.0.2): a package the console refuses for want of room is handed over once more, from a
// web server of this program's own on 127.0.0.1 (see serve below); "ready" is said again before that try, and a
// "p 0 0 <route>" line names it for the app's log.
// MODIFIED (Jobee'sLair 1.0.2, later): every install-service code the console is known to answer is named in the "fail"
// reason; a refusal that only says the service is busy (0x80B2116F, 0x80B2100D, 0x80B2100E) is asked again after 0, 2
// and 5 seconds ("ready" and "p 0 0 retry-<code>" before each); and a finished install is looked for on the drive:
// "p <bytes> <total> verified" when its folder is there, else "p 0 <total> unverified", so the app keeps its copy.
// MODIFIED (Jobee'sLair 1.0.2, Experimental "install while downloading"): request "PKI2" installs from a link, through
// the read-ahead proxy (proxy/pkg_proxy.c) on 127.0.0.1: lines "PKI2", the link, the name, the size (0 when unknown),
// origin connections, ring MiB, the certificate file ("-" for libcurl's own), the User-Agent, the count of headers
// and each "Name: value". Answers as PKI1, plus "p 0 0 stream" when it starts and "stream <served> <fetched> <ring
// bytes> <relinks>" every five seconds. A link that stops working is asked for with "relink"; the app answers
// "url <link>" (or "none"). The program keeps serving after the app closes, until the console has every byte.
// The install code is a function (pkg_install_run) so the download service runs it too (PKG_INSTALLER_LIBRARY).
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <pthread.h>
#include <signal.h>
#include <strings.h>
#include <time.h>
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
// pkg-installer.elf is built without the proxy (PKG_INSTALLER_NO_STREAM): the path installs of today, unchanged;
// pkg-stream.elf and the download service carry it.
#ifndef PKG_INSTALLER_NO_STREAM
#include <curl/curl.h>
#include <poll.h>
#include "proxy/pkg_proxy.h"
#endif
#ifndef PKG_INSTALLER_HOST_TEST
#include <ps5/kernel.h>

int sceUserServiceInitialize(void*);
int sceKernelLoadStartModule(const char*, size_t, const void*, unsigned, void*, int*);
#endif

// The ABI as the console reads it. Sony reads eight bytes past icon_url: anything but zero there makes
// it treat the package as a patch and refuse it (0x80B2116F on 13.60), so the whole block is zeroed.
typedef struct {
  const char *uri, *ex_uri, *playgo_scenario_id, *content_id, *content_name, *icon_url;
  uint64_t tail[8];
} MetaInfo;
typedef struct { char content_id[48]; int type; int platform; } PkgInfo;
typedef struct { char languages[30][8]; char scenario_ids[64][3]; char content_ids[64][48]; char unknown[6480]; } PlayGoInfo;
typedef struct { int32_t code, version; char description[512]; char type[9]; } ErrorInfo;
typedef struct {
  char status[16]; char src_type[8]; uint32_t remain_time;
  uint64_t downloaded, initial_chunk, total; uint32_t promote_progress;
  ErrorInfo error; int32_t local_copy_percent; _Bool copy_only;
  char reserved[256];
} InstallStatus;

// A payload that imports the install library never starts on firmware 12.70 and later, so it is loaded
// by path and its functions are looked up.
static int (*initialize)(void);
static int (*install)(MetaInfo*, PkgInfo*, PlayGoInfo*);
static int (*install_status)(const char*, InstallStatus*);

#ifndef PKG_INSTALLER_HOST_TEST
static int load(void) {
  const int handle = sceKernelLoadStartModule("/system/common/lib/libSceAppInstUtil.sprx", 0, NULL, 0, NULL, NULL);
  if (handle < 0) return handle;
  initialize = (int (*)(void))kernel_dynlib_dlsym(getpid(), (uint32_t)handle, "sceAppInstUtilInitialize");
  install = (int (*)(MetaInfo*, PkgInfo*, PlayGoInfo*))kernel_dynlib_dlsym(getpid(), (uint32_t)handle, "sceAppInstUtilInstallByPackage");
  install_status = (int (*)(const char*, InstallStatus*))kernel_dynlib_dlsym(getpid(), (uint32_t)handle, "sceAppInstUtilGetInstallStatus");
  return initialize && install && install_status ? 0 : -1;
}

static int open_package(const char* path) { return open(path, O_RDONLY); }
#else
// tools/test_pkg_installer.py runs this on the desktop: packages are read under $PKG_TEST_ROOT, and the install
// service is a stand-in. It writes what it was handed to $PKG_TEST_ROOT/install.txt, answers $PKG_TEST_INSTALL
// (a code, 0 when unset) with $PKG_TEST_CONTENT_ID as the content ID it reports, then calls the package playable.
static int sceUserServiceInitialize(void* unused) { (void)unused; return 0; }
static int test_initialize(void) { return 0; }
// 1.0.2: a package handed over by URL ($PKG_TEST_INSTALL_HTTP answers that try) is read back as the console would:
// a path it does not serve, the first four bytes by range, a range past the end and a HEAD, each written down as
// "probe_<name>=<status line>|<body as hex>".
static void test_fetch(FILE* out, const char* uri, const char* name, const char* method, const char* path, const char* extra) {
  unsigned port = 0;
  if (sscanf(uri, "http://127.0.0.1:%u/", &port) != 1) return;
  const int s = socket(AF_INET, SOCK_STREAM, 0);
  struct sockaddr_in to;
  memset(&to, 0, sizeof to);
  to.sin_family = AF_INET; to.sin_port = htons((uint16_t)port); to.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (s < 0 || connect(s, (struct sockaddr*)&to, sizeof to)) { fprintf(out, "probe_%s=unreachable\n", name); if (s >= 0) close(s); return; }
  char request[1024], answer[4096];
  snprintf(request, sizeof request, "%s %s HTTP/1.1\r\nHost: 127.0.0.1\r\n%sConnection: close\r\n\r\n", method, path, extra);
  send(s, request, strlen(request), MSG_NOSIGNAL);
  size_t have = 0;
  for (ssize_t got; have < sizeof answer - 1 && (got = recv(s, answer + have, sizeof answer - 1 - have, 0)) > 0;) have += (size_t)got;
  close(s);
  answer[have] = 0;
  char* end = strstr(answer, "\r\n\r\n");
  char* eol = strstr(answer, "\r\n");
  fprintf(out, "probe_%s=%.*s|", name, eol ? (int)(eol - answer) : 0, answer);
  for (char* byte = end ? end + 4 : answer + have; byte < answer + have; ++byte) fprintf(out, "%02x", (unsigned char)*byte);
  fprintf(out, "\n");
}
static int test_install(MetaInfo* meta, PkgInfo* info, PlayGoInfo* unused) {
  (void)unused;
  char path[2048];
  snprintf(path, sizeof path, "%s/install.txt", getenv("PKG_TEST_ROOT"));
  FILE* file = fopen(path, "a");
  const int http = !strncmp(meta->uri, "http://", 7);
  if (file) {
    fprintf(file, "uri=%s\ncontent_id=%s\nname=%s\n", meta->uri, meta->content_id, meta->content_name);
    if (http) {
      const char* local = strchr(meta->uri + 7, '/');
      test_fetch(file, meta->uri, "other", "GET", "/elsewhere.pkg", "");
      test_fetch(file, meta->uri, "range", "GET", local, "Range: bytes=0-3\r\n");
      test_fetch(file, meta->uri, "past", "GET", local, "Range: bytes=999999999-\r\n");
      test_fetch(file, meta->uri, "head", "HEAD", local, "");
      // 1.0.2: with $PKG_TEST_TAIL, the last bytes too (a read the proxy must fetch, past its first chunk).
      if (getenv("PKG_TEST_TAIL")) test_fetch(file, meta->uri, "tail", "GET", local, "Range: bytes=-4\r\n");
    }
    fclose(file);
  }
  const char* reported = getenv("PKG_TEST_CONTENT_ID");
  if (reported) snprintf(info->content_id, sizeof info->content_id, "%s", reported);
  // A comma list answers one call each, the last answering every call after it.
  const char* code = getenv(http ? "PKG_TEST_INSTALL_HTTP" : "PKG_TEST_INSTALL");
  static int calls[2];
  if (!code) return 0;
  for (int skip = calls[http]++; skip > 0; --skip) {
    const char* comma = strchr(code, ',');
    if (!comma) break;
    code = comma + 1;
  }
  return (int)strtoul(code, NULL, 16);
}
// With $PKG_TEST_PARTIAL set, the first answer is "playable" at half of the bytes (as a big package's is).
static int test_install_status(const char* content_id, InstallStatus* status) {
  (void)content_id;
  static int asked = 0;
  snprintf(status->status, sizeof status->status, "playable");
  status->total = 100;
  // 1.0.2: while $PKG_TEST_ROOT/hold exists, the install is still copying (the download service's busy handover test).
  char hold[2048];
  struct stat held;
  snprintf(hold, sizeof hold, "%s/hold", getenv("PKG_TEST_ROOT"));
  if (!stat(hold, &held)) { snprintf(status->status, sizeof status->status, "downloading"); status->downloaded = 10; return 0; }
  status->downloaded = getenv("PKG_TEST_PARTIAL") && !asked++ ? 50 : 100;
  return 0;
}
static int load(void) {
  initialize = test_initialize; install = test_install; install_status = test_install_status;
  return 0;
}

static int open_package(const char* path) {
  char local[2048];
  snprintf(local, sizeof local, "%s%s", getenv("PKG_TEST_ROOT"), path);
  return open(local, O_RDONLY);
}

// The drive's folders are looked for under $PKG_TEST_ROOT, and a wait is written down ("<seconds>" a line in
// $PKG_TEST_ROOT/waits.txt) instead of waited.
static int folder_exists(const char* path) {
  char local[2048];
  snprintf(local, sizeof local, "%s%s", getenv("PKG_TEST_ROOT"), path);
  struct stat info;
  return !stat(local, &info) && S_ISDIR(info.st_mode);
}

static void wait_seconds(unsigned seconds) {
  char path[2048];
  snprintf(path, sizeof path, "%s/waits.txt", getenv("PKG_TEST_ROOT"));
  FILE* file = fopen(path, "a");
  if (file) { fprintf(file, "%u\n", seconds); fclose(file); }
}
#endif

#ifndef PKG_INSTALLER_HOST_TEST
static int folder_exists(const char* path) {
  struct stat info;
  return !stat(path, &info) && S_ISDIR(info.st_mode);
}

static void wait_seconds(unsigned seconds) { if (seconds) sleep(seconds); }
#endif

// Ten KiB of PlayGo state, kept off the payload's stack.
static PlayGoInfo playgo;

// Where the lines go and the requests come from: the loader's connection, or the download service's pipe.
static int out_fd = STDOUT_FILENO, in_fd = STDIN_FILENO;

static void say(const char* line) {
  size_t size = strlen(line);
  while (size) {
    ssize_t count = write(out_fd, line, size);
    if (count <= 0) return;
    line += count; size -= (size_t)count;
  }
}

static int read_line(char* line, size_t capacity) {
  size_t length = 0;
  for (;;) {
    char byte;
    if (read(in_fd, &byte, 1) != 1) return 0;
    if (byte == '\n') { line[length] = 0; return 1; }
    if (length + 1 >= capacity) return 0;
    line[length++] = byte;
  }
}

static int fail(unsigned code, const char* reason) {
  char line[640];
  snprintf(line, sizeof line, "fail %08x %s\n", code, reason);
  say(line);
  return 1;
}

// MODIFIED (Jobee'sLair 1.0.2): GTA VI's 200 GB package, handed over by its path, was refused with 0x80B21104
// (PlayGo's "no free space") on consoles that installed the same file from the jailbreak's web file manager, which
// hands the console a 127.0.0.1 web address instead. A refusal for want of room (that code, or the app installer's
// own 0x80A30002) is tried once more that way: this program serves the one package, read-only, on the loopback
// address only, under a path no one else knows, for as long as the console reads it.
#define NO_FREE_SPACE 0x80B21104u
#define INSTALLER_NO_SPACE 0x80A30002u
static int no_room(unsigned code) { return code == NO_FREE_SPACE || code == INSTALLER_NO_SPACE; }

// What each code the install service is known to answer means, in plain words for the app's message (the app adds
// the code itself). Our own wording; the codes are the console's.
static const struct { unsigned code; const char* reason; } KNOWN[] = {
  {0x80A30001u, "The console's installer hit an unknown error."},
  {0x80A30002u, "The console has too little free space to install it."},
  {0x80A30003u, "The console's installer did not accept the request."},
  {0x80B2100Du, "The console's installer stayed busy and was not ready for it."},
  {0x80B2100Eu, "The console's installer did not answer in time."},
  {0x80B21104u, "The console has too little free space to install it."},
  {0x80B21121u, "The console wanted to go online for this install."},
  {0x80B21164u, "The package's content ID is not one the console accepts."},
  {0x80B21167u, "The package's content ID does not match the game already installed."},
  {0x80B2116Au, "The base game must be fully installed first."},
  {0x80B2116Eu, "This version does not fit the game installed."},
  {0x80B2116Fu, "The console gave it no install slot (busy, or it took the package for an update)."},
  {0x80B21170u, "This update does not fit the installed game's version."},
};

// The reason for a refusal: the code's own, else `otherwise`.
static const char* explain(unsigned code, const char* otherwise) {
  for (size_t i = 0; i < sizeof KNOWN / sizeof KNOWN[0]; ++i)
    if (KNOWN[i].code == code) return KNOWN[i].reason;
  return otherwise;
}

// Answers that mean the install service is busy, not that the package is wrong: asked again after these waits.
static const unsigned BUSY_WAITS[] = {0, 2, 5};
static int busy(unsigned code) { return code == 0x80B2116Fu || code == 0x80B2100Du || code == 0x80B2100Eu; }

static int served_file = -1;
static off_t served_size = 0;
static char served_path[96];
static int clients = 0;
enum { MAX_CLIENTS = 16, HEADERS_MAX = 8192, CHUNK = 512 * 1024 };

static int send_all(int s, const char* data, size_t size) {
  while (size) {
    ssize_t sent = send(s, data, size, MSG_NOSIGNAL);
    if (sent < 0 && errno == EINTR) continue;
    if (sent <= 0) return 0;
    data += sent; size -= (size_t)sent;
  }
  return 1;
}

// "bytes=a-b", "bytes=a-" or "bytes=-n" of a file of `size` bytes: 1 with [first, last], 0 when unsatisfiable,
// -1 when the header is not one range of bytes (the whole file is sent then, as the standard allows).
static int parse_range(const char* value, off_t size, off_t* first, off_t* last) {
  while (*value == ' ') ++value;
  if (strncasecmp(value, "bytes=", 6)) return -1;
  value += 6;
  if (strchr(value, ',')) return -1;
  char* end = NULL;
  if (*value == '-') {
    unsigned long long tail = strtoull(value + 1, &end, 10);
    if (end == value + 1 || !tail) return -1;
    if (!size) return 0;
    *first = (off_t)tail >= size ? 0 : size - (off_t)tail;
    *last = size - 1;
    return 1;
  }
  unsigned long long a = strtoull(value, &end, 10);
  if (end == value || *end != '-') return -1;
  const char* second = end + 1;
  unsigned long long b = (unsigned long long)size - 1;
  if (*second && *second != '\r' && *second != ' ') {
    b = strtoull(second, &end, 10);
    if (end == second || b < a) return -1;
  }
  if (!size || a >= (unsigned long long)size) return 0;
  *first = (off_t)a;
  *last = b >= (unsigned long long)size ? size - 1 : (off_t)b;
  return 1;
}

// One header's value in a request's headers (after the request line), or NULL.
static const char* header(const char* headers, const char* name) {
  const size_t length = strlen(name);
  for (const char* line = strstr(headers, "\r\n"); line; line = strstr(line + 2, "\r\n")) {
    if (!strncasecmp(line + 2, name, length) && line[2 + length] == ':') return line + 3 + length;
  }
  return NULL;
}

// Answers one request; 1 to keep the connection for the next.
static int answer(int s, char* request, char* buffer) {
  char method[8] = {0}, target[512] = {0};
  if (sscanf(request, "%7s %511s", method, target) != 2) return 0;
  char* query = strchr(target, '?');
  if (query) *query = 0;
  const int head = !strcmp(method, "HEAD");
  const char* connection = header(request, "Connection");
  const int keep = !(connection && !strncasecmp(connection + strspn(connection, " "), "close", 5));
  char line[512];
  if (!head && strcmp(method, "GET")) {
    snprintf(line, sizeof line, "HTTP/1.1 405 Method Not Allowed\r\nAllow: GET, HEAD\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    send_all(s, line, strlen(line));
    return 0;
  }
  if (strcmp(target, served_path)) {
    snprintf(line, sizeof line, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n%s\r\n", keep ? "" : "Connection: close\r\n");
    return send_all(s, line, strlen(line)) && keep;
  }
  off_t first = 0, last = served_size - 1;
  const char* range = header(request, "Range");
  const int ranged = range ? parse_range(range, served_size, &first, &last) : -1;
  if (ranged == 0) {
    snprintf(line, sizeof line, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */%lld\r\nContent-Length: 0\r\n%s\r\n",
             (long long)served_size, keep ? "" : "Connection: close\r\n");
    return send_all(s, line, strlen(line)) && keep;
  }
  if (ranged < 0) { first = 0; last = served_size - 1; }
  const long long length = served_size ? (long long)(last - first + 1) : 0;
  if (ranged > 0) {
    snprintf(line, sizeof line, "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n"
             "Content-Range: bytes %lld-%lld/%lld\r\nContent-Length: %lld\r\n%s\r\n",
             (long long)first, (long long)last, (long long)served_size, length, keep ? "" : "Connection: close\r\n");
  } else {
    snprintf(line, sizeof line, "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n"
             "Content-Length: %lld\r\n%s\r\n", length, keep ? "" : "Connection: close\r\n");
  }
  if (!send_all(s, line, strlen(line))) return 0;
  if (head) return keep;
  for (off_t at = first; at <= last && length;) {
    const size_t want = (size_t)(last - at + 1 < CHUNK ? last - at + 1 : CHUNK);
    const ssize_t got = pread(served_file, buffer, want, at);
    if (got < 0 && errno == EINTR) continue;
    if (got <= 0 || !send_all(s, buffer, (size_t)got)) return 0;
    at += got;
  }
  return keep;
}

static void* client(void* argument) {
  const int s = (int)(intptr_t)argument;
  char* request = malloc(HEADERS_MAX + 1);
  char* buffer = malloc(CHUNK);
  size_t have = 0;
  while (request && buffer) {
    char* end = NULL;
    while (!(end = (request[have] = 0, strstr(request, "\r\n\r\n")))) {
      if (have >= HEADERS_MAX) goto done;
      const ssize_t got = recv(s, request + have, HEADERS_MAX - have, 0);
      if (got < 0 && errno == EINTR) continue;
      if (got <= 0) goto done;
      have += (size_t)got;
    }
    // The headers end here; what follows them is the next request (these have no bodies).
    end[2] = 0;
    const size_t used = (size_t)(end + 4 - request);
    if (!answer(s, request, buffer)) break;
    memmove(request, request + used, have - used);
    have -= used;
  }
done:
  free(request);
  free(buffer);
  close(s);
  __atomic_fetch_sub(&clients, 1, __ATOMIC_SEQ_CST);
  return NULL;
}

static void* listener(void* argument) {
  const int server = (int)(intptr_t)argument;
  for (;;) {
    const int s = accept(server, NULL, NULL);
    if (s < 0) { if (errno == EINTR || errno == ECONNABORTED) continue; usleep(100000); continue; }
    const int room = __atomic_add_fetch(&clients, 1, __ATOMIC_SEQ_CST) <= MAX_CLIENTS;
    // A connection the console leaves idle for two minutes is closed; it opens another when it reads on.
    struct timeval idle = {120, 0};
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &idle, sizeof idle);
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &idle, sizeof idle);
#ifdef SO_NOSIGPIPE
    const int one = 1;
    setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
#endif
    pthread_t thread;
    if (!room || pthread_create(&thread, NULL, client, (void*)(intptr_t)s)) {
      close(s);
      __atomic_fetch_sub(&clients, 1, __ATOMIC_SEQ_CST);
      continue;
    }
    pthread_detach(thread);
  }
  return NULL;
}

// Starts serving `path` and writes its address into `uri`; 0 when it could not.
static int serve(const char* path, const char* content_id, char* uri, size_t capacity) {
  served_file = open_package(path);
  struct stat info;
  if (served_file < 0 || fstat(served_file, &info) || info.st_size <= 0) return 0;
  served_size = info.st_size;
  // A path no other program on the console can guess.
  unsigned long long token = (unsigned long long)time(NULL) ^ ((unsigned long long)getpid() << 32);
  const int entropy = open("/dev/urandom", O_RDONLY);
  if (entropy >= 0) { unsigned long long bytes = 0; if (read(entropy, &bytes, sizeof bytes) == (ssize_t)sizeof bytes) token ^= bytes; close(entropy); }
  snprintf(served_path, sizeof served_path, "/%016llx/%s.pkg", token, content_id[0] ? content_id : "package");
  const int server = socket(AF_INET, SOCK_STREAM, 0);
  if (server < 0) return 0;
  struct sockaddr_in address;
  memset(&address, 0, sizeof address);
  address.sin_family = AF_INET;
  address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  socklen_t length = sizeof address;
  if (bind(server, (struct sockaddr*)&address, sizeof address) || listen(server, MAX_CLIENTS) ||
      getsockname(server, (struct sockaddr*)&address, &length)) { close(server); return 0; }
  pthread_t thread;
  if (pthread_create(&thread, NULL, listener, (void*)(intptr_t)server)) { close(server); return 0; }
  pthread_detach(thread);
  snprintf(uri, capacity, "http://127.0.0.1:%u%s", (unsigned)ntohs(address.sin_port), served_path);
  return 1;
}

// One install call, asked again while the service only says it is busy. Each try starts from cleared answers.
static int install_retrying(MetaInfo* meta, PkgInfo* info) {
  for (size_t attempt = 0;; ++attempt) {
    memset(info, 0, sizeof *info);
    memset(&playgo, 0, sizeof playgo);
    const int result = install(meta, info, &playgo);
    if (!result || !busy((unsigned)result) || attempt >= sizeof BUSY_WAITS / sizeof BUSY_WAITS[0]) return result;
    // "ready" again, so the app waits on this try as long as on the first.
    char line[64];
    snprintf(line, sizeof line, "ready\np 0 0 retry-%08x\n", (unsigned)result);
    say(line);
    wait_seconds(BUSY_WAITS[attempt]);
  }
}

// After the console calls an install done, its folder is looked for: a game's (or an update's) under the title ID,
// on the internal drive or an extended one; a DLC's under the title ID and its label. A license-only DLC has no
// folder, so it is not looked for. 1 found, 0 not found, -1 not looked for.
enum { CONTENT_DLC = 0x1B, CONTENT_DLC_LICENSE = 0x1C };
static int installed(const char* content_id, unsigned content_type) {
  // XXYYYY-TTTTNNNNN_00-LABEL: the title ID at 7, the label at 20.
  if (strlen(content_id) != 36 || content_id[6] != '-' || content_id[19] != '-') return -1;
  if (content_type == CONTENT_DLC_LICENSE) return -1;
  char title[10], label[17], path[160];
  memcpy(title, content_id + 7, 9); title[9] = 0;
  memcpy(label, content_id + 20, 16); label[16] = 0;
  static const char* const drives[] = {"", "/mnt/ext0", "/mnt/ext1"};
  static const char* const kinds[] = {"app", "patch"};
  for (size_t d = 0; d < sizeof drives / sizeof drives[0]; ++d) {
    snprintf(path, sizeof path, "%s/user/addcont/%s/%s", drives[d], title, label);
    if (folder_exists(path)) return 1;
    if (content_type == CONTENT_DLC) continue;
    for (size_t k = 0; k < sizeof kinds / sizeof kinds[0]; ++k) {
      snprintf(path, sizeof path, "%s/user/%s/%s", drives[d], kinds[k], title);
      if (folder_exists(path)) return 1;
    }
  }
  if (content_type == CONTENT_DLC) return 0;
  snprintf(path, sizeof path, "/user/appmeta/%s", title);
  return folder_exists(path);
}

// "ok", after saying whether the install was found on the drive. Not found within ten seconds, the bytes are reported
// as none so the app keeps its copy of the package (it deletes it only for every byte in).
static int finished(const char* content_id, unsigned content_type, uint64_t done, uint64_t total) {
  int found = installed(content_id, content_type);
  for (int waited = 0; found == 0 && waited < 10; ++waited) {
    wait_seconds(1);
    found = installed(content_id, content_type);
  }
  char line[96];
  if (found > 0) snprintf(line, sizeof line, "p %llu %llu verified\nok\n", (unsigned long long)done, (unsigned long long)total);
  else if (found == 0) snprintf(line, sizeof line, "p 0 %llu unverified\nok\n", (unsigned long long)total);
  else snprintf(line, sizeof line, "ok\n");
  say(line);
  return 0;
}

// This program runs with every right, so it installs only a .pkg or .fpkg named plainly under a drive's root.
static int allowed(const char* path) {
  const size_t length = strlen(path);
  return (!strncmp(path, "/data/", 6) || !strncmp(path, "/mnt/usb", 8) || !strncmp(path, "/mnt/ext", 8))
    && ((length > 4 && !strcmp(path + length - 4, ".pkg")) || (length > 5 && !strcmp(path + length - 5, ".fpkg")))
    && !strstr(path, "/../") && !strstr(path, "//");
}

// ---- 1.0.2: install while downloading ------------------------------------------------------------------------
#ifndef PKG_INSTALLER_NO_STREAM

static pthread_mutex_t relink_lock = PTHREAD_MUTEX_INITIALIZER;
// Set as the install ends: a relink still waiting for its answer gives up, so the proxy can stop.
static volatile int stream_stopping;

// The proxy found the link refused: the app is asked for another ("relink"), and its answer read ("url <link>" or
// "none"). With the app gone (its connection closed) there is none.
static char* ask_link(void* context, const char* old) {
  (void)context; (void)old;
  pthread_mutex_lock(&relink_lock);
  say("relink\n");
  char answer[4200];
  char* fresh = NULL;
  // Waits for the answer a second at a time (the app may be closed, or the install over).
  for (int waited = 0; !stream_stopping && waited < 30 * 60; ++waited) {
    struct pollfd wait_for = {in_fd, POLLIN, 0};
    const int ready = poll(&wait_for, 1, 1000);
    if (ready < 0 && errno != EINTR) break;
    if (ready <= 0) continue;
    if (read_line(answer, sizeof answer) && !strncmp(answer, "url http", 8)) fresh = strdup(answer + 4);
    break;
  }
  pthread_mutex_unlock(&relink_lock);
  return fresh;
}

static void proxy_log(void* context, const char* text) {
  (void)context;
  char line[600];
  snprintf(line, sizeof line, "p 0 0 log %s\n", text);
  // One line, no breaks: the app reads them as status words.
  for (char* c = line + 4; c[1]; ++c) if (*c == '\n' || *c == '\r') *c = ' ';
  say(line);
}

static jl_proxy* stream_proxy;
static time_t stream_said;

static void stream_line(int force) {
  if (!stream_proxy) return;
  const time_t now = time(NULL);
  if (!force && now - stream_said < 5) return;
  stream_said = now;
  jl_proxy_stats stats;
  jl_proxy_stats_get(stream_proxy, &stats);
  char line[160];
  snprintf(line, sizeof line, "stream %llu %llu %llu %u\n", (unsigned long long)stats.served, (unsigned long long)stats.fetched,
           (unsigned long long)stats.ring_bytes, stats.relinks);
  say(line);
}

static int stream_end(int result) {
  stream_stopping = 1;
  stream_line(1);
  jl_proxy_stop(stream_proxy);
  stream_proxy = NULL;
  return result;
}

#else
typedef struct jl_proxy jl_proxy;
static jl_proxy* stream_proxy;
static void stream_line(int force) { (void)force; }
static int stream_end(int result) { return result; }
#endif

int pkg_install_run(int input, int output) {
  in_fd = input; out_fd = output;
  stream_proxy = NULL;
#ifndef PKG_INSTALLER_NO_STREAM
  stream_stopping = 0;
#endif
  char magic[8], path[4200], name[256], line[640];
  if (!read_line(magic, sizeof magic) || (strcmp(magic, "PKI1") && strcmp(magic, "PKI2")) || !read_line(path, sizeof path) ||
      !read_line(name, sizeof name)) return 1;
  const int streaming = !strcmp(magic, "PKI2");
  char header[0x80 + 1] = {0};
  ssize_t got = 0;
  int ps5 = 0;
  char stream_uri[600] = {0};
  if (streaming) {
#ifdef PKG_INSTALLER_NO_STREAM
    return fail(0, "This installer installs files only.");
#else
    char size_line[32], connections_line[16], ring_line[16], ca[512], agent[256], count_line[16];
    static char headers[JL_PROXY_MAX_HEADERS][2048];
    if (!read_line(size_line, sizeof size_line) || !read_line(connections_line, sizeof connections_line) ||
        !read_line(ring_line, sizeof ring_line) || !read_line(ca, sizeof ca) || !read_line(agent, sizeof agent) ||
        !read_line(count_line, sizeof count_line)) return 1;
    jl_proxy_options options;
    memset(&options, 0, sizeof options);
    const unsigned count = (unsigned)strtoul(count_line, NULL, 10);
    if (count > JL_PROXY_MAX_HEADERS) return fail(0, "Too many headers for the package link.");
    for (unsigned i = 0; i < count; ++i) {
      if (!read_line(headers[i], sizeof headers[i])) return 1;
      options.headers[i] = headers[i];
    }
    options.header_count = count;
    if (strncmp(path, "http://", 7) && strncmp(path, "https://", 8)) return fail(0, "The package link is not a web address.");
    options.url = path;
    options.size = strtoull(size_line, NULL, 10);
    options.connections = (unsigned)strtoul(connections_line, NULL, 10);
    const unsigned ring_mib = (unsigned)strtoul(ring_line, NULL, 10);
    options.chunk_bytes = 8u << 20;
    options.ring_chunks = ring_mib >= 16 ? ring_mib / 8 : 12;
    options.ca_path = strcmp(ca, "-") ? ca : NULL;
    options.user_agent = agent[0] ? agent : NULL;
    options.name = "package.pkg";
    options.relink = ask_link;
    options.log = proxy_log;
    signal(SIGPIPE, SIG_IGN);
    curl_global_init(CURL_GLOBAL_DEFAULT);
    char error[256];
    say("p 0 0 stream\n");
    if (jl_proxy_start(&options, &stream_proxy, stream_uri, sizeof stream_uri, error, sizeof error)) {
      snprintf(line, sizeof line, "The package link could not be read ahead: %s.", error);
      return fail(0, line);
    }
    got = jl_proxy_read(stream_proxy, 0, header, sizeof header - 1);
    ps5 = got == (ssize_t)sizeof header - 1 && !memcmp(header, "\x7F" "FIH", 4);
    if (ps5) {
      uint64_t offset = 0;
      for (int i = 7; i >= 0; --i) offset = offset << 8 | (unsigned char)header[0x58 + i];
      memset(header, 0, sizeof header);
      got = offset >= sizeof header && offset < ((uint64_t)1 << 40) ? jl_proxy_read(stream_proxy, offset, header, sizeof header - 1) : -1;
    }
    if (got != (ssize_t)sizeof header - 1 || memcmp(header, "\x7F" "CNT", 4)) return stream_end(fail(0, "The file is not a PS4 or PS5 package."));
#endif
  } else {
  if (!allowed(path)) return fail(0, "The package path is not allowed.");

  // A PKG starts with \x7FCNT and names its content ID at 0x40.
  // MODIFIED (Jobee'sLair 0.5.3): a PS5 package starts with \x7FFIH instead and carries a CNT header of the same
  // kind further in, at the offset it keeps at 0x58 (little-endian); its content ID is read from there.
  // MODIFIED (Jobee'sLair 1.0.2, later): read on to the content type at 0x74 (big-endian), which tells a DLC.
  const int file = open_package(path);
  if (file < 0) return fail(0, "The package could not be opened.");
  got = read(file, header, sizeof header - 1);
  ps5 = got == (ssize_t)sizeof header - 1 && !memcmp(header, "\x7F" "FIH", 4);
  if (ps5) {
    uint64_t offset = 0;
    for (int i = 7; i >= 0; --i) offset = offset << 8 | (unsigned char)header[0x58 + i];
    memset(header, 0, sizeof header);
    got = offset >= sizeof header && offset < ((uint64_t)1 << 40) ? pread(file, header, sizeof header - 1, (off_t)offset) : -1;
  }
  close(file);
  if (got != (ssize_t)sizeof header - 1 || memcmp(header, "\x7F" "CNT", 4)) return fail(0, "The file is not a PS4 or PS5 package.");
  }
  char content_id[37];
  memcpy(content_id, header + 0x40, 36);
  content_id[36] = 0;
  unsigned content_type = 0;
  for (int i = 0; i < 4; ++i) content_type = content_type << 8 | (unsigned char)header[0x74 + i];
  say("ready\n");

  (void)sceUserServiceInitialize(NULL);
  int result = load();
  if (result) return stream_end(fail((unsigned)result, "The install library could not be loaded."));
  if ((result = initialize())) return stream_end(fail((unsigned)result, "The install service did not start."));

  // The service reads internal-drive packages through its /user view of /data.
  char uri[1100];
  if (streaming) snprintf(uri, sizeof uri, "%s", stream_uri);
  else snprintf(uri, sizeof uri, strncmp(path, "/data/", 6) ? "%s" : "/user%s", path);
  MetaInfo meta;
  memset(&meta, 0, sizeof meta);
  // A PS5 package goes in with no content ID, as ezRemote's installer (ps5-ezremote-dpi) hands them over; its
  // own ID is only for following the install.
  meta.uri = uri; meta.ex_uri = ""; meta.playgo_scenario_id = ""; meta.content_id = ps5 ? "" : content_id;
  meta.content_name = name; meta.icon_url = "";
  PkgInfo info;
  // 1.0.2: the app may close while the console still reads the package from here: a write to its closed connection
  // must not end this program.
  signal(SIGPIPE, SIG_IGN);
  int served = streaming;
  if (streaming && (result = install_retrying(&meta, &info))) {
    const unsigned refused = (unsigned)result;
    return stream_end(fail(refused, explain(refused, "The console refused the package.")));
  }
  if (!streaming && (result = install_retrying(&meta, &info))) {
    const unsigned refused = (unsigned)result;
    if (!no_room(refused)) return fail(refused, explain(refused, "The console refused the package."));
    // Said again so the app waits on this try as long as on the first.
    char address[256];
    if (!serve(path, ps5 ? "" : content_id, address, sizeof address)) { say("p 0 0 http-unavailable\n"); return fail(refused, explain(refused, "The console refused the package.")); }
    say("ready\np 0 0 http\n");
    snprintf(uri, sizeof uri, "%s", address);
    if ((result = install_retrying(&meta, &info))) {
      snprintf(line, sizeof line, "p 0 0 http-%08x\n", (unsigned)result);
      say(line);
      // The first answer is the one the app explains (no room); this one is only logged.
      const unsigned reported = no_room((unsigned)result) ? (unsigned)result : refused;
      return fail(reported, explain(reported, "The console refused the package."));
    }
    served = 1;
  }
  info.content_id[sizeof info.content_id - 1] = 0;
  const char* installing = info.content_id[0] ? info.content_id : content_id;
  snprintf(line, sizeof line, "started %s\n", installing);
  say(line);

  // The console installs in the background; its status names the stage until the game is playable.
  // A status that stays unreadable once the bytes are all in means the install finished and left the queue.
  // 1.0.2: a package served from here must be served until the console has every byte: "playable" comes before
  // that, so the install is followed to the end, and given up only after two hours without a byte coming in.
  int unreadable = 0, still = 0, was_playable = 0;
  uint64_t done = 0, total = 0;
  for (;;) {
    sleep(1);
    if (served && ++still > 2 * 60 * 60) return stream_end(fail(0, "The install stopped moving; check the console's Downloads."));
    InstallStatus status;
    memset(&status, 0, sizeof status);
    if ((result = install_status(installing, &status))) {
      // 1.0.2 QA: a served install may leave the queue between two reads near its end: a minute, not 10 s, and a game the
      // console last called playable ends "ok" (the app keeps its files: it deletes them only for every byte in).
      if (++unreadable >= (served ? 60 : 10)) {
        if ((total && done >= total) || (served && was_playable)) return stream_end(finished(installing, content_type, done, total));
        return stream_end(fail((unsigned)result, "The install status could not be read."));
      }
      continue;
    }
    unreadable = 0;
    status.status[sizeof status.status - 1] = 0;
    if (status.downloaded != done) still = 0;
    done = status.downloaded; total = status.total;
    if (!strcmp(status.status, "playable")) was_playable = 1;
    snprintf(line, sizeof line, "p %llu %llu %s\n", (unsigned long long)done, (unsigned long long)total, status.status);
    say(line);
    stream_line(0);
#ifndef PKG_INSTALLER_NO_STREAM
    // 1.0.2: a link the proxy could not get back stops the install once the console has waited ten minutes on it.
    if (stream_proxy && still > 10 * 60) {
      jl_proxy_stats stats;
      jl_proxy_stats_get(stream_proxy, &stats);
      if (stats.failed) return stream_end(fail(0, "The package link stopped working; download it instead."));
    }
#endif
    if (status.error.code) {
      status.error.description[sizeof status.error.description - 1] = 0;
      const unsigned code = (unsigned)status.error.code;
      return stream_end(fail(code, status.error.description[0] ? status.error.description : explain(code, "The install failed.")));
    }
    const int whole = !strcmp(status.status, "completed") || (total && done >= total);
    if (!strcmp(status.status, "completed") || (!strcmp(status.status, "playable") && (!served || whole)))
      return stream_end(finished(installing, content_type, done, total));
    if (!strcmp(status.status, "error")) return stream_end(fail(0, "The install failed."));
  }
}

#ifndef PKG_INSTALLER_LIBRARY
int main(void) { return pkg_install_run(STDIN_FILENO, STDOUT_FILENO); }
#endif
