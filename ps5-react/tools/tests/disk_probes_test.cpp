// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
// native/shared/disk_probes.cpp: queueing returns at once even while a probe hangs (a drive waking up),
// answers come through poll in order, failures carry the system error, the queue is bounded, and stop()
// returns without waiting for a stuck probe. A folder's size (start_folder_size) is the JS walk it replaces,
// entry for entry, on real files.
//   clang++ -std=c++20 -pthread -I native/shared -I <quickjs> tools/tests/disk_probes_test.cpp native/shared/disk_probes.cpp
#include "disk_probes.hpp"
#include "host_api.hpp"
#include <dirent.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <unistd.h>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <vector>
#include <atomic>
#include <cassert>
#include <cerrno>
#include <chrono>
#include <cstdio>
#include <map>
#include <string>
#include <thread>

using namespace std::chrono_literals;
using Clock = std::chrono::steady_clock;
namespace {
std::atomic<bool> release{false};
}

// The platform call the worker makes: "/slow" waits like a drive spinning up, "/stuck" until released.
bool host::disk_usage(const char* real_path, double& total, double& free) {
  const std::string path = real_path;
  if (path == "/slow") std::this_thread::sleep_for(300ms);
  if (path == "/stuck") while (!release) std::this_thread::sleep_for(5ms);
  struct statvfs info{};
  if (statvfs(path == "/slow" || path == "/stuck" ? "/" : real_path, &info) != 0) return false;
  total = static_cast<double>(info.f_blocks) * info.f_frsize;
  free = static_cast<double>(info.f_bavail) * info.f_frsize;
  return true;
}

int host::list_mounts(MountEntry* mounts, int max) {
  std::this_thread::sleep_for(200ms); // listing asks many paths, any of which may be a drive waking up
  if (max < 2) return -1;
  std::snprintf(mounts[0].device, sizeof mounts[0].device, "/dev/data");
  std::snprintf(mounts[0].path, sizeof mounts[0].path, "/data");
  std::snprintf(mounts[0].type, sizeof mounts[0].type, "ufs");
  std::snprintf(mounts[1].device, sizeof mounts[1].device, "/dev/usb0");
  std::snprintf(mounts[1].path, sizeof mounts[1].path, "/mnt/usb0");
  std::snprintf(mounts[1].type, sizeof mounts[1].type, "exfatfs");
  return 2;
}

bool host::read_dir(const char* real_path, void (*visit)(const char*, void*), void* user) {
  DIR* dir = opendir(real_path);
  if (!dir) return false;
  while (const dirent* item = readdir(dir))
    if (std::strcmp(item->d_name, ".") && std::strcmp(item->d_name, "..")) visit(item->d_name, user);
  closedir(dir);
  return true;
}

namespace {
void file(const std::string& path, std::size_t bytes) { std::ofstream(path, std::ios::binary) << std::string(bytes, 'x'); }
void folder(const std::string& path) { mkdir(path.c_str(), 0755); }
// runtime/js native readDir, then app/files/scan.js folderSize: every entry of a folder stat'd and listed,
// then counted against the budget in order. The native walk must answer the same.
double js_walk(const std::string& path, int depth, long long& left) {
  std::vector<std::string> names;
  if (!host::read_dir(path.c_str(), [](const char* name, void* user) { static_cast<std::vector<std::string>*>(user)->emplace_back(name); }, &names)) return 0;
  struct Entry { std::string name; bool directory; double size; };
  std::vector<Entry> listed;
  for (const auto& name : names) {
    struct stat st;
    const std::string child = path + "/" + name;
    if (stat(child.c_str(), &st) != 0 && lstat(child.c_str(), &st) != 0) continue;
    listed.push_back({name, S_ISDIR(st.st_mode), static_cast<double>(st.st_size)});
  }
  double total = 0;
  for (const auto& entry : listed) {
    if (--left < 0) return total;
    if (entry.directory) { if (depth > 0) total += js_walk(path + "/" + entry.name, depth - 1, left); }
    else total += entry.size;
  }
  return total;
}
}

std::map<std::uint32_t, disk_probes::Snapshot> wait_for(std::size_t count, std::chrono::milliseconds limit) {
  std::map<std::uint32_t, disk_probes::Snapshot> done;
  const auto until = Clock::now() + limit;
  while (done.size() < count && Clock::now() < until) {
    for (const auto& snapshot : disk_probes::poll())
      if (snapshot.state == "completed" || snapshot.state == "failed") done[snapshot.id] = snapshot;
    std::this_thread::sleep_for(5ms);
  }
  return done;
}

