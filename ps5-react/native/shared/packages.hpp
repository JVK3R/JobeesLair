// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#pragma once
#include <cstdint>
#include <string>
#include <vector>
// PKG installation through the console's app-install service, one package at a time.
namespace packages {
// `status`: the console's install stage ("transferring", "promoting", "playable").
struct Snapshot {
  std::uint32_t id = 0; std::string state = "queued", error, content_id, status; std::uint64_t written = 0, total = 0;
  // MODIFIED (Jobee'sLair 1.0.2): an install from a link (install_stream): its link stopped working and a new one is
  // asked for (relink), and what the read-ahead proxy served the console and fetched from the link so far.
  bool needs_link = false; std::uint64_t served = 0, fetched = 0; unsigned relinks = 0;
};
std::uint32_t install(std::string path, std::string name, std::string& error);
// Jobee'sLair 1.0.2 (Experimental): installs from a web link while it downloads: pkg-stream.elf serves the console's
// installer from 127.0.0.1 and reads ahead from the link (native/ps5/payloads/proxy/pkg_proxy.h).
struct Stream {
  std::string url;
  std::vector<std::string> headers;   // "Name: value"
  std::uint64_t size = 0;             // 0 when unknown
  unsigned connections = 4, ring_mib = 96;
};
std::uint32_t install_stream(Stream stream, std::string name, std::string& error);
// The new link for an install that asked for one; false when it asks for none now.
bool relink(std::uint32_t id, const std::string& url);
// Stops reporting; an install the console already accepted carries on.
void cancel(std::uint32_t id);
std::vector<Snapshot> poll();
void stop();
}
