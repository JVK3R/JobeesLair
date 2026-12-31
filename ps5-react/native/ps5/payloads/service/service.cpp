// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// download-service.elf: Jobee'sLair's downloads, carried on while the app is closed or a game runs (1.0.2,
// Experimental "Background downloads", off by default). The app sends it to the payload loader (127.0.0.1:9021) like
// its other payloads; it stays until the console turns off, the app turns the setting off, or a newer app replaces it.
//
// The split (the queue's decisions stay in the app):
//   - The app's download queue decides everything as before: which copy, which part next, retries, fail-over, where a
//     file goes, extraction, ShadowMount. Only the engine calls change: with the setting on, Downloads.enqueue and
//     Packages.install go here (app/state/download-service.js) instead of to the app's own engine.
//   - Here, the same transfer engine as the app's (native/shared/network.cpp: ranges, checkpoints, resume) runs each
//     transfer, so a download the app began resumes here from its checkpoint, and the other way round.
//   - A transfer the app marked "then install" (a .pkg) is installed here when it finishes (pkg_installer.c's code),
//     the app open or not. Archives wait, downloaded, for the app: extraction and ShadowMount stay in the app, which
//     picks them up when it opens (the same as a download that finished just before the app closed).
//   - "Install while downloading" (Experimental): an install from a link through the read-ahead proxy, here when the
//     service is on (it keeps serving with the app closed), else in pkg-stream.elf (pkg_installer.c built with the
//     proxy; pkg-installer.elf itself stays as it was, for files).
//   - Asking again for a download the service has (same destination) attaches to it: the app, opened again, finds its
//     downloads as they are now. A finished transfer or install is answered from the service's record.
//
// The control channel: HTTP/1.1 + JSON on 127.0.0.1:<port> only, every request with "X-JL-Token: <token>" (a random
// one the app makes each time it starts a service, so once a boot at the least; kept in the app's settings and in
// <folder>/token). Requests with an Origin header (a web page) or another Host are refused. See docs/DOWNLOAD-SERVICE.md.
//
// The launch request (standard input): "JLS1", protocol, the app's version, token, the service folder, the
// certificate file ("-"), the title ID, the port. The answer goes to <folder>/answer.txt: "ready <version> <pid>",
// "kept <version>" (the same version runs already), "busy <version>" (an older one is installing; asked again later),
// or "error <reason>".
//
// A newer app replacing a running older service: the new one finds the port taken, asks the old one's version, and if
// it differs, asks it to hand over: the old one stops its transfers (each keeps its checkpoint), writes them to
// <folder>/handover.json, frees the port and exits; the new one carries them on. No reboot.
#include "json_lite.hpp"
#include "network.hpp"
#include "service_platform.hpp"
extern "C" {
#include "perm.h"
int pkg_install_run(int input, int output);
}
#include <algorithm>
#include <arpa/inet.h>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <csignal>
#include <cstring>
#include <fcntl.h>
#include <map>
#include <memory>
#include <mutex>
#include <netinet/in.h>
#include <pthread.h>
#include <string>
#ifdef __linux__
#include <sys/file.h>  // flock (the PS5's and the Mac's <fcntl.h> declare it)
#endif
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <thread>
#include <unistd.h>
#include <vector>

#ifndef JL_SERVICE_VERSION
#define JL_SERVICE_VERSION "0.0.0-dev"
#endif

