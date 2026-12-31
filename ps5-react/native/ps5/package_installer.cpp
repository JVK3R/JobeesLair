// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#include "packages.hpp"
#include "payload_loader.hpp"
#include "network.hpp"
#include "app_config.hpp"
#include "worker_thread.hpp"
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <mutex>
#include <thread>

// An app may not call the console's app-install service, and a loader payload may. Each install sends
// pkg-installer.elf (native/ps5/payloads/pkg_installer.c) to the payload loader, which relays its lines.
namespace packages {
namespace {
struct Job {
  std::string path, name;
  bool stream = false;
  Stream link;
  Snapshot snapshot;
  std::atomic<bool> cancelled{false};
  std::atomic<int> socket{-1};
  std::mutex mutex;
  WorkerThread worker;
};
std::mutex guard;
std::shared_ptr<Job> active;
std::uint32_t next_id = 1;

bool terminal(const std::string& state) { return state == "completed" || state == "failed" || state == "cancelled"; }

void finish(Job& job, const char* state, const std::string& error = {}) {
  std::lock_guard lock(job.mutex);
  job.snapshot.state = job.cancelled ? "cancelled" : state;
  job.snapshot.error = error;
}

// The payload reports once a second; half a minute of silence means it is gone.
// MODIFIED (Jobee'sLair 1.0.1): except between "ready" and "started": the console's install call can take minutes to
// answer for a big package (GTA VI, about 200 GB), and that silence cut the install off ("stopped answering"). That
// wait is kept in short naps, so a cancel or the app closing is still seen within seconds.
constexpr int SILENCE_US = 30'000'000, NAP_US = 2'000'000;
constexpr auto ACCEPTING = std::chrono::minutes(15);
int submit(Job& job, std::string& error) {
  if (job.stream) {
    // Jobee'sLair 1.0.2: pkg-stream.elf (pkg_installer.c with the read-ahead proxy), request PKI2.
    const char* ca = network::ca_path();
    std::string request = "PKI2\n" + job.link.url + "\n" + job.name + "\n" + std::to_string(job.link.size) + "\n" +
                          std::to_string(job.link.connections) + "\n" + std::to_string(job.link.ring_mib) + "\n" +
                          (ca ? ca : "-") + "\n" + PS5_REACT_USER_AGENT + "\n" + std::to_string(job.link.headers.size()) + "\n";
    for (const auto& header : job.link.headers) request += header + "\n";
    return payload_loader::send("pkg-stream.elf", request, SILENCE_US, "Packages.install", error);
  }
  return payload_loader::send("pkg-installer.elf", "PKI1\n" + job.path + "\n" + job.name + "\n", SILENCE_US, "Packages.install", error);
}

// Lines: "ready", "started <content ID>", "p <written> <total> <status>", "ok", "fail <hex code> <reason>".
// Anything else is the install library's own output and is skipped.
bool handle(Job& job, const std::string& line) {
  std::lock_guard lock(job.mutex);
  Snapshot& s = job.snapshot;
  if (line.starts_with("started ")) { s.content_id = line.substr(8); s.state = "installing"; }
  else if (line == "relink") s.needs_link = true;
  else if (line.starts_with("stream ")) {
    unsigned long long served = 0, fetched = 0, ring = 0;
    unsigned relinks = 0;
    if (std::sscanf(line.c_str() + 7, "%llu %llu %llu %u", &served, &fetched, &ring, &relinks) == 4) { s.served = served; s.fetched = fetched; s.relinks = relinks; }
  }
  else if (line.starts_with("p 0 0 log ")) {}
  else if (line.starts_with("p ")) {
    char status[32] = {};
    unsigned long long written = 0, total = 0;
    if (std::sscanf(line.c_str() + 2, "%llu %llu %31s", &written, &total, status) >= 2) { s.written = written; s.total = total; s.status = status; }
  } else if (line == "ok") {
    // MODIFIED (Jobee'sLair 1.0.1): the status says whether the console had every byte ("completed") or only enough to
    // start the game ("playable", still copying in its Downloads). The app deletes its copy of the package only after
    // a completed one.
    s.status = s.status == "completed" || (s.total && s.written >= s.total) ? "completed" : "playable";
    s.state = "completed"; s.written = s.total; return true;
  }
  else if (line.starts_with("fail ")) {
    s.state = job.cancelled ? "cancelled" : "failed";
    // MODIFIED (Jobee'sLair 0.5.3): the reason and the code alone. The JavaScript task names the call and the
    // package before them, so the message carried both twice.
    s.error = (line.size() > 14 ? line.substr(14) : std::string("refused")) + " (0x" + line.substr(5, 8) + ")";
    return true;
  }
  return false;
}

void run(std::shared_ptr<Job> job) {
  std::string error;
  const int socket = submit(*job, error);
  // The loader's reason without the call it names first ("Packages.install: "), which the task adds again.
  if (socket < 0) { finish(*job, "failed", error.starts_with("Packages.install: ") ? error.substr(18) : error); return; }
  job->socket = socket;
  std::string line;
  char buffer[1024];
  bool ended = false;
  bool accepting = false;
  auto accept_until = std::chrono::steady_clock::now();
  while (!ended && !job->cancelled) {
    const int count = payload_loader::receive(socket, buffer, sizeof buffer);
    if (count < 0 && accepting && !job->cancelled && std::chrono::steady_clock::now() < accept_until) continue;
    if (count <= 0) break;
    for (int i = 0; i < count && !ended; ++i) {
      if (buffer[i] != '\n') { if (line.size() < 2048) line.push_back(buffer[i]); continue; }
      ended = handle(*job, line);
      if (line == "ready") { accepting = true; accept_until = std::chrono::steady_clock::now() + ACCEPTING; payload_loader::receive_timeout(socket, NAP_US); }
      else if (line.starts_with("started ")) { accepting = false; payload_loader::receive_timeout(socket, SILENCE_US); }
      line.clear();
    }
  }
  if (job->socket.exchange(-1) >= 0) payload_loader::close(socket);
  if (!ended) finish(*job, "failed", "the installer stopped answering; check the console's Downloads");
}
}

namespace {
std::uint32_t start(std::shared_ptr<Job> job, std::string& error);
}

std::uint32_t install(std::string path, std::string name, std::string& error) {
  auto job = std::make_shared<Job>();
  job->path = std::move(path);
  job->name = std::move(name);
  return start(job, error);
}

std::uint32_t install_stream(Stream stream, std::string name, std::string& error) {
  auto job = std::make_shared<Job>();
  job->stream = true;
  job->path = stream.url;
  job->link = std::move(stream);
  job->name = std::move(name);
  return start(job, error);
}

bool relink(std::uint32_t id, const std::string& url) {
  std::lock_guard lock(guard);
  if (!active || active->snapshot.id != id || !active->stream) return false;
  const int socket = active->socket.load();
  std::lock_guard job_lock(active->mutex);
  if (!active->snapshot.needs_link || socket < 0) return false;
  const std::string line = (url.starts_with("http") && url.find_first_of("\r\n") == std::string::npos ? "url " + url : std::string("none")) + "\n";
  active->snapshot.needs_link = false;
  return payload_loader::write(socket, line.data(), line.size());
}

namespace {
std::uint32_t start(std::shared_ptr<Job> job, std::string& error) {
  std::lock_guard lock(guard);
  if (active) { error = "A package is already installing; poll its completion first."; return 0; }
  job->snapshot.id = next_id++;
  active = job;
  if (!job->worker.start([job] { run(job); }, 1024 * 1024)) {
    active.reset();
    error = "Cannot start the installer thread.";
    return 0;
  }
  return job->snapshot.id;
}
}

void cancel(std::uint32_t id) {
  std::lock_guard lock(guard);
  if (!active || active->snapshot.id != id) return;
  active->cancelled = true;
  // Unblocks the receive; the console keeps installing what it accepted.
  if (const int socket = active->socket.exchange(-1); socket >= 0) payload_loader::close(socket);
}

std::vector<Snapshot> poll() {
  std::lock_guard lock(guard);
  if (!active) return {};
  Snapshot snapshot;
  { std::lock_guard job_lock(active->mutex); snapshot = active->snapshot; }
  if (terminal(snapshot.state)) { active->worker.join(); active.reset(); }
  return {snapshot};
}

void stop() {
  std::shared_ptr<Job> job;
  { std::lock_guard lock(guard); job = active; }
  if (!job) return;
  cancel(job->snapshot.id);
  job->worker.join();
  std::lock_guard lock(guard);
  active.reset();
}
}
