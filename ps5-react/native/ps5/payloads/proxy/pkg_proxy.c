// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The read-ahead proxy for "install while downloading" (see pkg_proxy.h). Own code.
#include "pkg_proxy.h"

#include <arpa/inet.h>
#include <ctype.h>
#include <curl/curl.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

enum { FREE, WANTED, FETCHING, READY, FAILED };
enum { MAX_CONNECTIONS = 16, MAX_CLIENTS = 32, HEADERS_MAX = 8192, SEND_CHUNK = 256 * 1024, TRIES = 6 };

typedef struct {
  int64_t chunk;       // -1 when free
  int state;
  size_t filled, length;
  char* data;
  unsigned readers;    // readers waiting on or copying from it: never let go while > 0
  uint64_t used;       // when a reader last asked for it (for letting go the least recently used)
  unsigned tries;
} Slot;

struct jl_proxy {
  jl_proxy_options options;
  char* url;           // the link now (relinks replace it)
  unsigned link_generation;
  int relinking;
  char* header_copies[JL_PROXY_MAX_HEADERS];
  char path[160];
  uint64_t size;
  size_t chunk;
  unsigned ring_chunks;
  Slot* slots;
  pthread_mutex_t mutex;
  pthread_cond_t changed, work;
  pthread_t workers[MAX_CONNECTIONS];
  unsigned worker_count;
  pthread_t listener;
  int listening;       // the listener thread runs
  int server;
  int client_fds[MAX_CLIENTS];
  unsigned clients;
  int stopping;
  uint64_t clock;      // a counter for Slot.used
  jl_proxy_stats stats;
  int permanent;       // the origin no longer serves this file: every read fails
};

static void logf_(jl_proxy* p, const char* format, ...) {
  if (!p->options.log) return;
  char line[512];
  va_list args;
  va_start(args, format);
  vsnprintf(line, sizeof line, format, args);
  va_end(args);
  p->options.log(p->options.context, line);
}

static void set_error(char* error, size_t capacity, const char* format, ...) {
  if (!error || !capacity) return;
  va_list args;
  va_start(args, format);
  vsnprintf(error, capacity, format, args);
  va_end(args);
}

// ---- Parsing ---------------------------------------------------------------------------------------------

int jl_proxy_parse_range(const char* value, uint64_t size, uint64_t* first, uint64_t* last) {
  while (*value == ' ') ++value;
  if (strncasecmp(value, "bytes=", 6)) return -1;
  value += 6;
  while (*value == ' ') ++value;
  if (strchr(value, ',')) return -1;
  char* end = NULL;
  if (*value == '-') {
    if (!isdigit((unsigned char)value[1])) return -1;
    unsigned long long tail = strtoull(value + 1, &end, 10);
    if (!tail) return 0;
    if (!size) return 0;
    *first = tail >= size ? 0 : size - tail;
    *last = size - 1;
    return 1;
  }
  if (!isdigit((unsigned char)*value)) return -1;
  unsigned long long a = strtoull(value, &end, 10);
  if (*end != '-') return -1;
  const char* second = end + 1;
  unsigned long long b = size ? size - 1 : 0;
  if (*second && *second != '\r' && *second != ' ') {
    if (!isdigit((unsigned char)*second)) return -1;
    b = strtoull(second, &end, 10);
    if (b < a) return -1;
  }
  if (!size || a >= size) return 0;
  *first = a;
  *last = b >= size ? size - 1 : b;
  return 1;
}

int jl_proxy_content_range(const char* value, uint64_t* first, uint64_t* last, uint64_t* total) {
  while (*value == ' ') ++value;
  if (strncasecmp(value, "bytes ", 6)) return 0;
  unsigned long long a, b, t;
  if (sscanf(value + 6, "%llu-%llu/%llu", &a, &b, &t) != 3 || b < a || b >= t) return 0;
  *first = a; *last = b; *total = t;
  return 1;
}

// ---- The origin -------------------------------------------------------------------------------------------

typedef struct {
  jl_proxy* proxy;
  Slot* slot;          // NULL for the size probe
  uint64_t start;      // the first byte asked for
  long status;
  int range_ok;        // Content-Range starts where asked, with the right total
  uint64_t total;      // from Content-Range
  unsigned retry_after;
  int stop;            // the write callback ended the transfer on purpose
} Fetch;

