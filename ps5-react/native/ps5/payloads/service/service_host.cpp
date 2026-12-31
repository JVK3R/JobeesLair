// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The download service's console calls on the desktop, for tools/test_download_service.py: under $JLS_TEST_ROOT,
// "app-running" and "game-running" files say what runs, notifications go to notify.txt and a power call to power.txt.
#include "service_platform.hpp"
#include <chrono>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include <mutex>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

namespace svc {
namespace {
std::mutex log_lock;
std::string log_path;
std::string root() { const char* r = std::getenv("JLS_TEST_ROOT"); return r ? r : "."; }
bool exists(const std::string& name) { struct stat info; return stat((root() + "/" + name).c_str(), &info) == 0; }
void append(const std::string& name, const std::string& text) {
  FILE* f = std::fopen((root() + "/" + name).c_str(), "a");
  if (f) { std::fputs(text.c_str(), f); std::fputc('\n', f); std::fclose(f); }
}
}
void log_open(const std::string& folder) { log_path = folder + "/service.log"; }
void log(const char* format, ...) {
  char line[1200];
  va_list args;
  va_start(args, format);
  std::vsnprintf(line, sizeof line, format, args);
  va_end(args);
  std::lock_guard lock(log_lock);
  if (FILE* f = log_path.empty() ? nullptr : std::fopen(log_path.c_str(), "a")) { std::fprintf(f, "%s\n", line); std::fclose(f); }
}
bool net_start(std::string&) { return true; }
void net_stop() {}
bool app_running(const std::string&) { return exists("app-running"); }
bool game_running(const std::string&) { return exists("game-running"); }
void notify(const std::string& text) { append("notify.txt", text); }
bool power(const std::string& action) { append("power.txt", action); return true; }
double now() {
  // $JLS_TEST_SPEED speeds the clock up (the when-done waits are seconds long).
  static const double speed = std::getenv("JLS_TEST_SPEED") ? std::atof(std::getenv("JLS_TEST_SPEED")) : 1.0;
  return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count() * speed;
}
long long wall() { return static_cast<long long>(std::time(nullptr)); }
}