namespace {
using jl::Json;
constexpr int PROTOCOL = 1;
constexpr std::size_t MAX_TRANSFERS = 64, MAX_INSTALLS = 32, MAX_BODY = 256 * 1024, MAX_HEAD = 16 * 1024;
constexpr int MAX_CLIENTS = 8;

struct Config {
  std::string token, folder, ca, title, app_version;
  int port = 34200;
} config;

struct Transfer {
  std::string id, destination, then_name, install_id;
  Json request;              // as the app sent it (kept for resuming and handing over)
  std::uint32_t net = 0;     // the engine's id while it is in the engine
  std::string state = "queued", error;
  std::uint64_t received = 0, written = 0, total = 0;
  bool total_known = false, then_install = false, handover = false, release = false;
  double bytes_per_second = 0;
  unsigned connections = 0, retries = 0;
  int status = 0;
  long long finished = 0;    // Unix time when it ended
};

struct Install {
  std::string id, path, url, name, ca, agent, state = "queued", status, content_id, error;
  std::vector<std::string> headers;
  std::uint64_t size = 0, written = 0, total = 0, served = 0, fetched = 0;
  unsigned connections = 4, ring_mib = 96, relinks = 0;
  bool needs_link = false, cancelled = false;
  long long finished = 0;
  unsigned long long device = 0, inode = 0; // the package file's, so a rename (the queue's titled name) still matches
  int to_installer = -1;     // the installer's input (relink answers go here)
};

std::mutex g;                // guards everything below
std::condition_variable g_changed;
std::vector<std::shared_ptr<Transfer>> transfers;
std::vector<std::shared_ptr<Install>> installs;
std::shared_ptr<Install> installing;
struct WhenDone { std::string action = "none"; int pending = 0; bool worked = false; double idle_since = 0, countdown_at = 0; std::string notice; } whendone;
bool dirty = false, handing_over = false, handed_over = false, stopping = false, exit_now = false;
int listen_fd = -1;
std::atomic<int> clients{0};
double last_save = 0;

std::string random_id(const char* prefix) {
  unsigned char bytes[8] = {};
  const int fd = open("/dev/urandom", O_RDONLY);
  if (fd >= 0) { if (read(fd, bytes, sizeof bytes) != static_cast<ssize_t>(sizeof bytes)) {} close(fd); }
  static std::atomic<unsigned> counter{0};
  char text[40];
  std::snprintf(text, sizeof text, "%s%02x%02x%02x%02x%02x%02x%02x%02x%u", prefix, bytes[0], bytes[1], bytes[2], bytes[3],
                bytes[4], bytes[5], bytes[6], bytes[7], ++counter);
  return text;
}

bool terminal(const std::string& state) { return state == "completed" || state == "failed" || state == "cancelled" || state == "paused"; }

// ---- Files -----------------------------------------------------------------------------------------------------

bool write_file(const std::string& path, const std::string& text) {
  const std::string temporary = path + ".tmp";
  const int fd = open(temporary.c_str(), O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
  if (fd < 0) return false;
  jl_adopt_fd(fd, temporary.c_str());
  bool ok = true;
  for (std::size_t at = 0; ok && at < text.size();) {
    const ssize_t n = write(fd, text.data() + at, text.size() - at);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) ok = false; else at += static_cast<std::size_t>(n);
  }
  ok = fsync(fd) == 0 && ok;
  ok = close(fd) == 0 && ok;
  if (ok) ok = rename(temporary.c_str(), path.c_str()) == 0;
  if (!ok) unlink(temporary.c_str());
  return ok;
}

bool read_file(const std::string& path, std::string& out, std::size_t limit = 8u << 20) {
  const int fd = open(path.c_str(), O_RDONLY | O_NOFOLLOW);
  if (fd < 0) return false;
  out.clear();
  char buffer[16384];
  for (;;) {
    const ssize_t n = read(fd, buffer, sizeof buffer);
    if (n < 0 && errno == EINTR) continue;
    if (n < 0 || out.size() + static_cast<std::size_t>(n) > limit) { close(fd); return false; }
    if (!n) break;
    out.append(buffer, static_cast<std::size_t>(n));
  }
  close(fd);
  return true;
}

void answer(const std::string& line) {
  write_file(config.folder + "/answer.txt", line + "\n");
  svc::log("answer: %s", line.c_str());
}

// The path as the console names it. The desktop tests keep everything under $JLS_TEST_ROOT, which is taken off.
std::string logical(const std::string& path) {
#ifdef JL_SERVICE_HOST_TEST
  const char* root = std::getenv("JLS_TEST_ROOT");
  if (root && *root && path.starts_with(root)) return path.substr(std::strlen(root));
#endif
  return path;
}

// Paths the service writes or installs: absolute, on a drive's data (internal /data, USB or extended storage),
// without "..", "//" or line breaks. It runs with every right, so nothing else.
bool allowed_root(const std::string& real) {
  const std::string path = logical(real);
  return (path.starts_with("/data/") || path.starts_with("/mnt/usb") || path.starts_with("/mnt/ext")) &&
         path.find("/../") == std::string::npos && !path.ends_with("/..") && path.find("//") == std::string::npos &&
         path.find_first_of("\r\n") == std::string::npos && path.size() < 1000;
}
bool package_path(const std::string& path) {
  return allowed_root(path) && (path.ends_with(".pkg") || path.ends_with(".fpkg"));
}

// ---- Transfers ---------------------------------------------------------------------------------------------------

// The engine request for the app's options (the same names as Downloads.enqueue's). Empty error when valid.
std::string build_request(const Json& body, network::Request& request) {
  request.url = body.str("url");
  if (!(request.url.starts_with("https://") || request.url.starts_with("http://")) || request.url.size() > 8192 ||
      request.url.find_first_of("\r\n") != std::string::npos) return "url must be an http(s) link";
  request.destination = body.str("destination");
  request.storage_root = body.str("storageRoot");
  if (!allowed_root(request.destination) || request.destination.ends_with("/")) return "destination is not allowed";
  if (!request.storage_root.empty() && (!allowed_root(request.storage_root + "/") || !request.destination.starts_with(request.storage_root + "/")))
    return "destination must be inside storageRoot";
  if (body.get("pieces")) return "pieces are not carried by the service";
  if (const Json* headers = body.get("headers")) {
    if (headers->type != Json::Object || headers->fields.size() > 32) return "headers must be an object";
    for (const auto& [name, value] : headers->fields) {
      std::string lower = name;
      for (char& c : lower) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
      bool ok = value.type == Json::String && !name.empty() && name.size() <= 128 && value.text.size() <= 2048 &&
                value.text.find_first_of("\r\n") == std::string::npos;
      for (char c : name) if (!(std::isalnum(static_cast<unsigned char>(c)) || std::strchr("!#$%&'*+-.^_`|~", c))) ok = false;
      if (lower == "range" || lower == "if-range" || lower == "accept-encoding" || lower == "content-length" || lower == "connection" || lower == "host") ok = false;
      if (!ok) return "invalid header " + name;
      request.headers.push_back(name + ": " + value.text);
    }
  }
  if (const Json* mirrors = body.get("mirrors"); mirrors && mirrors->type == Json::Array) {
    if (mirrors->items.size() > 4) return "at most 4 mirrors";
    for (const Json& m : mirrors->items) {
      if (m.type != Json::String || !(m.text.starts_with("https://") || m.text.starts_with("http://")) || m.text.find_first_of("\r\n") != std::string::npos)
        return "mirrors must be http(s) links";
      request.mirrors.push_back(m.text);
    }
  }
  const double connections = body.num("connections", 8), range = body.num("rangeBytes", 32.0 * 1024 * 1024);
  if (connections < 1 || connections > 64 || range < 1024 * 1024 || range > 256.0 * 1024 * 1024) return "connections or rangeBytes out of range";
  request.connections = static_cast<unsigned>(connections);
  request.range_bytes = static_cast<std::uint64_t>(range);
  request.resume = body.flag("resume", true);
  request.adaptive = body.flag("adaptive", true);
  request.recover_completed = body.flag("recoverCompleted", false);
  request.reject_html = body.flag("rejectHtml", false);
  const double expected = body.num("expectedBytes", 0);
  if (expected < 0 || expected > 9007199254740991.0) return "expectedBytes out of range";
  request.expected_bytes = static_cast<std::uint64_t>(expected);
  request.sha256 = body.str("sha256");
  if (!request.sha256.empty() && request.sha256.size() != 64) return "sha256 must be 64 hex digits";
  return {};
}

std::shared_ptr<Transfer> transfer_by(const std::string& id) {
  for (auto& t : transfers) if (t->id == id) return t;
  return nullptr;
}

// Puts a transfer into the engine (from its kept request). False with the reason in its error.
// Jobee'sLair 1.0.2 Pre Release 4: whether another writer (the app's engine, or an older service still stopping) holds
// the partial file's lock (network.cpp lock_partial). Asked before a transfer starts so the app hears it at once; the
// engine's own lock is what keeps one writer.
bool partial_in_use(const std::string& partial) {
  const int fd = open(partial.c_str(), O_RDONLY | O_NOFOLLOW);
  if (fd < 0) return false;
  const bool held = flock(fd, LOCK_EX | LOCK_NB) != 0 && (errno == EWOULDBLOCK || errno == EAGAIN);
  close(fd);  // closing lets go of a lock taken here
  return held;
}

bool start_transfer(Transfer& t) {
  network::Request request;
  const std::string problem = build_request(t.request, request);
  if (!problem.empty()) { t.state = "failed"; t.error = problem; return false; }
  // The app's partial file must be ours to write, else the app keeps the download (perm.h).
  if (!jl_may_write((t.destination + ".part").c_str()) || !jl_may_write(t.destination.c_str())) {
    t.state = "failed"; t.error = "permission"; return false;
  }
  if (partial_in_use(t.destination + ".part")) { t.state = "failed"; t.error = network::PARTIAL_IN_USE; return false; }
  const std::string folder = t.destination.substr(0, t.destination.rfind('/'));
  if (jl_make_folders(folder.c_str()) != 0) { t.state = "failed"; t.error = "the download folder could not be made"; return false; }
  std::string error;
  const auto id = network::enqueue(std::move(request), error);
  if (!id) { t.state = "failed"; t.error = error; return false; }
  t.net = id; t.state = "queued"; t.error.clear(); t.release = false; t.handover = false; t.finished = 0;
  svc::log("transfer %s: started for %s", t.id.c_str(), t.destination.c_str());
  return true;
}

Json transfer_json(const Transfer& t) {
  Json j = Json::object();
  j.set("id", Json::of(t.id)).set("state", Json::of(t.state)).set("destination", Json::of(t.destination))
   .set("received", Json::of(t.received)).set("written", Json::of(t.written))
   .set("total", t.total_known || t.total ? Json::of(t.total) : Json())
   .set("bytesPerSecond", Json::of(t.bytes_per_second)).set("connections", Json::of(t.connections))
   .set("retries", Json::of(t.retries)).set("status", Json::of(t.status)).set("error", Json::of(t.error))
   .set("thenInstall", Json::of(t.then_install)).set("installId", Json::of(t.install_id));
  return j;
}

Json install_json(const Install& i) {
  Json j = Json::object();
  j.set("id", Json::of(i.id)).set("state", Json::of(i.state)).set("path", Json::of(i.path))
   .set("stream", Json::of(!i.url.empty())).set("written", Json::of(i.written))
   .set("total", i.total ? Json::of(i.total) : Json()).set("status", Json::of(i.status))
   .set("contentId", Json::of(i.content_id)).set("error", Json::of(i.error)).set("needsLink", Json::of(i.needs_link))
   .set("served", Json::of(i.served)).set("fetched", Json::of(i.fetched)).set("relinks", Json::of(i.relinks));
  return j;
}

// ---- Installs -----------------------------------------------------------------------------------------------------

std::shared_ptr<Install> install_by(const std::string& id) {
  for (auto& i : installs) if (i->id == id) return i;
  return nullptr;
}

void drop_old() {
  // The oldest finished ones go first once the lists are full.
  while (transfers.size() > MAX_TRANSFERS) {
    auto it = std::find_if(transfers.begin(), transfers.end(), [](auto& t) { return terminal(t->state); });
    if (it == transfers.end()) break;
    transfers.erase(it);
  }
  while (installs.size() > MAX_INSTALLS) {
    auto it = std::find_if(installs.begin(), installs.end(), [](auto& i) { return i->state != "queued" && i->state != "installing"; });
    if (it == installs.end()) break;
    installs.erase(it);
  }
}

void note_file(Install& install) {
  struct stat info;
  if (install.url.empty() && stat(install.path.c_str(), &info) == 0) {
    install.device = static_cast<unsigned long long>(info.st_dev);
    install.inode = static_cast<unsigned long long>(info.st_ino);
  }
}

std::shared_ptr<Install> queue_install(const std::string& path, const std::string& name) {
  auto install = std::make_shared<Install>();
  install->id = random_id("i");
  install->path = path;
  install->name = name;
  note_file(*install);
  installs.push_back(install);
  drop_old();
  dirty = true;
  g_changed.notify_all();
  return install;
}

// Lines from pkg_install_run, as native/ps5/package_installer.cpp reads them.
void installer_line(Install& i, const std::string& line) {
  std::lock_guard lock(g);
  if (line == "ready" || line == "p 0 0 stream") { if (i.state == "queued") i.state = "installing"; }
  else if (line.starts_with("started ")) { i.content_id = line.substr(8); i.state = "installing"; }
  else if (line.starts_with("p ")) {
    unsigned long long written = 0, total = 0;
    char status[48] = {};
    if (line.starts_with("p 0 0 log ")) { svc::log("install %s: %s", i.id.c_str(), line.c_str() + 10); return; }
    if (std::sscanf(line.c_str() + 2, "%llu %llu %47s", &written, &total, status) >= 2) {
      if (total || written) { i.written = written; i.total = total; }
      if (status[0] && std::strncmp(status, "retry-", 6) && std::strcmp(status, "http") && std::strcmp(status, "stream") &&
          std::strcmp(status, "verified") && std::strcmp(status, "unverified")) i.status = status;
      if (!std::strcmp(status, "unverified")) { i.status = "unverified"; i.written = 0; }
    }
  } else if (line.starts_with("stream ")) {
    unsigned long long served = 0, fetched = 0, ring = 0;
    unsigned relinks = 0;
    if (std::sscanf(line.c_str() + 7, "%llu %llu %llu %u", &served, &fetched, &ring, &relinks) == 4) {
      i.served = served; i.fetched = fetched; i.relinks = relinks;
    }
  } else if (line == "relink") {
    i.needs_link = true;
    svc::log("install %s: its link stopped working; waiting for the app to give another", i.id.c_str());
  } else if (line == "ok") {
    i.status = i.status == "completed" || (i.total && i.written >= i.total) ? "completed" : "playable";
    i.state = "completed"; i.written = i.total;
  } else if (line.starts_with("fail ")) {
    i.state = "failed";
    i.error = (line.size() > 14 ? line.substr(14) : std::string("refused")) + " (0x" + line.substr(5, 8) + ")";
  }
  dirty = true;
  g_changed.notify_all();
}

// Jobee'sLair 1.0.2 Pre Release 4: the installer's request is one value a line, so a value from a request body (a name,
// the user agent, a header) loses any line break or NUL instead of starting a line of its own.
std::string one_line(const std::string& value) {
  std::string out;
  out.reserve(value.size());
  for (const char c : value) if (c != '\n' && c != '\r' && c != '\0') out.push_back(c);
  return out;
}

void run_install(std::shared_ptr<Install> i) {
  int to[2], from[2];
  if (pipe(to) != 0 || pipe(from) != 0) {
    std::lock_guard lock(g);
    i->state = "failed"; i->error = "no pipe for the installer"; installing.reset(); return;
  }
  std::string request;
  {
    std::lock_guard lock(g);
    i->to_installer = to[1];
    if (i->url.empty()) request = "PKI1\n" + one_line(logical(i->path)) + "\n" + one_line(i->name) + "\n";
    else {
      request = "PKI2\n" + one_line(i->url) + "\n" + one_line(i->name) + "\n" + std::to_string(i->size) + "\n" + std::to_string(i->connections) + "\n" +
                std::to_string(i->ring_mib) + "\n" + (i->ca.empty() ? "-" : one_line(i->ca)) + "\n" + one_line(i->agent) + "\n" +
                std::to_string(i->headers.size()) + "\n";
      for (const auto& h : i->headers) request += one_line(h) + "\n";
    }
  }
  svc::log("install %s: %s", i->id.c_str(), i->url.empty() ? i->path.c_str() : "from its link (install while downloading)");
  if (write(to[1], request.data(), request.size()) != static_cast<ssize_t>(request.size())) {}
  const int input = to[0], output = from[1];
  std::thread installer([input, output] { pkg_install_run(input, output); close(output); close(input); });
  std::string line;
  char buffer[1024];
  for (ssize_t n; (n = read(from[0], buffer, sizeof buffer)) != 0;) {
    if (n < 0) { if (errno == EINTR) continue; break; }
    for (ssize_t k = 0; k < n; ++k) {
      if (buffer[k] != '\n') { if (line.size() < 2048) line.push_back(buffer[k]); continue; }
      installer_line(*i, line);
      line.clear();
    }
  }
  installer.join();
  close(from[0]);
  {
    std::lock_guard lock(g);
    close(to[1]);
    i->to_installer = -1;
    if (i->state != "completed" && i->state != "failed") { i->state = "failed"; i->error = "the installer stopped answering; check the console's Downloads"; }
    if (i->cancelled && i->state != "completed") i->state = "cancelled";
    i->finished = svc::wall();
    svc::log("install %s: %s %s", i->id.c_str(), i->state.c_str(), i->error.c_str());
    installing.reset();
    dirty = true;
    g_changed.notify_all();
  }
}

// ---- The engine's snapshots ------------------------------------------------------------------------------------

void poll_engine() {
  const auto snapshots = network::poll();
  std::lock_guard lock(g);
  for (const auto& s : snapshots) {
    auto it = std::find_if(transfers.begin(), transfers.end(), [&](auto& t) { return t->net == s.id; });
    if (it == transfers.end()) continue;
    Transfer& t = **it;
    t.received = s.received; t.written = s.written; t.total = s.total; t.total_known = s.total_known;
    t.bytes_per_second = s.bytes_per_second; t.connections = s.connections; t.retries = s.retries; t.status = s.status;
    if (!terminal(s.state)) { t.state = s.state; continue; }
    t.net = 0;
    t.finished = svc::wall();
    dirty = true;
    if (s.state == "cancelled" && (t.handover || t.release)) t.state = "paused";
    else t.state = s.state;
    t.error = s.error;
    svc::log("transfer %s: %s %s", t.id.c_str(), t.state.c_str(), t.error.c_str());
    // Owners for the finished file and its receipt (the partial file got them when it was made).
    if (t.state == "completed") {
      jl_adopt_path(t.destination.c_str());
      jl_adopt_path((t.destination + ".complete").c_str());
      if (t.then_install && t.install_id.empty() && package_path(t.destination)) t.install_id = queue_install(t.destination, t.then_name)->id;
    }
    if (t.state == "completed" || t.state == "failed") whendone.worked = true;
  }
  g_changed.notify_all();
}

// ---- State on disk ---------------------------------------------------------------------------------------------------

Json state_json(bool full) {
  Json root = Json::object();
  root.set("protocol", Json::of(PROTOCOL)).set("version", Json::of(JL_SERVICE_VERSION)).set("pid", Json::of(static_cast<int>(getpid())));
  Json list = Json::array();
  for (const auto& t : transfers) {
    Json j = transfer_json(*t);
    if (full) j.set("request", t->request).set("thenName", Json::of(t->then_name)).set("finished", Json::of(static_cast<double>(t->finished)))
               .set("handover", Json::of(t->handover));
    list.push(std::move(j));
  }
  root.set("transfers", std::move(list));
  Json ilist = Json::array();
  for (const auto& i : installs) {
    Json j = install_json(*i);
    if (full) j.set("name", Json::of(i->name)).set("finished", Json::of(static_cast<double>(i->finished)))
               .set("device", Json::of(static_cast<double>(i->device))).set("inode", Json::of(static_cast<double>(i->inode)));
    ilist.push(std::move(j));
  }
  root.set("installs", std::move(ilist));
  Json w = Json::object();
  const int left = whendone.countdown_at > 0 ? std::max(0, static_cast<int>(whendone.countdown_at - svc::now() + 0.999)) : -1;
  w.set("action", Json::of(whendone.action)).set("pending", Json::of(whendone.pending)).set("countdown", left >= 0 ? Json::of(left) : Json());
  root.set("whenDone", std::move(w));
  return root;
}

void save_state() {
  write_file(config.folder + "/state.json", jl::dump(state_json(true)));
  dirty = false;
  last_save = svc::now();
}

// Transfers from a state file (this service's last run, or the one that handed over). `resume`: those that ran go on.
void load_transfers(const Json& root, bool resume) {
  const Json* list = root.get("transfers");
  if (!list || list->type != Json::Array) return;
  for (const Json& j : list->items) {
    auto t = std::make_shared<Transfer>();
    t->id = j.str("id");
    if (t->id.empty() || transfer_by(t->id)) continue;
    if (const Json* request = j.get("request")) t->request = *request; else continue;
    t->destination = t->request.str("destination");
    t->state = j.str("state", "paused");
    t->then_install = j.flag("thenInstall");
    t->then_name = j.str("thenName");
    t->install_id = j.str("installId");
    t->written = static_cast<std::uint64_t>(j.num("written"));
    t->total = static_cast<std::uint64_t>(j.num("total"));
    t->error = j.str("error");
    t->finished = static_cast<long long>(j.num("finished"));
    const bool ran = !terminal(t->state) || (resume && j.flag("handover"));
    if (!terminal(t->state)) t->state = "paused";
    transfers.push_back(t);
    if (resume && ran) start_transfer(*t);
  }
  if (const Json* ilist = root.get("installs"); ilist && ilist->type == Json::Array) {
    for (const Json& j : ilist->items) {
      auto i = std::make_shared<Install>();
      i->id = j.str("id");
      if (i->id.empty() || install_by(i->id)) continue;
      i->path = j.str("path"); i->name = j.str("name"); i->state = j.str("state");
      i->status = j.str("status"); i->content_id = j.str("contentId"); i->error = j.str("error");
      i->written = static_cast<std::uint64_t>(j.num("written")); i->total = static_cast<std::uint64_t>(j.num("total"));
      i->finished = static_cast<long long>(j.num("finished"));
      i->device = static_cast<unsigned long long>(j.num("device"));
      i->inode = static_cast<unsigned long long>(j.num("inode"));
      // One that was running when the last service ended is not known to have finished.
      if (i->state == "queued" || i->state == "installing") { i->state = "failed"; i->error = "the download service stopped during the install"; }
      installs.push_back(i);
    }
  }
}

// ---- HTTP -------------------------------------------------------------------------------------------------------------

struct Request { std::string method, path, body, token, host, origin; };

bool send_all(int s, const std::string& data) {
  std::size_t at = 0;
  while (at < data.size()) {
    const ssize_t n = send(s, data.data() + at, data.size() - at, MSG_NOSIGNAL);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    at += static_cast<std::size_t>(n);
  }
  return true;
}

void reply(int s, int status, const Json& body) {
  const char* reason = status == 200 ? "OK" : status == 400 ? "Bad Request" : status == 401 ? "Unauthorized" : status == 403 ? "Forbidden" :
                       status == 404 ? "Not Found" : status == 405 ? "Method Not Allowed" : status == 409 ? "Conflict" : status == 413 ? "Payload Too Large" : "Error";
  const std::string text = jl::dump(body);
  char head[256];
  std::snprintf(head, sizeof head, "HTTP/1.1 %d %s\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: %zu\r\nConnection: close\r\n\r\n",
                status, reason, text.size());
  send_all(s, head + text);
}

Json error_json(const std::string& message) { return Json::object().set("error", Json::of(message)); }

bool read_request(int s, Request& r) {
  std::string data;
  char buffer[4096];
  std::size_t end = std::string::npos;
  while ((end = data.find("\r\n\r\n")) == std::string::npos) {
    if (data.size() > MAX_HEAD) return false;
    const ssize_t n = recv(s, buffer, sizeof buffer, 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    data.append(buffer, static_cast<std::size_t>(n));
  }
  const std::string head = data.substr(0, end);
  std::string body = data.substr(end + 4);
  const auto line_end = head.find("\r\n");
  const std::string first = head.substr(0, line_end);
  const auto a = first.find(' '), b = first.find(' ', a + 1);
  if (a == std::string::npos || b == std::string::npos) return false;
  r.method = first.substr(0, a);
  r.path = first.substr(a + 1, b - a - 1);
  std::size_t length = 0;
  for (std::size_t at = line_end; at != std::string::npos && at < head.size();) {
    const auto next = head.find("\r\n", at + 2);
    const std::string field = head.substr(at + 2, (next == std::string::npos ? head.size() : next) - at - 2);
    at = next;
    const auto colon = field.find(':');
    if (colon == std::string::npos) continue;
    std::string name = field.substr(0, colon);
    for (char& c : name) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    std::string value = field.substr(colon + 1);
    while (!value.empty() && value.front() == ' ') value.erase(value.begin());
    if (name == "content-length") length = static_cast<std::size_t>(std::strtoull(value.c_str(), nullptr, 10));
    else if (name == "x-jl-token") r.token = value;
    else if (name == "host") r.host = value;
    else if (name == "origin") r.origin = value;
  }
  if (length > MAX_BODY) return false;
  while (body.size() < length) {
    const ssize_t n = recv(s, buffer, std::min(sizeof buffer, length - body.size()), 0);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return false;
    body.append(buffer, static_cast<std::size_t>(n));
  }
  r.body = body.substr(0, length);
  return true;
}

bool same_token(const std::string& a, const std::string& b) {
  if (a.size() != b.size() || a.empty()) return false;
  unsigned char diff = 0;
  for (std::size_t i = 0; i < a.size(); ++i) diff |= static_cast<unsigned char>(a[i] ^ b[i]);
  return diff == 0;
}

// The token, or the one the app has written to <folder>/token since (read again at most once a second).
// Jobee'sLair 1.0.2 Pre Release 4: the token and when it was last read are shared by every client thread (each request
// runs on its own detached thread), so they are read and changed under their own lock.
std::mutex token_lock;
std::string current_token() {
  std::lock_guard lock(token_lock);
  return config.token;
}

bool authorised(const std::string& token) {
  static double read_at = 0;
  std::lock_guard lock(token_lock);
  if (same_token(token, config.token)) return true;
  if (svc::now() - read_at < 1) return false;
  read_at = svc::now();
  std::string text;
  if (!read_file(config.folder + "/token", text, 256)) return false;
  while (!text.empty() && (text.back() == '\n' || text.back() == '\r' || text.back() == ' ')) text.pop_back();
  if (text.size() < 16) return false;
  config.token = text;
  return same_token(token, config.token);
}

void begin_handover();

void route(int s, const Request& r) {
  const std::string expected_host = "127.0.0.1:" + std::to_string(config.port), local_host = "localhost:" + std::to_string(config.port);
  if (!r.origin.empty() || (r.host != expected_host && r.host != local_host)) return reply(s, 403, error_json("local clients only"));
  if (!authorised(r.token)) return reply(s, 401, error_json("token"));
  Json body;
  if (!r.body.empty() && !jl::JsonReader(r.body).parse(body)) return reply(s, 400, error_json("the body is not JSON"));
  const bool get = r.method == "GET", post = r.method == "POST";
  if (!get && !post) return reply(s, 405, error_json("GET or POST"));
  const std::string& p = r.path;
  std::unique_lock lock(g);
  if (p == "/v1/hello" && get)
    return reply(s, 200, Json::object().set("service", Json::of("jl-download-service")).set("protocol", Json::of(PROTOCOL))
                          .set("version", Json::of(JL_SERVICE_VERSION)).set("pid", Json::of(static_cast<int>(getpid())))
                          .set("handingOver", Json::of(handing_over)));
  if (p == "/v1/state" && get) return reply(s, 200, state_json(false));
  if (handing_over || stopping) return reply(s, 409, error_json("handing over"));
  if (p == "/v1/transfers" && post) {
    const std::string destination = body.str("destination");
    network::Request check;
    const std::string problem = build_request(body, check);
    if (!problem.empty()) return reply(s, 400, error_json(problem));
    for (auto& t : transfers) {
      if (t->destination != destination) continue;
      // The same download: attached to as it is (the app opened again), restarted if it stopped.
      if (t->state == "completed") {
        struct stat info;
        if (stat(destination.c_str(), &info) == 0) return reply(s, 200, transfer_json(*t).set("attached", Json::of(true)));
      } else if (!terminal(t->state)) return reply(s, 200, transfer_json(*t).set("attached", Json::of(true)));
      t->request = body;
      t->then_install = body.flag("thenInstall");
      t->then_name = body.str("thenName");
      t->install_id.clear();
      if (!start_transfer(*t)) {
        const int code = t->error == "permission" || t->error == network::PARTIAL_IN_USE ? 409 : 400;
        return reply(s, code, error_json(t->error));
      }
      dirty = true;
      return reply(s, 200, transfer_json(*t).set("attached", Json::of(false)));
    }
    auto t = std::make_shared<Transfer>();
    t->id = random_id("t");
    t->request = body;
    t->destination = destination;
    t->then_install = body.flag("thenInstall");
    t->then_name = body.str("thenName");
    if (!start_transfer(*t)) return reply(s, t->error == "permission" || t->error == network::PARTIAL_IN_USE ? 409 : 400, error_json(t->error));
    transfers.push_back(t);
    drop_old();
    dirty = true;
    return reply(s, 200, transfer_json(*t).set("attached", Json::of(false)));
  }
  if (p.starts_with("/v1/transfers/")) {
    std::string rest = p.substr(14);
    const bool cancel = rest.ends_with("/cancel"), release = rest.ends_with("/release");
    if (cancel) rest.resize(rest.size() - 7);
    if (release) rest.resize(rest.size() - 8);
    auto t = transfer_by(rest);
    if (!t) return reply(s, 404, error_json("no such transfer"));
    if (get && !cancel && !release) return reply(s, 200, transfer_json(*t));
    if (post && (cancel || release)) {
      if (t->net) { if (release) t->release = true; network::cancel(t->net); }
      else if (!terminal(t->state)) t->state = release ? "paused" : "cancelled";
      // A cancelled "then install" is not installed later.
      t->then_install = t->then_install && !cancel;
      dirty = true;
      return reply(s, 200, transfer_json(*t));
    }
    return reply(s, 405, error_json("method"));
  }
  if (p == "/v1/installs" && post) {
    const std::string path = body.str("path"), url = body.str("url");
    if (url.empty() && !package_path(path)) return reply(s, 400, error_json("the package path is not allowed"));
    if (!url.empty() && !(url.starts_with("https://") || url.starts_with("http://"))) return reply(s, 400, error_json("url must be an http(s) link"));
    const std::string key = url.empty() ? path : body.str("key", url);
    // A stream install is known by the key the app gives (its download's destination), kept in its path.
    struct stat file{};
    const bool known = url.empty() && stat(path.c_str(), &file) == 0;
    for (auto& i : installs) {
      const bool same_file = known && i->inode && i->device == static_cast<unsigned long long>(file.st_dev) &&
                             i->inode == static_cast<unsigned long long>(file.st_ino);
      if (i->path != key && !same_file) continue;
      const bool recent = i->state == "completed" && svc::wall() - i->finished < 6 * 3600;
      if (i->state == "queued" || i->state == "installing" || recent) return reply(s, 200, install_json(*i).set("attached", Json::of(true)));
    }
    auto i = std::make_shared<Install>();
    i->id = random_id("i");
    i->path = key;
    i->url = url;
    i->name = body.str("name");
    i->size = static_cast<std::uint64_t>(body.num("size"));
    i->connections = static_cast<unsigned>(std::clamp(body.num("connections", 4), 1.0, 16.0));
    i->ring_mib = static_cast<unsigned>(std::clamp(body.num("ringMiB", 96), 16.0, 512.0));
    i->ca = config.ca;
    i->agent = body.str("userAgent");
    note_file(*i);
    if (const Json* headers = body.get("headers"); headers && headers->type == Json::Object)
      for (const auto& [name, value] : headers->fields)
        if (value.type == Json::String && i->headers.size() < 16 && name.find_first_of("\r\n:") == std::string::npos &&
            value.text.find_first_of("\r\n") == std::string::npos) i->headers.push_back(name + ": " + value.text);
    installs.push_back(i);
    drop_old();
    dirty = true;
    g_changed.notify_all();
    return reply(s, 200, install_json(*i).set("attached", Json::of(false)));
  }
  if (p.starts_with("/v1/installs/")) {
    std::string rest = p.substr(13);
    const bool link = rest.ends_with("/link"), cancel = rest.ends_with("/cancel");
    if (link) rest.resize(rest.size() - 5);
    if (cancel) rest.resize(rest.size() - 7);
    auto i = install_by(rest);
    if (!i) return reply(s, 404, error_json("no such install"));
    if (get && !link && !cancel) return reply(s, 200, install_json(*i));
    if (post && link) {
      const std::string url = body.str("url");
      if (!i->needs_link || i->to_installer < 0) return reply(s, 409, error_json("no link is asked for"));
      const std::string line = url.starts_with("http") && url.find_first_of("\r\n") == std::string::npos ? "url " + url + "\n" : "none\n";
      if (write(i->to_installer, line.data(), line.size()) != static_cast<ssize_t>(line.size())) {}
      i->needs_link = false;
      return reply(s, 200, install_json(*i));
    }
    if (post && cancel) {
      // The console keeps installing what it accepted (and a stream is still served): this stops the reporting only.
      i->cancelled = true;
      if (i->state == "queued") i->state = "cancelled";
      dirty = true;
      return reply(s, 200, install_json(*i));
    }
    return reply(s, 405, error_json("method"));
  }
  if (p == "/v1/whendone") {
    if (post) {
      const std::string action = body.str("action", "none");
      if (action != "none" && action != "off" && action != "rest") return reply(s, 400, error_json("action must be none, off or rest"));
      if (action != whendone.action) { whendone.worked = false; whendone.idle_since = 0; }
      whendone.action = action;
      // Jobee'sLair 1.0.2 Pre Release 4: `pending` counts everything the app's queue still has coming by itself (queued,
      // resolving, between parts, extracting, installing, waiting for its own next try); `busy` says the same as one.
      // The app's work is work here too: it holds the countdown, and once it is done the console may turn off.
      const double pending = body.num("pending", 0);
      whendone.pending = pending > 0 ? static_cast<int>(std::min(pending, 1e6)) : 0;
      if (body.flag("busy") && !whendone.pending) whendone.pending = 1;
      whendone.notice = body.str("notice");
      if (body.flag("worked") || whendone.pending) whendone.worked = true;
      if (action == "none") whendone.countdown_at = 0;
      dirty = true;
    }
    const Json state = state_json(false);
    return reply(s, 200, *state.get("whenDone"));
  }
  if (p == "/v1/limit" && post) {
    // The app's speed limit, for the transfers here too (0: none).
    const double bytes = body.num("bytesPerSecond", 0);
    if (bytes < 0 || bytes > 1e12) return reply(s, 400, error_json("bytesPerSecond out of range"));
    network::set_rate_limit(static_cast<std::uint64_t>(bytes));
    return reply(s, 200, Json::object().set("bytesPerSecond", Json::of(bytes)));
  }
  if (p == "/v1/handover" && post) {
    if (installing) return reply(s, 409, Json::object().set("error", Json::of("busy")).set("what", Json::of("install")));
    lock.unlock();
    begin_handover();
    return reply(s, 200, Json::object().set("ok", Json::of(true)));
  }
  if (p == "/v1/stop" && post) {
    // The app turned the service off: every transfer stops where it is (checkpoints kept) for the app to carry on;
    // a running install is finished first.
    stopping = true;
    for (auto& t : transfers) if (t->net) { t->release = true; network::cancel(t->net); }
    dirty = true;
    g_changed.notify_all();
    return reply(s, 200, Json::object().set("ok", Json::of(true)));
  }
  return reply(s, 404, error_json("no such call"));
}

void serve_client(int s) {
  struct timeval timeout = {10, 0};
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
  setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout);
  Request r;
  if (read_request(s, r)) route(s, r);
  close(s);
  --clients;
}

void accept_loop() {
  for (;;) {
    const int s = accept(listen_fd, nullptr, nullptr);
    {
      std::lock_guard lock(g);
      if (exit_now) { if (s >= 0) close(s); return; }
    }
    if (s < 0) { if (errno == EINTR || errno == ECONNABORTED) continue; usleep(100000); continue; }
    if (clients.load() >= MAX_CLIENTS) { close(s); continue; }
    ++clients;
    std::thread(serve_client, s).detach();
  }
}

// ---- Handing over to a newer service ------------------------------------------------------------------------

void begin_handover() {
  std::unique_lock lock(g);
  handing_over = true;
  for (auto& t : transfers) if (t->net) { t->handover = true; network::cancel(t->net); }
  lock.unlock();
  // Every transfer stops and keeps its checkpoint before the new service may open the files (25 s at most: the new
  // one's request waits 30).
  bool running = true;
  for (int waited = 0; waited < 250 && running; ++waited) {
    poll_engine();
    lock.lock();
    running = std::any_of(transfers.begin(), transfers.end(), [](auto& t) { return t->net != 0; });
    lock.unlock();
    if (running) usleep(100000);
  }
  lock.lock();
  // Jobee'sLair 1.0.2 Pre Release 4: handover.json is written once the transfers have stopped, and one still stopping
  // (its partial still open here) is handed over paused, never to be resumed by the new service while this one may
  // still write it: the app asks for it again once this one has exited (the partial's lock refuses it until then).
  Json handed = state_json(true);
  std::size_t still = 0;
  for (auto& [name, list] : handed.fields) {
    if (name != "transfers") continue;
    for (Json& j : list.items) {
      const auto t = transfer_by(j.str("id"));
      if (t && t->net) { j.set("state", Json::of("paused")).set("handover", Json::of(false)); ++still; }
    }
  }
  write_file(config.folder + "/handover.json", jl::dump(handed));
  save_state();
  svc::log("handing over: %zu transfers written for the next service (%zu still stopping, handed over paused)", transfers.size(), still);
  handed_over = true;
  g_changed.notify_all();
  lock.unlock();
}

int bind_port(int port) {
  const int s = socket(AF_INET, SOCK_STREAM, 0);
  if (s < 0) return -1;
  const int one = 1;
  setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  sockaddr_in address{};
  address.sin_family = AF_INET;
  address.sin_port = htons(static_cast<std::uint16_t>(port));
  address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (bind(s, reinterpret_cast<sockaddr*>(&address), sizeof address) != 0 || listen(s, 16) != 0) { const int e = errno; close(s); errno = e; return -1; }
  return s;
}

// One request to the service already on the port: the status, and the body.
int ask_old(const char* method, const char* path, std::string& body) {
  const int s = socket(AF_INET, SOCK_STREAM, 0);
  if (s < 0) return -1;
  struct timeval timeout = {30, 0};
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
  sockaddr_in address{};
  address.sin_family = AF_INET;
  address.sin_port = htons(static_cast<std::uint16_t>(config.port));
  address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (connect(s, reinterpret_cast<sockaddr*>(&address), sizeof address) != 0) { close(s); return -1; }
  const std::string request = std::string(method) + " " + path + " HTTP/1.1\r\nHost: 127.0.0.1:" + std::to_string(config.port) +
                              "\r\nX-JL-Token: " + current_token() + "\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";
  send_all(s, request);
  std::string data;
  char buffer[4096];
  for (ssize_t n; (n = recv(s, buffer, sizeof buffer, 0)) > 0;) data.append(buffer, static_cast<std::size_t>(n));
  close(s);
  int status = 0;
  if (std::sscanf(data.c_str(), "HTTP/1.1 %d", &status) != 1) return -1;
  const auto end = data.find("\r\n\r\n");
  body = end == std::string::npos ? std::string() : data.substr(end + 4);
  return status;
}

// The port, from an older service if one has it. 0 ready, 1 the same version runs (kept), 2 the old one is busy, -1 error.
int take_port() {
  listen_fd = bind_port(config.port);
  if (listen_fd >= 0) return 0;
  if (errno != EADDRINUSE) return -1;
  std::string body;
  const int status = ask_old("GET", "/v1/hello", body);
  Json hello;
  if (status != 200 || !jl::JsonReader(body).parse(hello)) { svc::log("the port is taken by something that is not a service we can talk to (%d)", status); return -1; }
  const std::string theirs = hello.str("version");
  if (theirs == JL_SERVICE_VERSION && static_cast<int>(hello.num("protocol")) == PROTOCOL) return 1;
  svc::log("handover: %s runs; asking it to hand over to %s", theirs.c_str(), JL_SERVICE_VERSION);
  const int handed = ask_old("POST", "/v1/handover", body);
  if (handed == 409) return 2;
  if (handed != 200) return -1;
  for (int tries = 0; tries < 150; ++tries) {
    listen_fd = bind_port(config.port);
    if (listen_fd >= 0) return 0;
    usleep(100000);
  }
  return -1;
}

std::string old_version() {
  std::string body;
  Json hello;
  return ask_old("GET", "/v1/hello", body) == 200 && jl::JsonReader(body).parse(hello) ? hello.str("version") : std::string("?");
}

// ---- When done ----------------------------------------------------------------------------------------------------

bool busy() {
  return installing || std::any_of(transfers.begin(), transfers.end(), [](auto& t) { return !terminal(t->state); }) ||
         std::any_of(installs.begin(), installs.end(), [](auto& i) { return i->state == "queued"; });
}

// Called with g held, four times a second.
void tick_whendone() {
  if (whendone.action == "none") { whendone.countdown_at = 0; return; }
  const double now = svc::now();
  if (busy()) { whendone.worked = true; whendone.idle_since = 0; if (whendone.countdown_at) { whendone.countdown_at = 0; svc::log("when done: new work; countdown stopped"); } return; }
  // Waiting on the app's queue: it says how many more it has (any work it still does by itself: it stops the countdown
  // too); with the app closed they wait for it, so none count.
  const bool more = whendone.pending > 0 && svc::app_running(config.title);
  if (more && whendone.countdown_at) svc::log("when done: the app has work again; countdown stopped");
  if (!whendone.worked || more) { whendone.idle_since = 0; whendone.countdown_at = 0; return; }
  if (!whendone.idle_since) { whendone.idle_since = now; return; }
  if (!whendone.countdown_at && now - whendone.idle_since >= 30) {
    whendone.countdown_at = now + 60;
    std::string text = whendone.notice.empty() ? std::string("Downloads are done. The console turns ") + (whendone.action == "off" ? "off" : "to rest mode") + " in 60 seconds."
                                               : whendone.notice;
    if (const auto at = text.find("{seconds}"); at != std::string::npos) text.replace(at, 9, "60");
    svc::notify(text);
    svc::log("when done: %s in 60 s", whendone.action.c_str());
    dirty = true;
    return;
  }
  if (whendone.countdown_at && now >= whendone.countdown_at) {
    const std::string action = whendone.action;
    whendone.action = "none"; whendone.countdown_at = 0; whendone.worked = false;
    dirty = true;
    save_state();
    if (svc::game_running(config.title)) { svc::log("when done: a game runs; the console stays on"); return; }
    svc::log("when done: %s now", action.c_str());
    if (!svc::power(action)) svc::log("when done: the console's call for %s is not there", action.c_str());
  }
}

// ---- Startup ----------------------------------------------------------------------------------------------------------

bool read_line(std::string& out) {
  out.clear();
  for (;;) {
    char c;
    const ssize_t n = read(STDIN_FILENO, &c, 1);
    if (n != 1) return false;
    if (c == '\n') return true;
    if (out.size() > 4096) return false;
    out.push_back(c);
  }
}

void file_created(int fd, const char* path) { jl_adopt_fd(fd, path); }
} // namespace