static size_t on_header(char* data, size_t size, size_t count, void* user) {
  Fetch* f = user;
  const size_t length = size * count;
  char line[512];
  const size_t n = length < sizeof line - 1 ? length : sizeof line - 1;
  memcpy(line, data, n);
  line[n] = 0;
  if (!strncmp(line, "HTTP/", 5)) {
    // A new response (after a redirect): forget the last one's headers.
    const char* space = strchr(line, ' ');
    f->status = space ? strtol(space + 1, NULL, 10) : 0;
    f->range_ok = 0; f->total = 0; f->retry_after = 0;
  } else if (!strncasecmp(line, "content-range:", 14)) {
    uint64_t a, b, t;
    if (jl_proxy_content_range(line + 14, &a, &b, &t)) { f->range_ok = a == f->start; f->total = t; }
  } else if (!strncasecmp(line, "retry-after:", 12)) {
    f->retry_after = (unsigned)strtoul(line + 12, NULL, 10);
  }
  return length;
}

static size_t on_body(char* data, size_t size, size_t count, void* user) {
  Fetch* f = user;
  const size_t length = size * count;
  jl_proxy* p = f->proxy;
  // The probe wants one byte of a range; a server sending the whole file instead is stopped at once.
  if (!f->slot) { if (f->status != 206) { f->stop = 1; return 0; } return length; }
  // Only a range that starts where asked, of the same file, is written into the ring.
  if (f->status != 206 || !f->range_ok || f->total != p->size) { f->stop = 1; return 0; }
  pthread_mutex_lock(&p->mutex);
  Slot* s = f->slot;
  const int stop = p->stopping;
  size_t take = s->length - s->filled < length ? s->length - s->filled : length;
  if (!stop && take) {
    memcpy(s->data + s->filled, data, take);
    s->filled += take;
    p->stats.fetched += take;
    pthread_cond_broadcast(&p->changed);
  }
  pthread_mutex_unlock(&p->mutex);
  if (stop) { f->stop = 1; return 0; }
  return length; // bytes past the chunk's end (a server sending more than asked) are dropped
}

static int on_progress(void* user, curl_off_t a, curl_off_t b, curl_off_t c, curl_off_t d) {
  (void)a; (void)b; (void)c; (void)d;
  Fetch* f = user;
  return __atomic_load_n(&f->proxy->stopping, __ATOMIC_SEQ_CST) ? 1 : 0;
}

// One ranged GET of [first, last] into `slot` (or the probe when slot is NULL). Returns the curl result; the
// status and range check are in `f`.
static CURLcode fetch(jl_proxy* p, CURL* curl, const char* url, uint64_t first, uint64_t last, Slot* slot, Fetch* f) {
  memset(f, 0, sizeof *f);
  f->proxy = p; f->slot = slot; f->start = first;
  curl_easy_reset(curl);
  char range[64];
  snprintf(range, sizeof range, "%llu-%llu", (unsigned long long)first, (unsigned long long)last);
  struct curl_slist* headers = NULL;
  for (unsigned i = 0; i < p->options.header_count; ++i) headers = curl_slist_append(headers, p->header_copies[i]);
  curl_easy_setopt(curl, CURLOPT_URL, url);
  curl_easy_setopt(curl, CURLOPT_RANGE, range);
  curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
  curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
  curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
  curl_easy_setopt(curl, CURLOPT_MAXREDIRS, 5L);
  curl_easy_setopt(curl, CURLOPT_PROTOCOLS_STR, "http,https");
  curl_easy_setopt(curl, CURLOPT_REDIR_PROTOCOLS_STR, "http,https");
  curl_easy_setopt(curl, CURLOPT_HTTP_VERSION, (long)CURL_HTTP_VERSION_1_1);
  curl_easy_setopt(curl, CURLOPT_SSL_VERIFYPEER, 1L);
  curl_easy_setopt(curl, CURLOPT_SSL_VERIFYHOST, 2L);
  if (p->options.ca_path) curl_easy_setopt(curl, CURLOPT_CAINFO, p->options.ca_path);
  if (p->options.user_agent) curl_easy_setopt(curl, CURLOPT_USERAGENT, p->options.user_agent);
  curl_easy_setopt(curl, CURLOPT_ACCEPT_ENCODING, "identity");
  curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 15L);
  curl_easy_setopt(curl, CURLOPT_LOW_SPEED_LIMIT, 1L);
  curl_easy_setopt(curl, CURLOPT_LOW_SPEED_TIME, 30L);
  curl_easy_setopt(curl, CURLOPT_TCP_KEEPALIVE, 1L);
