// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The download service's console calls on the PS5 (a loader payload). Own code. The names it looks up by path
// (libSceSystemStateMgr) are loaded only when they are needed, so a firmware without them still runs the service.
#include "service_platform.hpp"
#include <arpa/inet.h>
#include <cerrno>
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fcntl.h>
#include <mutex>
#include <netdb.h>
#include <netinet/in.h>
#include <string>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>
extern "C" {
#include <ps5/kernel.h>
#include "perm.h"
int sceNetInit(void);
int sceLncUtilGetAppId(const char*);
int sceSystemServiceGetAppIdOfRunningBigApp(void);
int sceKernelLoadStartModule(const char*, size_t, const void*, unsigned, void*, int*);
typedef struct { char useless[45]; char message[3075]; } NotifyRequest;
int sceKernelSendNotificationRequest(int, NotifyRequest*, size_t, int);
}

namespace svc {
namespace {
std::mutex log_lock;
std::string log_path;
constexpr long LOG_LIMIT = 1024 * 1024;
}

void log_open(const std::string& folder) { log_path = folder + "/service.log"; }

void log(const char* format, ...) {
  char line[1200];
  const std::time_t t = std::time(nullptr);
  std::tm parts{};
  gmtime_r(&t, &parts);
  const int stamp = static_cast<int>(std::strftime(line, sizeof line, "%Y-%m-%d %H:%M:%S ", &parts));
  va_list args;
  va_start(args, format);
  std::vsnprintf(line + stamp, sizeof line - static_cast<std::size_t>(stamp), format, args);
  va_end(args);
  std::lock_guard lock(log_lock);
  if (log_path.empty()) return;
  struct stat info;
  bool fresh = stat(log_path.c_str(), &info) != 0;
  if (!fresh && info.st_size > LOG_LIMIT) { rename(log_path.c_str(), (log_path + ".1").c_str()); fresh = true; }
  const int fd = open(log_path.c_str(), O_WRONLY | O_CREAT | O_APPEND, 0600);
  if (fd < 0) return;
  if (fresh) jl_adopt_fd(fd, log_path.c_str());
  std::size_t length = std::strlen(line);
  if (length > sizeof line - 2) length = sizeof line - 2;
  line[length++] = '\n';
  if (write(fd, line, length) < 0) {}
  close(fd);
}

bool net_start(std::string&) {
  // The payload's sockets are the kernel's own; libSceNet is for the resolver below. Already started is fine.
  (void)sceNetInit();
  return true;
}
void net_stop() {}

bool app_running(const std::string& title) { return sceLncUtilGetAppId(title.c_str()) >= 0; }

bool game_running(const std::string& title) {
  const int big = sceSystemServiceGetAppIdOfRunningBigApp();
  if (big < 0) return false;
  const int ours = sceLncUtilGetAppId(title.c_str());
  return ours < 0 || big != ours;
}

void notify(const std::string& text) {
  NotifyRequest request;
  std::memset(&request, 0, sizeof request);
  std::snprintf(request.message, sizeof request.message, "%s", text.c_str());
  sceKernelSendNotificationRequest(0, &request, sizeof request, 0);
}

bool power(const std::string& action) {
  const int handle = sceKernelLoadStartModule("/system/common/lib/libSceSystemStateMgr.sprx", 0, nullptr, 0, nullptr, nullptr);
  if (handle < 0) return false;
  const char* name = action == "off" ? "sceSystemStateMgrTurnOff" : "sceSystemStateMgrEnterStandby";
  auto call = reinterpret_cast<int (*)(int)>(kernel_dynlib_dlsym(getpid(), static_cast<std::uint32_t>(handle), name));
  if (!call) return false;
  return call(0) >= 0;
}

double now() { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
long long wall() { return static_cast<long long>(std::time(nullptr)); }
}
