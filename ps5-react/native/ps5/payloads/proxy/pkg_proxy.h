// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Jobee'sLair 1.0.2 (Experimental, off by default): "install while downloading". The console's installer reads a
// package from a web address; this hands it one on 127.0.0.1 that reads ahead from the package's real link.
//
// - Read-only, GET and HEAD only, one path with a random token in it; anything else is 404 or 405. Loopback only.
// - Byte ranges as the installer asks them (one range per request; "bytes=a-b", "a-", "-n"), 206/416 as the standard
//   says; a request without a range gets the whole file (200).
// - HEAD is answered here, never sent on: a signed S3/R2 link is signed for GET only, so its server refuses a HEAD.
// - Reading ahead: several range connections to the origin fill a ring of fixed-size chunks in RAM. The ring never
//   holds more than ring_chunks x chunk_bytes, however the installer reads; a chunk nobody reads is let go first.
// - A link that stops working (401, 403, 404, 410, or 400 as an expired signature answers) is asked for again through
//   `relink` (the app or the download service resolves it), checked to be the same size, and the read carries on.
//
// Own code (the idea from other PS5 stores' notes; none of their code). Built into pkg-installer.elf and
// download-service.elf with libcurl; tools/test_pkg_proxy.py runs it on the desktop.
#pragma once
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct jl_proxy jl_proxy;
// A fresh link for the same file (malloc'd; the proxy frees it), or NULL when there is none. May block for minutes.
typedef char* (*jl_relink_fn)(void* context, const char* old_url);
typedef void (*jl_log_fn)(void* context, const char* line);

#define JL_PROXY_MAX_HEADERS 16
typedef struct {
  const char* url;
  const char* headers[JL_PROXY_MAX_HEADERS]; // "Name: value", sent to the origin with every request
  unsigned header_count;
  uint64_t size;             // the package's size if known (checked against the origin), else 0
  unsigned connections;      // origin connections, 1..16 (0: 4)
  size_t chunk_bytes;        // 256 KiB..64 MiB (0: 8 MiB)
  unsigned ring_chunks;      // 2..64 (0: 12); RAM held is at most ring_chunks x chunk_bytes
  const char* ca_path;       // NULL: libcurl's own
  const char* user_agent;    // NULL: libcurl's own
  const char* name;          // the file name in the served path (letters, digits, '.', '-', '_'; else "package.pkg")
  unsigned max_clients;      // 1..32 (0: 16)
  unsigned stall_seconds;    // a read waits at most this for its bytes (0: 120)
  jl_relink_fn relink;
  jl_log_fn log;
  void* context;
} jl_proxy_options;

typedef struct {
  uint64_t size;             // the package's size
  uint64_t served;           // bytes sent to the installer
  uint64_t fetched;          // bytes received from the origin
  uint64_t ring_bytes;       // RAM the ring holds now
  uint64_t ring_peak;        // the most it held
  uint64_t ring_limit;       // ring_chunks x chunk_bytes
  unsigned requests, heads, relinks, retries, clients;
  int failed;                // a read ended without its bytes (the link is gone, the origin changed)
} jl_proxy_stats;

// Starts the proxy: learns the size from the origin (a one-byte range), then listens. `uri` gets
// "http://127.0.0.1:<port>/<token>/<name>". 0 on success, else -1 with `error`.
int jl_proxy_start(const jl_proxy_options* options, jl_proxy** out, char* uri, size_t uri_capacity, char* error,
                   size_t error_capacity);
// Reads through the ring (for the package's own header). The bytes read, or -1.
long jl_proxy_read(jl_proxy* proxy, uint64_t offset, void* buffer, size_t length);
void jl_proxy_stats_get(jl_proxy* proxy, jl_proxy_stats* stats);
// Stops serving, ends every connection and frees the ring.
void jl_proxy_stop(jl_proxy* proxy);

// Parsing, exposed for the tests: one byte range of a file of `size` bytes. 1 with [first, last], 0 unsatisfiable,
// -1 not a single byte range (the whole file is sent then).
int jl_proxy_parse_range(const char* value, uint64_t size, uint64_t* first, uint64_t* last);
// "bytes a-b/total" of a Content-Range header: 1 with the three numbers, else 0.
int jl_proxy_content_range(const char* value, uint64_t* first, uint64_t* last, uint64_t* total);

#ifdef __cplusplus
}
#endif