#ifdef JL_PROXY_IPV4
  curl_easy_setopt(curl, CURLOPT_IPRESOLVE, (long)CURL_IPRESOLVE_V4);
#endif
  curl_easy_setopt(curl, CURLOPT_HEADERFUNCTION, on_header);
  curl_easy_setopt(curl, CURLOPT_HEADERDATA, f);
  curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, on_body);
  curl_easy_setopt(curl, CURLOPT_WRITEDATA, f);
  curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 0L);
  curl_easy_setopt(curl, CURLOPT_XFERINFOFUNCTION, on_progress);
  curl_easy_setopt(curl, CURLOPT_XFERINFODATA, f);
  const CURLcode result = curl_easy_perform(curl);
  curl_slist_free_all(headers);
  return result;
}

// What the origin's refusal means: a link that no longer works (asked again), or a busy server (retried).
static int link_refused(long status) { return status == 400 || status == 401 || status == 403 || status == 404 || status == 410; }

// The size of the file behind `url` (one-byte range), or 0 with `status` set.
static uint64_t probe(jl_proxy* p, CURL* curl, const char* url, long* status) {
  Fetch f;
  const CURLcode result = fetch(p, curl, url, 0, 0, NULL, &f);
  *status = result == CURLE_OK || f.stop ? f.status : -1;
  return result == CURLE_OK && f.status == 206 && f.range_ok ? f.total : 0;
}

// Asks for a fresh link once for every reader and worker that found this one refused (`seen` is the generation
// they used). 1 when a working link of the same size is in place.
static int relink(jl_proxy* p, CURL* curl, unsigned seen) {
  pthread_mutex_lock(&p->mutex);
  for (;;) {
    if (p->permanent || p->stopping) { pthread_mutex_unlock(&p->mutex); return 0; }
    if (p->link_generation != seen) { pthread_mutex_unlock(&p->mutex); return 1; }
    if (!p->relinking) break;
    pthread_cond_wait(&p->changed, &p->mutex);
  }
  p->relinking = 1;
  char* old = strdup(p->url);
  pthread_mutex_unlock(&p->mutex);
  int ok = 0;
  char* fresh = p->options.relink && old ? p->options.relink(p->options.context, old) : NULL;
  if (fresh) {
    long status = 0;
    const uint64_t size = probe(p, curl, fresh, &status);
    ok = size == p->size;
    if (!ok) logf_(p, "proxy: the new link answers %ld with %llu bytes, not %llu; given up", status, (unsigned long long)size, (unsigned long long)p->size);
  } else logf_(p, "proxy: no new link came; given up");
  pthread_mutex_lock(&p->mutex);
  p->relinking = 0;
  if (ok) {
    free(p->url);
    p->url = fresh;
    fresh = NULL;
    ++p->link_generation;
    ++p->stats.relinks;
    logf_(p, "proxy: carrying on with a new link (%u so far)", p->stats.relinks);
  } else {
    p->permanent = 1;
    p->stats.failed = 1;
  }
  pthread_cond_broadcast(&p->changed);
  pthread_cond_broadcast(&p->work);
  pthread_mutex_unlock(&p->mutex);
  free(fresh);
  free(old);
  return ok;
}

