// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Jobee'sLair 1.0.2 (measure only): how fast a download's bytes reach the drive, slice by slice of the file, so the
// app's own downloads and the download service's (a payload) can be compared on one console. A report from another
// PS5 store says an app's disk writes slow to about 2 MB/s after a few hundred MB while a payload's do not; these
// lines show whether ours do. Nothing here changes how a download runs.
//
// Each slice of SLICE bytes written gives one line: the writer ("app" or "service"), the slice, its MB/s over the
// wall time it took, how much of that time pwrite itself took, and the bytes received from the network meanwhile
// (to tell a slow network from a slow disk). A summary line ends each job.
#pragma once
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <mutex>
#include <string>

namespace network {
class DiskMeasure {
public:
  static constexpr std::uint64_t SLICE = 256ull * 1024 * 1024;
  // `now_us` is a steady clock in microseconds; `tag` names the writer.
  void begin(const char* tag, std::uint64_t now_us) {
    std::lock_guard lock(mutex_);
    tag_ = tag ? tag : "app";
    started_us_ = slice_started_us_ = now_us;
    written_ = slice_written_ = write_us_ = slice_write_us_ = 0;
    slices_ = 0; best_ = worst_ = 0; first_ = 0; later_sum_ = 0; later_count_ = 0;
    active_ = true;
  }
  // One pwrite of `bytes` that took `took_us`, finished at `now_us`, with `received` bytes taken from the network so
  // far. Returns a line to log when a slice completes, else an empty string.
  std::string wrote(std::uint64_t bytes, std::uint64_t took_us, std::uint64_t now_us, std::uint64_t received) {
    std::lock_guard lock(mutex_);
    if (!active_) return {};
    written_ += bytes; slice_written_ += bytes; write_us_ += took_us; slice_write_us_ += took_us;
    if (slice_written_ < SLICE) return {};
    const std::uint64_t wall = now_us > slice_started_us_ ? now_us - slice_started_us_ : 1;
    const double mbps = static_cast<double>(slice_written_) / static_cast<double>(wall);
    const unsigned busy = static_cast<unsigned>(std::min<std::uint64_t>(100, slice_write_us_ * 100 / wall));
    char line[256];
    std::snprintf(line, sizeof line,
                  "disk-measure: writer=%s slice=%u (%llu-%llu MiB) %.1f MB/s over %.1f s, pwrite busy %u%%, net received %llu MiB",
                  tag_.c_str(), slices_, static_cast<unsigned long long>((written_ - slice_written_) >> 20),
                  static_cast<unsigned long long>(written_ >> 20), mbps, static_cast<double>(wall) / 1e6, busy,
                  static_cast<unsigned long long>((received - slice_received_) >> 20));
    if (!slices_) first_ = mbps; else { later_sum_ += mbps; ++later_count_; }
    if (!slices_ || mbps > best_) best_ = mbps;
    if (!slices_ || mbps < worst_) worst_ = mbps;
    ++slices_;
    slice_written_ = 0; slice_write_us_ = 0; slice_started_us_ = now_us; slice_received_ = received;
    return line;
  }
  // The job's summary, once; empty when it wrote nothing.
  std::string end(std::uint64_t now_us) {
    std::lock_guard lock(mutex_);
    if (!active_) return {};
    active_ = false;
    if (!written_) return {};
    const std::uint64_t wall = now_us > started_us_ ? now_us - started_us_ : 1;
    char line[320];
    std::snprintf(line, sizeof line,
                  "disk-measure: writer=%s done %llu MiB in %.1f s = %.1f MB/s, pwrite busy %u%%, slices %u, first slice %.1f MB/s, "
                  "later slices avg %.1f MB/s, best %.1f, worst %.1f",
                  tag_.c_str(), static_cast<unsigned long long>(written_ >> 20), static_cast<double>(wall) / 1e6,
                  static_cast<double>(written_) / static_cast<double>(wall),
                  static_cast<unsigned>(std::min<std::uint64_t>(100, write_us_ * 100 / wall)), slices_, first_,
                  later_count_ ? later_sum_ / later_count_ : 0.0, best_, worst_);
    return line;
  }
private:
  std::mutex mutex_;
  std::string tag_ = "app";
  bool active_ = false;
  std::uint64_t started_us_ = 0, slice_started_us_ = 0, written_ = 0, slice_written_ = 0, write_us_ = 0,
                slice_write_us_ = 0, slice_received_ = 0;
  unsigned slices_ = 0, later_count_ = 0;
  double first_ = 0, best_ = 0, worst_ = 0, later_sum_ = 0;
};
} // namespace network
