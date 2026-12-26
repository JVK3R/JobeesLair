// The library's games for a screen: the queue's finished jobs and the homebrew/ entries of every drive
// (library/shelf.js), with each game's drive and when it arrived. Shared by the library and Make Room.

import { useEffect, useMemo, useState } from 'react';
import { shelfEntries } from './shelf.js';
import { useJobs } from '../downloads/useQueue.js';
import { KINDS, scanDrive } from '../files/scan.js';
import { installedTitles } from '../files/useFiles.js';
import { getGame } from '../state/catalog.js';
import { homebrew } from '../state/homebrew-store.js';
import { useDrives } from '../state/drives.js';
import { downloadQueue } from '../state/downloads.js';
import { FileSystem } from '@ps5-react/core';

  var HOMEBREW = KINDS.filter((kind) => kind.key === "images").map((kind) => ({ ...kind, folders: ["homebrew"] }));
  // The homebrew/ entries of every drive (backports included, marked). 0.5.4: shared with the phone's Library
  // (companion/library.js), which reads them outside React.
  function scanHomebrew(roots) {
    const installed = installedTitles();
    return roots.flatMap((root) => scanDrive(FileSystem, root, HOMEBREW).map((file) => ({ ...file, root, installed: Boolean(!file.backport && file.titleId && installed.has(file.titleId)) })));
  }
  // Read when asked and after a change: { files, ready }. 0.5.8 (GitHub #12, "the app freezes the first time I open My
  // Library"): the drives were read in the first frame, before anything showed. Now a screen's first reading comes after
  // its first frame, a drive a frame (`ready` once all are read); a change made on the screen (a delete, a move: its
  // `version`) is read again at once, as before. `sync`: read in the first frame as before (Make Room, whose plan must
  // never come from part of the drives). Nothing is kept between visits: a game deleted elsewhere never shows again.
  var nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));
  function useHomebrew(roots, version, sync = false) {
    const key = roots.join("\n");
    const now = (0, useMemo)(() => (sync ? scanHomebrew(roots) : null), [key, version, sync]);
    const [read, setRead] = (0, useState)({ key: null, version: -1, files: [], ready: false });
    (0, useEffect)(() => {
      if (sync) return;
      if (read.ready && read.key === key) {
        if (read.version !== version) setRead({ key, version, files: scanHomebrew(roots), ready: true });
        return;
      }
      let stopped = false;
      void (async () => {
        await nextFrame();
        const out = [];
        for (const root of roots) {
          if (stopped) return;
          out.push(...scanHomebrew([root]));
          await nextFrame();
        }
        if (!stopped) setRead({ key, version, files: out, ready: true });
      })();
      return () => {
        stopped = true;
      };
    }, [key, version, sync]);
    // (ready only for these drives: after one is plugged or unplugged, the old drives' reading isn't this one's)
    return sync ? { files: now, ready: true } : { files: read.files, ready: read.ready && read.key === key };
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
  function useShelf(version = 0, { sync = false } = {}) {
    const { jobs } = useJobs();
    const drives = useDrives();
    const { files, ready } = useHomebrew(drives.roots, version, sync);
    const entries = (0, useMemo)(() => shelfEntries({ jobs, files, gameOf: getGame, homebrewOf, titleLaunch }).map((entry) => ({
      ...entry,
      root: entry.jobs[0]?.root ?? entry.files[0]?.root ?? null,
      addedAt: Math.max(0, ...entry.files.map((file) => file.modified || 0), ...entry.jobs.map((job) => modifiedOf(job.artifact?.destination)))
    })), [jobs, files]);
    return { jobs, files, entries, drives, ready };
  }

export { homebrewOf, scanHomebrew, titleLaunch, useHomebrew, useShelf };
