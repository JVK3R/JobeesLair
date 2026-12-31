// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#include "network.hpp"
#include "image_loader.hpp"
#include "app_config.hpp"
#include "filesystem_access.hpp"
#include "platform/ps5/system.hpp"
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <string>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#if PS5_REACT_NETWORKING
#include <openssl/x509.h>
#include <openssl/x509_vfy.h>
extern "C" {
int sceNetInit(void);
int sceNetTerm(void);
int sceNetPoolCreate(const char*, int, int);
int sceNetPoolDestroy(int);
}
namespace network {
namespace {
int pool = -1; bool initialized = false;
constexpr const char* system_certificates = "/system/common/cert/CA_LIST.cer";
// MODIFIED (Jobee'sLair 1.0.2): the list curl checks servers against. The console's own list ages with its firmware
// (an older one fails hosts signed by newer roots), so Mozilla's, shipped as /app0/cacert.pem (tools/build_ps5.py),
// is added to it once per launch in the title's data folder; any step failing leaves the console's list alone.
std::string certificates = system_certificates;

bool read_all(const char* path, std::string& out) {
  const int fd = open(path, O_RDONLY);
  if (fd < 0) return false;
  out.clear();
  char buffer[64 * 1024];
  for (;;) {
    const ssize_t got = read(fd, buffer, sizeof buffer);
    if (got < 0 && errno == EINTR) continue;
    if (got < 0 || out.size() + static_cast<std::size_t>(got) > 8u * 1024 * 1024) { close(fd); return false; }
    if (got == 0) break;
    out.append(buffer, static_cast<std::size_t>(got));
  }
  close(fd);
  return true;
}

std::size_t count_certificates(const std::string& text) {
  std::size_t count = 0;
  for (std::size_t at = text.find("-----BEGIN CERTIFICATE-----"); at != std::string::npos;
       at = text.find("-----BEGIN CERTIFICATE-----", at + 1)) ++count;
  return count;
}

bool write_all(const char* path, const std::string& text) {
  const int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (fd < 0) return false;
  std::size_t at = 0;
  while (at < text.size()) {
    const ssize_t put = write(fd, text.data() + at, text.size() - at);
    if (put < 0 && errno == EINTR) continue;
    if (put <= 0) { close(fd); return false; }
    at += static_cast<std::size_t>(put);
  }
  return close(fd) == 0;
}

// How many certificates OpenSSL takes from the file (as curl will read it), 0 when it refuses the file.
int loadable(const char* path) {
  X509_STORE* store = X509_STORE_new();
  if (!store) return 0;
  const int held = X509_STORE_load_file(store, path) == 1 ? sk_X509_OBJECT_num(X509_STORE_get0_objects(store)) : 0;
  X509_STORE_free(store);
  return held;
}

void merge_certificates() {
  char shipped[512];
  std::string console, mozilla;
  if (!resolve_filesystem_path("/app0/cacert.pem", shipped, sizeof shipped) || !read_all(shipped, mozilla)) {
    hui::sys::log("[PS5-REACT] certificates: console list only, cacert.pem unreadable errno=%d", errno);
    return;
  }
  if (!read_all(system_certificates, console)) {
    hui::sys::log("[PS5-REACT] certificates: console list only, it could not be read whole errno=%d", errno);
    return;
  }
  const std::size_t from_console = count_certificates(console), from_mozilla = count_certificates(mozilla);
  if (!from_console || !from_mozilla) {
    hui::sys::log("[PS5-REACT] certificates: console list only (%zu console, %zu Mozilla)", from_console, from_mozilla);
    return;
  }
  char directory[256], merged[320], temporary[340];
  std::snprintf(directory, sizeof directory, "/data/ps5-react/%s", PS5_REACT_TITLE);
  std::snprintf(merged, sizeof merged, "%s/cacert-merged.pem", directory);
  std::snprintf(temporary, sizeof temporary, "%s.tmp", merged);
  (void)mkdir("/data/ps5-react", 0700);
  (void)mkdir(directory, 0700);
  std::string text = console;
  if (!text.empty() && text.back() != '\n') text.push_back('\n');
  text += mozilla;
  // Checked before it replaces the last launch's file: OpenSSL must take it whole, with every Mozilla certificate.
  const int held = write_all(temporary, text) ? loadable(temporary) : 0;
  if (held < static_cast<int>(from_mozilla) || rename(temporary, merged) != 0) {
    hui::sys::log("[PS5-REACT] certificates: console list only, the merged list failed (held %d of %zu) errno=%d",
                  held, from_console + from_mozilla, errno);
    unlink(temporary);
    return;
  }
  certificates = merged;
  hui::sys::log("[PS5-REACT] certificates: %s, %d held (%zu console + %zu Mozilla)", merged, held, from_console, from_mozilla);
}
}
bool platform_start(std::string& error) {
  if (!console_filesystem_accessible()) {
    error = "native networking requires successful console filesystem elevation"; return false;
  }
  if (access(system_certificates, R_OK) != 0) {
    error = "native networking cannot read the system certificate store"; return false;
  }
  certificates = system_certificates;
  merge_certificates();
  initialized = sceNetInit() == 0;
  pool = sceNetPoolCreate("ps5-react-http", 1024*1024, 0);
  if (pool < 0) {
    if (initialized) sceNetTerm(); initialized = false;
    error = "native networking could not create its libSceNet pool"; return false;
  }
  return true;
}
void platform_stop() {
  if (pool >= 0) sceNetPoolDestroy(pool);
  if (initialized) sceNetTerm();
  pool = -1; initialized = false;
}
const char* ca_path() { return certificates.c_str(); }
// The title's heap (platform app_heap.c), so download telemetry shows how close it runs.
extern "C" void hui_heap_stats(std::size_t* live_bytes, std::size_t* peak_bytes, std::size_t* blocks, std::size_t* failures);
extern "C" void hui_heap_capacity(std::size_t* size, std::size_t* flexible_before, std::size_t* flexible_after);
void platform_log(const char* line) {
  std::size_t live = 0, peak = 0, blocks = 0, failures = 0, size = 0;
  hui_heap_stats(&live, &peak, &blocks, &failures);
  hui_heap_capacity(&size, nullptr, nullptr);
  const images::Memory image = images::memory();
  hui::sys::log("[PS5-REACT] %s heap=%zu/%zuMiB peak=%zuMiB failed=%zu img=%zu+%zuMiB", line, live >> 20, size >> 20,
                peak >> 20, failures, image.encoded >> 20, image.decoded >> 20);
}
}
#endif
