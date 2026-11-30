// ../pub-game-store/native/files/scan.js
// reconstructed from the esbuild bundle in eboot.bin


  var KINDS = [
    { key: "packages", icon: "package", folders: ["downloads/packages"] },
    // downloads/images holds images still being downloaded or checked, before they move into homebrew.
    { key: "images", icon: "disc", folders: ["homebrew", "downloads/images"] },
    { key: "archives", icon: "archive", folders: ["downloads/archives", "downloads/sets"] },
    { key: "extracted", icon: "folder", folders: ["downloads/extracted"] },
    { key: "other", icon: "file", folders: ["downloads/files"] }
  ];
  // `.partial`: a copy FileSystem.copyAsync is still writing (a game moving to this drive).
  var SIDECAR = /\.(?:complete|part|resume|tmp|partial)$|^\.ps5-react-/;
  var TITLE_ID = /\b(CUSA|PPSA)\d{5}\b/;
  var DEPTH = 4;
  var ENTRIES = 4e3;
  var isPackage = (name) => /\.f?pkg$/i.test(name);
  function folderSize(fs, path, depth, budget) {
    let total = 0;
    let entries2;
    try {
      entries2 = fs.readDir(path);
    } catch {
      return 0;
    }
    for (const entry2 of entries2) {
      if (--budget.left < 0) return total;
      if (entry2.isDirectory) {
        if (depth > 0) total += folderSize(fs, `${path}/${entry2.name}`, depth - 1, budget);
      } else total += entry2.size || 0;
    }
    return total;
  }
  // #12: a folder's size, worked out without holding a frame. On the console every readDir stats each entry it
  // lists, on the render thread, and a library of extracted games is tens of thousands of entries: the library
  // froze on its first open, while the drive's cache was cold. The same walk as folderSize (depth, budget, total),
  // with `tick` awaited before each folder is read, so it can hand the frame back between slices.
  async function folderSizeAsync(fs, path, depth, budget, tick) {
    await tick();
    let total = 0;
    let entries2;
    try {
      entries2 = fs.readDir(path);
    } catch {
      return 0;
    }
    for (const entry2 of entries2) {
      if (--budget.left < 0) return total;
      if (entry2.isDirectory) {
        if (depth > 0) total += await folderSizeAsync(fs, `${path}/${entry2.name}`, depth - 1, budget, tick);
      } else total += entry2.size || 0;
    }
    return total;
  }
  // Folder sizes known this launch, by path and modified time (a folder changed since is walked again), and the
  // walks under way, so two screens never walk one folder at once.
  var sizes = /* @__PURE__ */ new Map();
  var walking = /* @__PURE__ */ new Map();
  var sizeKey = (path, modified) => `${path}|${modified ?? 0}`;
  /** A folder's size when known, else null. */
  var knownFolderSize = (path, modified) => sizes.get(sizeKey(path, modified)) ?? null;
  /** A folder's size, walked now (on this thread) when not known yet, and kept. */
  function cachedFolderSize(fs, path, modified) {
    const key = sizeKey(path, modified);
    if (!sizes.has(key)) sizes.set(key, folderSize(fs, path, DEPTH, { left: ENTRIES }));
    return sizes.get(key);
  }
  var nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));
  // Native walks at once: the probe worker takes them one after another anyway; a few queued keep it busy
  // between the runtime's polls, and leave its queue (32) room for the drives' space probes.
  var NATIVE_AT_ONCE = 8;
  /**
   * Sizes `folders` ({ path, modified }) that are not known yet; resolves with their sizes, in order, once all
   * are known. With the runtime's FileSystem.folderSizeAsync (ABI v25) the walk is on the disk probe worker,
   * off the render thread. Without it, or when a probe cannot be queued, the JS walk: one folder after another,
   * a slice at a time, handing the frame back (`pause`) after `sliceMs` of reading.
   */
  function sizeFoldersAsync(fs, folders, { pause = nextFrame, now = Date.now, sliceMs = 8 } = {}) {
    let started = now();
    const tick = async () => {
      if (now() - started < sliceMs) return;
      await pause();
      started = now();
    };
    // One JS walk at a time: walks side by side would each pass the slice check together and read on, back
    // to back, in the same frame.
    let turn = Promise.resolve();
    const jsWalk = (path) => {
      const run = turn.then(() => folderSizeAsync(fs, path, DEPTH, { left: ENTRIES }, tick));
      turn = run.catch(() => 0);
      return run;
    };
    const measure = (path) => typeof fs.folderSizeAsync !== "function" ? jsWalk(path) : Promise.resolve().then(() => fs.folderSizeAsync(path, { depth: DEPTH, entries: ENTRIES })).then((size) => typeof size === "number" && Number.isFinite(size) ? size : jsWalk(path), () => jsWalk(path));
    const walk = (key, path) => {
      if (!walking.has(key)) {
        walking.set(key, measure(path).catch(() => 0).then((size) => {
          sizes.set(key, size);
          walking.delete(key);
          return size;
        }));
      }
      return walking.get(key);
    };
    const out = new Array(folders.length);
    let next = 0;
    const lane = async () => {
      while (next < folders.length) {
        const at = next++;
        const { path, modified } = folders[at];
        const key = sizeKey(path, modified);
        out[at] = sizes.has(key) ? sizes.get(key) : await walk(key, path);
      }
    };
    const lanes = typeof fs.folderSizeAsync === "function" ? NATIVE_AT_ONCE : 1;
    return Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, folders.length)) }, lane)).then(() => out);
  }
  /**
   * Sizes the folders of a listing that read `sizing` (scanDrive with `sizeOf: knownFolderSize`), off the render
   * thread, and calls `onSized` once all are known. Returns how many it started on (0: `onSized` is not called).
   */
  function sizeLater(fs, files, onSized) {
    const folders = files.filter((file) => file.sizing);
    if (folders.length) sizeFoldersAsync(fs, folders).then(() => onSized?.(), () => {
    });
    return folders.length;
  }
  var clearFolderSizes = () => sizes.clear();
  // `kinds`: the folders to read (all of them by default; the library reads homebrew alone).
  // `sizeOf(path, modified)`: a folder's size, or null when it is not known yet (the file then reads `sizing`,
  // size 0). By default a folder is walked now, as the Files screen does.
  function scanDrive(fs, root2, kinds = KINDS, { sizeOf = (path, modified) => folderSize(fs, path, DEPTH, { left: ENTRIES }) } = {}) {
    const files = [];
    const sized = (entry2, path) => {
      if (!entry2.isDirectory) return { size: entry2.size || 0 };
      const size = sizeOf(path, entry2.modified);
      return size === null ? { size: 0, sizing: true } : { size };
    };
    for (const kind of kinds) {
      for (const folder of kind.folders) {
        let entries2;
        try {
          entries2 = fs.readDir(`${root2}/${folder}`);
        } catch {
          continue;
        }
        // homebrew/backports holds one folder per title (backports ShadowMount lays over that game): each
        // is listed on its own, so deleting one never takes the others.
        if (folder === "homebrew") {
          const backports = entries2.find((entry2) => entry2.isDirectory && entry2.name === "backports");
          if (backports) {
            entries2 = entries2.filter((entry2) => entry2 !== backports);
            let titles = [];
            try {
              titles = fs.readDir(`${root2}/homebrew/backports`);
            } catch {
            }
            for (const entry2 of titles) {
              if (SIDECAR.test(entry2.name)) continue;
              const path = `${root2}/homebrew/backports/${entry2.name}`;
              const titleId = TITLE_ID.exec(entry2.name)?.[0] ?? null;
              files.push({
                kind: "other",
                backport: true,
                path,
                name: entry2.name,
                isDirectory: entry2.isDirectory,
                modified: entry2.modified,
                ...sized(entry2, path),
                titleId,
                platform: titleId ? titleId.startsWith("CUSA") ? "ps4" : "ps5" : null
              });
            }
          }
        }
        for (const entry2 of entries2) {
          if (SIDECAR.test(entry2.name)) continue;
          const path = `${root2}/${folder}/${entry2.name}`;
          const titleId = TITLE_ID.exec(entry2.name)?.[0] ?? null;
          files.push({
            kind: kind.key,
            path,
            name: entry2.name,
            isDirectory: entry2.isDirectory,
            modified: entry2.modified,
            ...sized(entry2, path),
            titleId,
            platform: titleId ? titleId.startsWith("CUSA") ? "ps4" : "ps5" : null
          });
        }
      }
    }
    return files.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  }
  function totals(files) {
    const out = Object.fromEntries([["all", { count: 0, size: 0 }], ...KINDS.map((kind) => [kind.key, { count: 0, size: 0 }])]);
    for (const file of files) for (const key of ["all", file.kind]) {
      out[key].count++;
      out[key].size += file.size;
    }
    return out;
  }
  var deletionTargets = (file) => file.isDirectory ? [file.path] : [file.path, ...[".complete", ".resume", ".part"].map((suffix) => file.path + suffix)];

export { KINDS, cachedFolderSize, clearFolderSizes, deletionTargets, folderSize, folderSizeAsync, isPackage, knownFolderSize, scanDrive, sizeFoldersAsync, sizeLater, totals };