static void* worker(void* argument) {
  jl_proxy* p = argument;
  CURL* curl = curl_easy_init();
  pthread_mutex_lock(&p->mutex);
  while (!p->stopping) {
    // The wanted chunk nearest the file's start: the installer reads forward.
    Slot* s = NULL;
    for (unsigned i = 0; i < p->ring_chunks; ++i) {
      Slot* c = &p->slots[i];
      if (c->state == WANTED && (!s || c->chunk < s->chunk)) s = c;
    }
    if (!s) { pthread_cond_wait(&p->work, &p->mutex); continue; }
    if (p->permanent) { s->state = FAILED; pthread_cond_broadcast(&p->changed); continue; }
    s->state = FETCHING;
    const int64_t chunk = s->chunk;
    char* url = strdup(p->url);
    const unsigned generation = p->link_generation;
    const uint64_t first = (uint64_t)chunk * p->chunk + s->filled, last = (uint64_t)chunk * p->chunk + s->length - 1;
    pthread_mutex_unlock(&p->mutex);

    Fetch f;
    const CURLcode result = curl && url ? fetch(p, curl, url, first, last, s, &f) : CURLE_FAILED_INIT;
    free(url);
    pthread_mutex_lock(&p->mutex);
    if (s->chunk != chunk || p->stopping) continue; // stopped meanwhile
    if (s->filled == s->length) { s->state = READY; s->tries = 0; pthread_cond_broadcast(&p->changed); continue; }
    const long status = result == CURLE_OK || f.stop ? f.status : 0;
    if (link_refused(status) && s->filled == first - (uint64_t)chunk * p->chunk) {
      // The link stopped working: asked for again, then the same chunk carries on from what it holds.
      s->state = WANTED;
      pthread_mutex_unlock(&p->mutex);
      logf_(p, "proxy: the origin answered %ld for bytes %llu-%llu; asking for a new link", status, (unsigned long long)first, (unsigned long long)last);
      relink(p, curl, generation);
      pthread_mutex_lock(&p->mutex);
      continue;
    }
    if (status == 200 || (status == 206 && (!f.range_ok || f.total != p->size))) {
      // The server ignores ranges or now serves another file: nothing it sends fits.
      logf_(p, "proxy: the origin answered %ld (range %s, total %llu) for bytes %llu-%llu; given up", status,
            f.range_ok ? "kept" : "not kept", (unsigned long long)f.total, (unsigned long long)first, (unsigned long long)last);
      p->permanent = 1; p->stats.failed = 1;
      s->state = FAILED;
      pthread_cond_broadcast(&p->changed);
      continue;
    }
    // A busy server or a cut connection: tried again after a pause, keeping what arrived.
    ++p->stats.retries;
    if (++s->tries >= TRIES) {
      logf_(p, "proxy: bytes %llu-%llu failed %u times (curl %d, HTTP %ld)", (unsigned long long)first, (unsigned long long)last,
            s->tries, (int)result, status);
      s->state = FAILED;
      pthread_cond_broadcast(&p->changed);
      continue;
    }
    unsigned wait_ms = 250u << (s->tries < 6 ? s->tries : 6);
    if (f.retry_after) wait_ms = (f.retry_after > 30 ? 30 : f.retry_after) * 1000u;
    s->state = WANTED;
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += wait_ms / 1000; until.tv_nsec += (long)(wait_ms % 1000) * 1000000L;
    if (until.tv_nsec >= 1000000000L) { until.tv_sec += 1; until.tv_nsec -= 1000000000L; }
    // Waits on `changed` (not `work`) so new wants don't cut the pause short.
    s->state = FETCHING;
    while (!p->stopping && pthread_cond_timedwait(&p->changed, &p->mutex, &until) != ETIMEDOUT) {}
    if (s->chunk == chunk && s->state == FETCHING) s->state = WANTED;
  }
  pthread_mutex_unlock(&p->mutex);
  if (curl) curl_easy_cleanup(curl);
  return NULL;
}

// ---- The ring ------------------------------------------------------------------------------------------------

static Slot* find(jl_proxy* p, int64_t chunk) {
  for (unsigned i = 0; i < p->ring_chunks; ++i) if (p->slots[i].chunk == chunk) return &p->slots[i];
  return NULL;
}

// A slot to hold `chunk`: a free one, else the least recently used one nobody reads (when `behind_only`, only one
// before `chunk`, so reading ahead never pushes out what a reader still wants). Takes it for `chunk`, or NULL.
static Slot* claim(jl_proxy* p, int64_t chunk, int behind_only) {
  Slot* best = NULL;
  for (unsigned i = 0; i < p->ring_chunks; ++i) {
    Slot* s = &p->slots[i];
    if (s->chunk < 0) { best = s; break; }
    if (s->readers || s->state == WANTED || s->state == FETCHING) continue;
    if (behind_only && s->chunk >= chunk) continue;
    if (!best || s->used < best->used) best = s;
  }
  if (!best) return NULL;
  if (!best->data) {
    best->data = malloc(p->chunk);
    if (!best->data) return NULL;
    p->stats.ring_bytes += p->chunk;
    if (p->stats.ring_bytes > p->stats.ring_peak) p->stats.ring_peak = p->stats.ring_bytes;
  }
  const uint64_t start = (uint64_t)chunk * p->chunk;
  best->chunk = chunk;
  best->state = WANTED;
  best->filled = 0;
  best->length = (size_t)(p->size - start < p->chunk ? p->size - start : p->chunk);
  best->readers = 0;
  best->tries = 0;
  best->used = ++p->clock;
  pthread_cond_broadcast(&p->work);
  return best;
}

