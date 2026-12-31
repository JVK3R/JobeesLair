// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// What the download service needs from the console, apart from files and sockets: the network stack, whether the app
// or a game runs, a notification, powering off. service_ps5.cpp on the console; service_host.cpp for the desktop tests
// (tools/test_download_service.py), where each is a file under $JLS_TEST_ROOT.
#pragma once
#include <string>

namespace svc {
// The log: <service folder>/service.log (kept under 1 MiB, the last one as service.log.1).
void log_open(const std::string& folder);
void log(const char* format, ...) __attribute__((format(printf, 1, 2)));
// The console's network stack for libcurl (sceNet), and its certificate file.
bool net_start(std::string& error);
void net_stop();
// Whether the app (title ID) runs now.
bool app_running(const std::string& title);
// Whether a game (any app in front other than this title) runs now: then the console is not powered off.
bool game_running(const std::string& title);
// A notification on the console.
void notify(const std::string& text);
// "off" (power off) or "rest" (rest mode). False when the console's call is not there or refused.
bool power(const std::string& action);
// Seconds since an unspecified start (steady).
double now();
// The Unix time.
long long wall();
}
