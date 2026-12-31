// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The download service's file ownership rule (see perm.h). Own code.
#include "perm.h"
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

jl_file_plan jl_plan(unsigned euid, int parent_known, unsigned parent_uid, unsigned parent_gid, unsigned parent_mode, int is_dir) {
  jl_file_plan plan;
  memset(&plan, 0, sizeof plan);
  if (euid == 0 && parent_known) {
    plan.chown = 1;
    plan.uid = parent_uid;
    plan.gid = parent_gid;
    // The owner must keep full use of a folder it was given (0700 at the least).
    plan.mode = is_dir ? ((parent_mode & 0777) | 0700) : 0600;
  } else {
    plan.mode = is_dir ? 0777 : 0666;
  }
  return plan;
}

int jl_can_write(unsigned euid, unsigned egid, unsigned uid, unsigned gid, unsigned mode) {
  if (euid == 0) return 1;
  if (euid == uid) return (mode & 0200) != 0;
  if (egid == gid) return (mode & 0020) != 0;
  return (mode & 0002) != 0;
}

static int parent_of(const char* path, char* out, size_t capacity) {
  const char* slash = strrchr(path, '/');
  if (!slash) return 0;
  size_t n = (size_t)(slash - path);
  if (n == 0) n = 1; // "/x": its folder is "/"
  if (n >= capacity) return 0;
  memcpy(out, path, n);
  out[n] = 0;
  return 1;
}

static jl_file_plan plan_for(const char* path, int is_dir) {
  char parent[PATH_MAX];
  struct stat info;
  const int known = parent_of(path, parent, sizeof parent) && stat(parent, &info) == 0;
  return jl_plan((unsigned)geteuid(), known, known ? (unsigned)info.st_uid : 0, known ? (unsigned)info.st_gid : 0,
                 known ? (unsigned)info.st_mode : 0, is_dir);
}

int jl_adopt_fd(int fd, const char* path) {
  if (fd < 0 || !path) return -1;
  const jl_file_plan plan = plan_for(path, 0);
  int ok = 1;
  if (plan.chown && fchown(fd, plan.uid, plan.gid) != 0) {
    // A drive that keeps no owners (exFAT): the open mode instead.
    const jl_file_plan open = jl_plan(1, 0, 0, 0, 0, 0);
    return fchmod(fd, open.mode) == 0 || errno == EINVAL || errno == EPERM ? 0 : -1;
  }
  if (fchmod(fd, plan.mode) != 0 && errno != EINVAL && errno != EPERM) ok = 0;
  return ok ? 0 : -1;
}

int jl_adopt_path(const char* path) {
  struct stat info;
  if (!path || lstat(path, &info) != 0 || S_ISLNK(info.st_mode)) return -1;
  const int is_dir = S_ISDIR(info.st_mode);
  const jl_file_plan plan = plan_for(path, is_dir);
  if (plan.chown && chown(path, plan.uid, plan.gid) != 0) {
    const jl_file_plan open = jl_plan(1, 0, 0, 0, 0, is_dir);
    return chmod(path, open.mode) == 0 || errno == EINVAL || errno == EPERM ? 0 : -1;
  }
  return chmod(path, plan.mode) == 0 || errno == EINVAL || errno == EPERM ? 0 : -1;
}

int jl_may_write(const char* path) {
  char parent[PATH_MAX];
  if (!path || !parent_of(path, parent, sizeof parent)) return 0;
  if (access(parent, W_OK | X_OK) != 0) return 0;
  struct stat info;
  if (lstat(path, &info) != 0) return errno == ENOENT;
  if (S_ISLNK(info.st_mode)) return 0;
  return access(path, W_OK) == 0 && jl_can_write((unsigned)geteuid(), (unsigned)getegid(), (unsigned)info.st_uid,
                                                (unsigned)info.st_gid, (unsigned)info.st_mode);
}

int jl_make_folders(const char* path) {
  char partial[PATH_MAX];
  const size_t length = strlen(path);
  if (!length || length >= sizeof partial || path[0] != '/') return -1;
  memcpy(partial, path, length + 1);
  for (size_t i = 1; i <= length; ++i) {
    if (partial[i] != '/' && partial[i] != 0) continue;
    const char kept = partial[i];
    partial[i] = 0;
    struct stat info;
    if (stat(partial, &info) != 0) {
      if (mkdir(partial, 0700) != 0 && errno != EEXIST) return -1;
      jl_adopt_path(partial);
    } else if (!S_ISDIR(info.st_mode)) return -1;
    partial[i] = kept;
  }
  return 0;
}
