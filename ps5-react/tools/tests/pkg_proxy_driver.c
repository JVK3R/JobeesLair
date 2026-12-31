// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// tools/test_pkg_proxy.py's driver for native/ps5/payloads/proxy/pkg_proxy.c on the desktop.
// Arguments: url size connections chunk_bytes ring_chunks [header...]. Prints "uri <address>" (or "error <reason>"),
// then answers lines on standard input: "stats" (one line of numbers), "read <offset> <length>" (the bytes as hex),
// "quit". When the proxy asks for a new link it prints "relink <old link>" and waits for "link <new>" or "nolink".
#include "../../native/ps5/payloads/proxy/pkg_proxy.h"
#include <curl/curl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t answered = PTHREAD_COND_INITIALIZER;
static char* answer_link;
static int has_answer;

static void say(const char* text) {
  pthread_mutex_lock(&lock);
  fputs(text, stdout);
  fputc('\n', stdout);
  fflush(stdout);
  pthread_mutex_unlock(&lock);
}

static char* relink(void* context, const char* old) {
  (void)context;
  char line[4200];
  snprintf(line, sizeof line, "relink %s", old);
  pthread_mutex_lock(&lock);
  has_answer = 0;
  fputs(line, stdout); fputc('\n', stdout); fflush(stdout);
  while (!has_answer) pthread_cond_wait(&answered, &lock);
  char* fresh = answer_link;
  answer_link = NULL;
  pthread_mutex_unlock(&lock);
  return fresh;
}

static jl_proxy* the_proxy;
static int start_failed;

// Standard input from the start: a relink during jl_proxy_start is answered here too.
static void* command_loop(void* unused) {
  (void)unused;
  char line[600];
  char input[4200];
  while (fgets(input, sizeof input, stdin)) {
    input[strcspn(input, "\r\n")] = 0;
    if (!strncmp(input, "link ", 5) || !strcmp(input, "nolink")) {
      pthread_mutex_lock(&lock);
      answer_link = input[0] == 'l' ? strdup(input + 5) : NULL;
      has_answer = 1;
      pthread_cond_broadcast(&answered);
      pthread_mutex_unlock(&lock);
      continue;
    }
    pthread_mutex_lock(&lock);
    while (!the_proxy && !start_failed) pthread_cond_wait(&answered, &lock);
    jl_proxy* proxy = the_proxy;
    pthread_mutex_unlock(&lock);
    if (!proxy) break;
    if (!strcmp(input, "stats")) {
      jl_proxy_stats s;
      jl_proxy_stats_get(proxy, &s);
      snprintf(line, sizeof line, "stats size=%llu served=%llu fetched=%llu ring=%llu peak=%llu limit=%llu requests=%u heads=%u relinks=%u retries=%u clients=%u failed=%d",
               (unsigned long long)s.size, (unsigned long long)s.served, (unsigned long long)s.fetched,
               (unsigned long long)s.ring_bytes, (unsigned long long)s.ring_peak, (unsigned long long)s.ring_limit,
               s.requests, s.heads, s.relinks, s.retries, s.clients, s.failed);
      say(line);
    } else if (!strncmp(input, "read ", 5)) {
      unsigned long long offset = 0, length = 0;
      sscanf(input + 5, "%llu %llu", &offset, &length);
      if (length > 1024) length = 1024;
      unsigned char bytes[1024];
      const long got = jl_proxy_read(proxy, offset, bytes, (size_t)length);
      char out[2100] = "read ";
      size_t at = 5;
      if (got < 0) snprintf(out + at, sizeof out - at, "-1");
      else for (long i = 0; i < got; ++i) at += (size_t)snprintf(out + at, sizeof out - at, "%02x", bytes[i]);
      say(out);
    } else if (!strcmp(input, "quit")) break;
  }
  return NULL;
}

static void log_line(void* context, const char* line) { (void)context; fprintf(stderr, "%s\n", line); }

int main(int argc, char** argv) {
  if (argc < 6) return 2;
  curl_global_init(CURL_GLOBAL_DEFAULT);
  jl_proxy_options options;
  memset(&options, 0, sizeof options);
  options.url = argv[1];
  options.size = strtoull(argv[2], NULL, 10);
  options.connections = (unsigned)atoi(argv[3]);
  options.chunk_bytes = strtoull(argv[4], NULL, 10);
  options.ring_chunks = (unsigned)atoi(argv[5]);
  for (int i = 6; i < argc && options.header_count < JL_PROXY_MAX_HEADERS; ++i) options.headers[options.header_count++] = argv[i];
  options.name = "TEST00000.pkg";
  options.user_agent = "JobeesLair-proxy-test";
  options.stall_seconds = 20;
  options.relink = relink;
  options.log = log_line;
  jl_proxy* proxy = NULL;
  pthread_t commands;
  if (pthread_create(&commands, NULL, command_loop, NULL)) return 1;
  char uri[512], error[256];
  if (jl_proxy_start(&options, &proxy, uri, sizeof uri, error, sizeof error)) {
    char line[300];
    snprintf(line, sizeof line, "error %s", error);
    say(line);
    pthread_mutex_lock(&lock);
    start_failed = 1;
    pthread_cond_broadcast(&answered);
    pthread_mutex_unlock(&lock);
    // Not exit(): it would wait on standard input, which the command thread holds in fgets.
    _exit(1);
  }
  char line[600];
  snprintf(line, sizeof line, "uri %s", uri);
  pthread_mutex_lock(&lock);
  the_proxy = proxy;
  pthread_cond_broadcast(&answered);
  pthread_mutex_unlock(&lock);
  say(line);
  pthread_join(commands, NULL);
  jl_proxy_stop(proxy);
  say("stopped");
  curl_global_cleanup();
  return 0;
}