// The engine's platform (native/shared/network.hpp) for the service.
namespace network {
bool platform_start(std::string& error) { return svc::net_start(error); }
void platform_stop() { svc::net_stop(); }
const char* ca_path() { return config.ca.empty() ? nullptr : config.ca.c_str(); }
void platform_log(const char* line) { svc::log("%s", line); }
}

int main() {
  std::signal(SIGPIPE, SIG_IGN);
  std::string magic, protocol, port;
  if (!read_line(magic) || magic != "JLS1" || !read_line(protocol) || !read_line(config.app_version) || !read_line(config.token) ||
      !read_line(config.folder) || !read_line(config.ca) || !read_line(config.title) || !read_line(port)) return 1;
  if (config.ca == "-") config.ca.clear();
#ifndef JL_SERVICE_HOST_TEST
  // The console's own list when the app named no merged one.
  if (config.ca.empty() || access(config.ca.c_str(), R_OK) != 0) config.ca = "/system/common/cert/CA_LIST.cer";
#endif
  config.port = std::atoi(port.c_str());
  if (config.token.size() < 16 || config.token.size() > 128 || config.folder.empty() || config.folder[0] != '/' ||
      config.folder.find("..") != std::string::npos || config.port < 1024 || config.port > 65535) return 1;
  jl_make_folders(config.folder.c_str());
  svc::log_open(config.folder);
  svc::log("download service %s (protocol %d) for app %s, pid %d, euid %u", JL_SERVICE_VERSION, PROTOCOL, config.app_version.c_str(),
           static_cast<int>(getpid()), static_cast<unsigned>(geteuid()));
  if (std::atoi(protocol.c_str()) != PROTOCOL) { answer("error protocol " + protocol + " is not " + std::to_string(PROTOCOL)); return 1; }
  const int taken = take_port();
  if (taken == 1) { answer(std::string("kept ") + JL_SERVICE_VERSION); return 0; }
  if (taken == 2) { answer("busy " + old_version()); return 0; }
  if (taken < 0) { answer("error the port " + std::to_string(config.port) + " could not be had"); return 1; }

  network::set_log_tag("service");
  network::set_file_created(file_created);
  if (!network::start()) { answer("error the network did not start"); return 1; }
  {
    std::lock_guard lock(g);
    std::string text;
    Json root;
    // A handover first (the transfers that ran go on), else this service's own last state (nothing resumes by itself:
    // the app asks for each again).
    if (read_file(config.folder + "/handover.json", text) && jl::JsonReader(text).parse(root)) {
      load_transfers(root, true);
      unlink((config.folder + "/handover.json").c_str());
      svc::log("handover: took %zu transfers", transfers.size());
    } else if (read_file(config.folder + "/state.json", text) && jl::JsonReader(text).parse(root)) {
      load_transfers(root, false);
    }
    save_state();
  }
  answer(std::string("ready ") + JL_SERVICE_VERSION + " " + std::to_string(getpid()));
  std::thread acceptor(accept_loop);

  for (;;) {
    poll_engine();
    std::shared_ptr<Install> next;
    {
      std::unique_lock lock(g);
      if (!installing && !handing_over) {
        for (auto& i : installs) if (i->state == "queued" && !i->cancelled) { next = i; break; }
        if (next) { installing = next; next->state = "installing"; }
      }
      tick_whendone();
      if (dirty && (svc::now() - last_save >= 2 || !busy())) save_state();
      const bool idle_stop = stopping && !installing && !std::any_of(transfers.begin(), transfers.end(), [](auto& t) { return t->net != 0; });
      const bool handed = handed_over && !installing;
      if (idle_stop || handed) { exit_now = true; save_state(); }
      if (!exit_now) g_changed.wait_for(lock, std::chrono::milliseconds(250));
    }
    if (next) std::thread([next] { run_install(next); }).detach();
    {
      std::lock_guard lock(g);
      if (exit_now) break;
    }
  }
  svc::log("download service: %s", handing_over ? "handed over; exiting" : "stopped by the app");
  shutdown(listen_fd, SHUT_RDWR);
  // accept() may not return on shutdown alone: a connection of our own wakes it.
  {
    const int wake = socket(AF_INET, SOCK_STREAM, 0);
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_port = htons(static_cast<std::uint16_t>(config.port));
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (wake >= 0) { connect(wake, reinterpret_cast<sockaddr*>(&address), sizeof address); close(wake); }
  }
  acceptor.join();
  close(listen_fd);
  // Clients still answering get a moment.
  for (int i = 0; i < 20 && clients.load(); ++i) usleep(50000);
  network::stop();
  return 0;
}