int main() {
  std::string error;
  // Queueing a slow probe returns at once; the answer comes later, through poll.
  const auto asked = Clock::now();
  const auto slow = disk_probes::start("/slow", error);
  const auto root = disk_probes::start("/", error);
  const auto missing = disk_probes::start("/no/such/drive", error);
  assert(slow && root && missing);
  assert(Clock::now() - asked < 50ms);
  auto done = wait_for(3, 5s);
  assert(done.size() == 3);
  assert(done[slow].state == "completed" && done[slow].total > 0 && done[slow].free <= done[slow].total);
  assert(done[root].state == "completed" && done[root].total == done[slow].total);
  assert(done[missing].state == "failed" && !done[missing].error.empty());
  assert(disk_probes::poll().empty()); // terminal ones are reported once

  // Listing the mounts queues at once and answers through poll, with the drives.
  const auto listing_at = Clock::now();
  const auto listing = disk_probes::start_mounts(error);
  assert(listing && Clock::now() - listing_at < 50ms);
  done = wait_for(1, 5s);
  assert(done.size() == 1 && done[listing].state == "completed" && done[listing].mounts.size() == 2);
  assert(done[listing].mounts[1].path == "/mnt/usb0" && done[listing].mounts[1].type == "exfatfs");

  // A folder's size: an extracted game, a folder deeper than the walk goes, a dangling link.
  char base[] = "/tmp/disk-probes-XXXXXX";
  assert(mkdtemp(base));
  const std::string game = std::string(base) + "/PPSA10000-app";
  folder(game);
  file(game + "/eboot.bin", 5000);
  folder(game + "/sce_sys");
  file(game + "/sce_sys/param.json", 300);
  for (int d = 0; d < 4; ++d) {
    folder(game + "/data" + std::to_string(d));
    for (int f = 0; f < 60; ++f) file(game + "/data" + std::to_string(d) + "/f" + std::to_string(f), 100 + f);
  }
  std::string deep = game + "/sce_sys";
  for (int level = 0; level < 6; ++level) { deep += "/l" + std::to_string(level); folder(deep); file(deep + "/x", 7); }
  assert(symlink((std::string(base) + "/nowhere").c_str(), (game + "/dangling").c_str()) == 0);
  // Every budget, from none to more than there is: the native walk answers what the JS walk did.
  for (long long budget : {0LL, 1LL, 2LL, 5LL, 37LL, 120LL, 250LL, 4000LL}) {
    long long native_left = budget, js_left = budget;
    const double native = disk_probes::folder_size(game, 4, native_left);
    const double js = js_walk(game, 4, js_left);
    if (native != js) { std::fprintf(stderr, "budget %lld: native %.0f, js %.0f\n", budget, native, js); return 1; }
  }
  long long all = 4000;
  const double whole = disk_probes::folder_size(game, 4, all);
  // Depth 4 from the game enters sce_sys, l0, l1 and l2: three x files; l2's l3 is listed, not entered. The
  // dangling link is listed by itself, as readDir lists it: its size is its target's path length.
  const std::string target = std::string(base) + "/nowhere";
  double expected = 5000 + 300 + 7 * 3 + static_cast<double>(target.size());
  for (int f = 0; f < 60; ++f) expected += 4 * (100 + f);
  if (whole != expected) { std::fprintf(stderr, "size %.0f, expected %.0f\n", whole, expected); return 1; }
  long long none = 4000;
  assert(disk_probes::folder_size(std::string(base) + "/missing", 4, none) == 0);
  const std::atomic<bool> halted{true};
  long long cut = 4000;
  assert(disk_probes::folder_size(game, 4, cut, &halted) == 0); // halted before the first entry
  // Through the worker: queued at once, answered through poll, a missing folder 0 as the JS walk said.
  const auto sizing_at = Clock::now();
  const auto sized = disk_probes::start_folder_size(game, 4, 4000, error);
  const auto gone = disk_probes::start_folder_size(std::string(base) + "/missing", 4, 4000, error);
  const auto capped = disk_probes::start_folder_size(game, 4, 5, error);
  assert(sized && gone && capped && Clock::now() - sizing_at < 50ms);
  done = wait_for(3, 5s);
  assert(done.size() == 3);
  assert(done[sized].state == "completed" && done[sized].total == expected);
  assert(done[gone].state == "completed" && done[gone].total == 0);
  long long five = 5;
  assert(done[capped].state == "completed" && done[capped].total == js_walk(game, 4, five));
  std::filesystem::remove_all(base);

  // A stuck probe holds only the worker: more queue at once, up to the bound, and wait their turn.
  const auto stuck = disk_probes::start("/stuck", error);
  assert(stuck);
  std::size_t queued = 1;
  while (disk_probes::start("/", error)) ++queued;
  assert(queued == disk_probes::kMaxQueued && error.find("too many") != std::string::npos);
  std::this_thread::sleep_for(50ms);
  assert(wait_for(1, 100ms).empty());

  // stop() returns at once though a probe is stuck; what was queued fails; later probes are refused.
  const auto stopped = Clock::now();
  disk_probes::stop();
  assert(Clock::now() - stopped < 50ms);
  done = wait_for(queued - 1, 1s);
  assert(done.size() == queued - 1);
  for (const auto& [id, snapshot] : done) assert(snapshot.state == "failed" && id != stuck);
  assert(!disk_probes::start("/", error) && error.find("closing") != std::string::npos);
  assert(!disk_probes::start_folder_size("/", 4, 4000, error) && error.find("closing") != std::string::npos);
  release = true;
  std::this_thread::sleep_for(50ms);
  std::printf("disk_probes: all checks passed (slow probe queued in under 50 ms; folder sizes match the JS walk at every budget; stop with a stuck probe in under 50 ms)\n");
  return 0;
}
