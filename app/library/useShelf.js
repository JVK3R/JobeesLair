// The library's games for a screen: the queue's finished jobs and the homebrew/ entries of every drive
// (library/shelf.js), with each game's drive and when it arrived. Shared by the library and Make Room.

import { useEffect, useMemo, useState } from 'react';
import { shelfEntries } from './shelf.js';
import { useJobs } from '../downloads/useQueue.js';
import { KINDS, cachedFolderSize, knownFolderSize, scanDrive, sizeLater } from '../files/scan.js';
import { installedTitles } from '../files/useFiles.js';
import { getGame } from '../state/catalog.js';
import { homebrew } from '../state/homebrew-store.js';
import { useDrives } from '../state/drives.js';
import { downloadQueue } from '../state/downloads.js';
import { FileSystem } from '@ps5-react/core';

  var HOMEBREW = KINDS.filter((kind) => kind.key === "images").map((kind) => ({ ...kind, folders: ["homebrew"] }));
  // The homebrew/ entries of every drive (backports included, marked). 0.5.4: shared with the phone's Library
  // (companion/library.js), which reads them outside React. `sizeOf` (files/scan.js scanDrive): by default a folder
  // not sized yet is walked now, and kept for the library.
  function scanHomebrew(roots, { fs = FileSystem, sizeOf = (path, modified) => cachedFolderSize(fs, path, modified) } = {}) {
    const installed = installedTitles();
    return roots.flatMap((root) => scanDrive(fs, root, HOMEBREW, { sizeOf }).map((file) => ({ ...file, root, installed: Boolean(!file.backport && file.titleId && installed.has(file.titleId)) })));
  }
  /**
   * As scanHomebrew, without walking a folder now (#12): the folders whose size is not known yet read `sizing`
   * (size 0), are sized off the render thread (files/scan.js sizeFoldersAsync), and `onSized` is called once
   * they are. For the phone's Library, which reads the shelf outside React.
   */
  function scanHomebrewSoon(roots, onSized, { fs = FileSystem } = {}) {
    const files = scanHomebrew(roots, { fs, sizeOf: knownFolderSize });
    sizeLater(fs, files, onSized);
    return files;
  }
  // Read when asked and after a change. #12: the screen lists at once with the folder sizes already known; the
  // others are sized off the render thread (files/scan.js sizeFoldersAsync: the disk probe worker, else a slice a
  // frame), and the list is read again once they are.
  function useHomebrew(roots, version) {
    const [sized, setSized] = (0, useState)(0);
    const files = (0, useMemo)(() => scanHomebrew(roots, { sizeOf: knownFolderSize }), [roots.join("\n"), version, sized]);
    (0, useEffect)(() => {
      let live = true;
      sizeLater(FileSystem, files, () => {
        if (live) setSized((count) => count + 1);
      });
      return () => {
        live = false;
      };
    }, [files]);
    return files;
  }
  // A finished file's time, asked once per path: the job list redraws on every download tick.
  var modified = /* @__PURE__ */ new Map();
  var modifiedOf = (path) => {
    if (!path) return 0;
    if (!modified.has(path)) {
      try {
        modified.set(path, FileSystem.stat(path)?.modified ?? 0);
      } catch {
        modified.set(path, 0);
      }
    }
    return modified.get(path);
  };
  // The Homebrew app a homebrew/ entry is (by what was installed or found there); Jobee'sLair's own image is itself.
  var SELF = { id: "jobeeslair", name: "Jobee'sLair", self: true, category: "system", files: [] };
  function homebrewOf(file) {
    if (/\/JobeesLair[^/]*\.(exfat|ffpkg|ffpfs|ffpfsc)$/i.test(file.path)) return SELF;
    try {
      return homebrew().ownerOf(file.path, file.titleId);
    } catch {
      return null;
    }
  }
  // 0.5.2: a title's last launch and what Fix it did, for the entries no job is for.
  function titleLaunch(title) {
    try {
      return downloadQueue().titleLaunch?.(title) ?? null;
    } catch {
      return null;
    }
  }
  function useShelf(version = 0) {
    const { jobs } = useJobs();
    const drives = useDrives();
    const files = useHomebrew(drives.roots, version);
    const entries = (0, useMemo)(() => shelfEntries({ jobs, files, gameOf: getGame, homebrewOf, titleLaunch }).map((entry) => ({
      ...entry,
      root: entry.jobs[0]?.root ?? entry.files[0]?.root ?? null,
      addedAt: Math.max(0, ...entry.files.map((file) => file.modified || 0), ...entry.jobs.map((job) => modifiedOf(job.artifact?.destination)))
    })), [jobs, files]);
    return { jobs, files, entries, drives };
  }

export { homebrewOf, scanHomebrew, scanHomebrewSoon, titleLaunch, useHomebrew, useShelf };
