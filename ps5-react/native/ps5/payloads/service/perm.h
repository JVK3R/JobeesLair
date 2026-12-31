// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Who owns the files the download service writes. On firmware 14 the app and a loader payload run as different
// users: a file the service creates is the service's, and the app, resuming or deleting it, was refused ("Permission
// denied"). Another PS5 store needed three releases for this. The rule here, decided once:
//   - A file or folder the service creates goes to the owner of the folder it is created in (the app made the
//     downloads folders, so they are the app's): chown when the service may (it runs as root), and the same mode the
//     app gives its own (files 0600; folders the parent's mode).
//   - Where chown is not the service's to do (it does not run as root, or the drive keeps no owners, exFAT), files get
//     0666 and folders 0777, so the app's user can still write them. They are local download files on the console.
//   - Before the service takes over a download the app began, it checks it can write the partial file and its folder;
//     if not, it refuses ("permission") and the app keeps the download itself, as without the service.
// The state files (state.json, the answer file) follow the same rule. Own code; tools/test_download_service.py tests it.
#pragma once
#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  int chown;          // 1: give it to uid:gid
  unsigned uid, gid;
  unsigned mode;      // the mode to set
} jl_file_plan;

// What a new file (or folder) should get, made by a process of `euid` in a folder owned by parent_uid:parent_gid
// with parent_mode (parent_known 0: the folder could not be read).
jl_file_plan jl_plan(unsigned euid, int parent_known, unsigned parent_uid, unsigned parent_gid, unsigned parent_mode, int is_dir);
// Whether a process of euid/egid may write a file of uid:gid and mode (the classic owner/group/other bits; root may).
int jl_can_write(unsigned euid, unsigned egid, unsigned uid, unsigned gid, unsigned mode);
// Applies the plan to a file just created (fd) at `path`: 0 done, else -1 (left as made; logged by the caller).
int jl_adopt_fd(int fd, const char* path);
// The same for a folder or file by path.
int jl_adopt_path(const char* path);
// 1 when this process may write `path` (if it exists) and create files in its folder.
int jl_may_write(const char* path);
// mkdir -p with every folder made adopted; 0 when the folder exists at the end.
int jl_make_folders(const char* path);

#ifdef __cplusplus
}
#endif