static void read_ahead(jl_proxy* p, int64_t chunk) {
  const unsigned ahead = p->ring_chunks > 2 ? p->ring_chunks / 2 : 1;
  for (unsigned k = 1; k <= ahead; ++k) {
    const int64_t next = chunk + (int64_t)k;
    if ((uint64_t)next * p->chunk >= p->size) break;
    if (find(p, next)) continue;
    if (!claim(p, next, 1)) break;
  }
}

static int64_t now_ms(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

// Copies up to `length` bytes at `offset` (within one chunk) into `out` once they have arrived. The count copied, 0 at
// the end of the file, or -1 when they will not come.
static long take(jl_proxy* p, uint64_t offset, char* out, size_t length) {
  if (offset >= p->size) return 0;
  const int64_t chunk = (int64_t)(offset / p->chunk);
  const size_t within = (size_t)(offset - (uint64_t)chunk * p->chunk);
  const int64_t deadline = now_ms() + (int64_t)p->options.stall_seconds * 1000;
  pthread_mutex_lock(&p->mutex);
  Slot* s = NULL;
  long copied = -1;
  for (;;) {
    if (p->stopping) break;
    s = find(p, chunk);
    if (s && s->state == FAILED) {
      if (p->permanent) break;
      // A chunk that failed for a busy server is tried again for the next reader.
      s->state = WANTED; s->tries = 0; s->filled = 0;
      pthread_cond_broadcast(&p->work);
    }
    if (!s) s = claim(p, chunk, 0);
    if (!s) {
      // Every slot is being read or filled: wait for one.
      struct timespec until;
      clock_gettime(CLOCK_REALTIME, &until);
      until.tv_sec += 1;
      pthread_cond_timedwait(&p->changed, &p->mutex, &until);
      if (now_ms() > deadline) break;
      continue;
    }
    break;
  }
  if (s && !p->stopping && !(s->state == FAILED && p->permanent)) {
    ++s->readers;
    s->used = ++p->clock;
    read_ahead(p, chunk);
    while (!p->stopping && s->filled <= within && s->state != FAILED) {
      struct timespec until;
      clock_gettime(CLOCK_REALTIME, &until);
      until.tv_sec += 1;
      pthread_cond_timedwait(&p->changed, &p->mutex, &until);
      if (now_ms() > deadline) break;
    }
    if (s->filled > within) {
      const size_t have = s->filled - within;
      const size_t n = have < length ? have : length;
      memcpy(out, s->data + within, n);
      copied = (long)n;
    }
    --s->readers;
  }
  if (copied < 0) p->stats.failed = 1;
  pthread_mutex_unlock(&p->mutex);
  return copied;
}

long jl_proxy_read(jl_proxy* p, uint64_t offset, void* buffer, size_t length) {
  size_t done = 0;
  while (done < length) {
    const long n = take(p, offset + done, (char*)buffer + done, length - done);
    if (n < 0) return done ? (long)done : -1;
    if (n == 0) break;
    done += (size_t)n;
  }
  return (long)done;
}

// ---- The server ----------------------------------------------------------------------------------------------

static int send_all(int s, const char* data, size_t size) {
  while (size) {
    const ssize_t sent = send(s, data, size, MSG_NOSIGNAL);
    if (sent < 0 && errno == EINTR) continue;
    if (sent <= 0) return 0;
    data += sent; size -= (size_t)sent;
  }
  return 1;
}

static const char* header(const char* headers, const char* name) {
  const size_t length = strlen(name);
  for (const char* line = strstr(headers, "\r\n"); line; line = strstr(line + 2, "\r\n"))
    if (!strncasecmp(line + 2, name, length) && line[2 + length] == ':') return line + 3 + length;
  return NULL;
}

// Answers one request; 1 to keep the connection for the next.
static int answer(jl_proxy* p, int s, char* request, char* buffer) {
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
  if (strcmp(target, p->path)) {
    snprintf(line, sizeof line, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n%s\r\n", keep ? "" : "Connection: close\r\n");
    return send_all(s, line, strlen(line)) && keep;
  }
  pthread_mutex_lock(&p->mutex);
  ++p->stats.requests;
  if (head) ++p->stats.heads;
  pthread_mutex_unlock(&p->mutex);
  uint64_t first = 0, last = p->size - 1;
  const char* range = header(request, "Range");
  const int ranged = range ? jl_proxy_parse_range(range, p->size, &first, &last) : -1;
  if (ranged == 0) {
    snprintf(line, sizeof line, "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */%llu\r\nContent-Length: 0\r\n%s\r\n",
             (unsigned long long)p->size, keep ? "" : "Connection: close\r\n");
    return send_all(s, line, strlen(line)) && keep;
  }
  if (ranged < 0) { first = 0; last = p->size - 1; }
  const unsigned long long length = last - first + 1;
  if (ranged > 0)
    snprintf(line, sizeof line, "HTTP/1.1 206 Partial Content\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n"
             "Content-Range: bytes %llu-%llu/%llu\r\nContent-Length: %llu\r\n%s\r\n", (unsigned long long)first,
             (unsigned long long)last, (unsigned long long)p->size, length, keep ? "" : "Connection: close\r\n");
  else
    snprintf(line, sizeof line, "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\n"
             "Content-Length: %llu\r\n%s\r\n", length, keep ? "" : "Connection: close\r\n");
  if (head) return send_all(s, line, strlen(line)) && keep;
  // The first bytes come before the headers go out: a range that cannot be had is a 503 the installer retries,
  // not a 206 cut short.
  long n = take(p, first, buffer, (size_t)(length < SEND_CHUNK ? length : SEND_CHUNK));
  if (n <= 0) {
    snprintf(line, sizeof line, "HTTP/1.1 503 Service Unavailable\r\nRetry-After: 5\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    send_all(s, line, strlen(line));
    return 0;
  }
  if (!send_all(s, line, strlen(line))) return 0;
  for (uint64_t at = first;;) {
    if (!send_all(s, buffer, (size_t)n)) return 0;
    pthread_mutex_lock(&p->mutex);
    p->stats.served += (uint64_t)n;
    pthread_mutex_unlock(&p->mutex);
    at += (uint64_t)n;
    if (at > last) break;
    const uint64_t left = last - at + 1;
    n = take(p, at, buffer, (size_t)(left < SEND_CHUNK ? left : SEND_CHUNK));
    if (n <= 0) return 0; // cut short: the installer sees a short body and asks again
  }
  return keep;
}

typedef struct { jl_proxy* proxy; int fd; unsigned index; } Client;

static void* client(void* argument) {
  Client* c = argument;
  jl_proxy* p = c->proxy;
  const int s = c->fd;
  char* request = malloc(HEADERS_MAX + 1);
  char* buffer = malloc(SEND_CHUNK);
  size_t have = 0;
  while (request && buffer && !__atomic_load_n(&p->stopping, __ATOMIC_SEQ_CST)) {
    char* end = NULL;
    int more = 1;
    while (!(end = (request[have] = 0, strstr(request, "\r\n\r\n")))) {
      if (have >= HEADERS_MAX) { more = 0; break; }
      const ssize_t got = recv(s, request + have, HEADERS_MAX - have, 0);
      if (got < 0 && errno == EINTR) continue;
      if (got <= 0) { more = 0; break; }
      have += (size_t)got;
    }
    if (!more) break;
    end[2] = 0;
    const size_t used = (size_t)(end + 4 - request);
    if (!answer(p, s, request, buffer)) break;
    memmove(request, request + used, have - used);
    have -= used;
  }
  free(request);
  free(buffer);
  pthread_mutex_lock(&p->mutex);
  close(s);
  p->client_fds[c->index] = -1;
  --p->clients;
  pthread_cond_broadcast(&p->changed);
  pthread_mutex_unlock(&p->mutex);
  free(c);
  return NULL;
}

static void* listener(void* argument) {
  jl_proxy* p = argument;
  for (;;) {
    const int s = accept(p->server, NULL, NULL);
    if (__atomic_load_n(&p->stopping, __ATOMIC_SEQ_CST)) { if (s >= 0) close(s); break; }
    if (s < 0) { if (errno == EINTR || errno == ECONNABORTED) continue; usleep(100000); continue; }
    struct timeval idle = {120, 0};
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &idle, sizeof idle);
    setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &idle, sizeof idle);
#ifdef SO_NOSIGPIPE
    const int one = 1;
    setsockopt(s, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
#endif
    pthread_mutex_lock(&p->mutex);
    unsigned index = p->options.max_clients;
    if (p->clients < p->options.max_clients)
      for (unsigned i = 0; i < p->options.max_clients; ++i) if (p->client_fds[i] < 0) { index = i; break; }
    Client* c = index < p->options.max_clients ? malloc(sizeof *c) : NULL;
    pthread_t thread;
    if (c) {
      c->proxy = p; c->fd = s; c->index = index;
      p->client_fds[index] = s;
      ++p->clients;
      if (p->clients > p->stats.clients) p->stats.clients = p->clients;
      if (pthread_create(&thread, NULL, client, c)) { p->client_fds[index] = -1; --p->clients; free(c); c = NULL; }
      else pthread_detach(thread);
    }
    pthread_mutex_unlock(&p->mutex);
    if (!c) close(s);
  }
  return NULL;
}

static void name_of(const char* name, char* out, size_t capacity) {
  int plain = name && *name && strlen(name) < 64 && name[0] != '.';
  for (const char* c = name; plain && *c; ++c)
    if (!isalnum((unsigned char)*c) && *c != '.' && *c != '-' && *c != '_') plain = 0;
  snprintf(out, capacity, "%s", plain ? name : "package.pkg");
}

int jl_proxy_start(const jl_proxy_options* options, jl_proxy** out, char* uri, size_t uri_capacity, char* error,
                   size_t error_capacity) {
  *out = NULL;
  if (!options || !options->url || strncmp(options->url, "http", 4) || options->header_count > JL_PROXY_MAX_HEADERS) {
    set_error(error, error_capacity, "no link to read from");
    return -1;
  }
  jl_proxy* p = calloc(1, sizeof *p);
  if (!p) { set_error(error, error_capacity, "out of memory"); return -1; }
  p->options = *options;
  p->options.connections = !options->connections ? 4 : options->connections > MAX_CONNECTIONS ? MAX_CONNECTIONS : options->connections;
  p->chunk = !options->chunk_bytes ? 8u << 20 : options->chunk_bytes < (256u << 10) ? 256u << 10 : options->chunk_bytes > (64u << 20) ? 64u << 20 : options->chunk_bytes;
  p->ring_chunks = !options->ring_chunks ? 12 : options->ring_chunks < 2 ? 2 : options->ring_chunks > 64 ? 64 : options->ring_chunks;
  p->options.max_clients = !options->max_clients ? 16 : options->max_clients > MAX_CLIENTS ? MAX_CLIENTS : options->max_clients;
  if (!p->options.stall_seconds) p->options.stall_seconds = 120;
  p->url = strdup(options->url);
  for (unsigned i = 0; i < options->header_count; ++i) p->header_copies[i] = strdup(options->headers[i] ? options->headers[i] : "");
  for (unsigned i = 0; i < MAX_CLIENTS; ++i) p->client_fds[i] = -1;
  p->server = -1;
  pthread_mutex_init(&p->mutex, NULL);
  pthread_cond_init(&p->changed, NULL);
  pthread_cond_init(&p->work, NULL);
  p->slots = calloc(p->ring_chunks, sizeof *p->slots);
  if (!p->url || !p->slots) { set_error(error, error_capacity, "out of memory"); jl_proxy_stop(p); return -1; }
  for (unsigned i = 0; i < p->ring_chunks; ++i) p->slots[i].chunk = -1;
  p->stats.ring_limit = (uint64_t)p->ring_chunks * p->chunk;

  // The size, from the origin: a server that does not answer a range cannot be read ahead.
  CURL* curl = curl_easy_init();
  long status = 0;
  uint64_t size = curl ? probe(p, curl, p->url, &status) : 0;
  if (!size && link_refused(status) && options->relink) {
    // Already expired when handed over: asked for once.
    char* fresh = options->relink(options->context, p->url);
    if (fresh) { size = probe(p, curl, fresh, &status); free(p->url); p->url = fresh; if (size) ++p->stats.relinks; }
  }
  if (curl) curl_easy_cleanup(curl);
  if (!size) {
    set_error(error, error_capacity, status == 200 ? "the server does not send byte ranges" : "the server answered %ld", status);
    jl_proxy_stop(p);
    return -1;
  }
  if (options->size && options->size != size) {
    set_error(error, error_capacity, "the server's file is %llu bytes, not %llu", (unsigned long long)size, (unsigned long long)options->size);
    jl_proxy_stop(p);
    return -1;
  }
  p->size = p->stats.size = size;

  // A path no other program on the console can guess.
  unsigned long long token[2] = {(unsigned long long)time(NULL) ^ ((unsigned long long)getpid() << 32), (unsigned long long)(uintptr_t)p};
  const int entropy = open("/dev/urandom", O_RDONLY);
  if (entropy >= 0) { unsigned long long bytes[2] = {0, 0}; if (read(entropy, bytes, sizeof bytes) == (ssize_t)sizeof bytes) { token[0] ^= bytes[0]; token[1] ^= bytes[1]; } close(entropy); }
  char name[72];
  name_of(options->name, name, sizeof name);
  snprintf(p->path, sizeof p->path, "/%016llx%016llx/%s", token[0], token[1], name);

  p->server = socket(AF_INET, SOCK_STREAM, 0);
  struct sockaddr_in address;
  memset(&address, 0, sizeof address);
  address.sin_family = AF_INET;
  address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  socklen_t length = sizeof address;
  if (p->server < 0 || bind(p->server, (struct sockaddr*)&address, sizeof address) || listen(p->server, 32) ||
      getsockname(p->server, (struct sockaddr*)&address, &length)) {
    set_error(error, error_capacity, "no local port (errno %d)", errno);
    jl_proxy_stop(p);
    return -1;
  }
  for (unsigned i = 0; i < p->options.connections; ++i) {
    if (pthread_create(&p->workers[i], NULL, worker, p)) break;
    ++p->worker_count;
  }
  if (!p->worker_count || pthread_create(&p->listener, NULL, listener, p)) {
    set_error(error, error_capacity, "no threads");
    jl_proxy_stop(p);
    return -1;
  }
  p->listening = 1;
  snprintf(uri, uri_capacity, "http://127.0.0.1:%u%s", (unsigned)ntohs(address.sin_port), p->path);
  logf_(p, "proxy: %llu bytes on 127.0.0.1:%u, %u connections, ring %u x %zu KiB", (unsigned long long)size,
        (unsigned)ntohs(address.sin_port), p->worker_count, p->ring_chunks, p->chunk >> 10);
  *out = p;
  return 0;
}

void jl_proxy_stats_get(jl_proxy* p, jl_proxy_stats* stats) {
  pthread_mutex_lock(&p->mutex);
  *stats = p->stats;
  pthread_mutex_unlock(&p->mutex);
}

void jl_proxy_stop(jl_proxy* p) {
  if (!p) return;
  pthread_mutex_lock(&p->mutex);
  __atomic_store_n(&p->stopping, 1, __ATOMIC_SEQ_CST);
  for (unsigned i = 0; i < MAX_CLIENTS; ++i) if (p->client_fds[i] >= 0) shutdown(p->client_fds[i], SHUT_RDWR);
  pthread_cond_broadcast(&p->changed);
  pthread_cond_broadcast(&p->work);
  pthread_mutex_unlock(&p->mutex);
  if (p->server >= 0) {
    shutdown(p->server, SHUT_RDWR);
    // accept() does not always return on shutdown: a connection of our own wakes it.
    if (p->listening) {
      struct sockaddr_in address;
      socklen_t length = sizeof address;
      if (!getsockname(p->server, (struct sockaddr*)&address, &length)) {
        const int wake = socket(AF_INET, SOCK_STREAM, 0);
        if (wake >= 0) { connect(wake, (struct sockaddr*)&address, sizeof address); close(wake); }
      }
    }
  }
  if (p->listening) pthread_join(p->listener, NULL);
  if (p->server >= 0) close(p->server);
  for (unsigned i = 0; i < p->worker_count; ++i) pthread_join(p->workers[i], NULL);
  // Client threads end on their own once their sockets are shut; wait for them before the memory goes.
  pthread_mutex_lock(&p->mutex);
  while (p->clients) {
    struct timespec until;
    clock_gettime(CLOCK_REALTIME, &until);
    until.tv_sec += 1;
    pthread_cond_timedwait(&p->changed, &p->mutex, &until);
  }
  pthread_mutex_unlock(&p->mutex);
  if (p->slots) for (unsigned i = 0; i < p->ring_chunks; ++i) free(p->slots[i].data);
  free(p->slots);
  for (unsigned i = 0; i < JL_PROXY_MAX_HEADERS; ++i) free(p->header_copies[i]);
  free(p->url);
  pthread_cond_destroy(&p->changed);
  pthread_cond_destroy(&p->work);
  pthread_mutex_destroy(&p->mutex);
  free(p);
}
