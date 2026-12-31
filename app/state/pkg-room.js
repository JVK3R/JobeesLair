// 1.0.2 (cycle 2): room for a console package before it downloads.
//
// A .pkg the app installs needs its own size on the drive it downloads to, and the console's install copy (about its
// size again, plus INSTALL_MARGIN) on the console's storage, both at once: the package is deleted only once it is
// installed. 76 of 339 1.0.1 consoles logged running out after hours of downloading ("needs 214.3 GB, ~88 GB free").
// pkgRoom() says up front whether it fits, and if not, which ways do:
//   - another drive (USB or M.2) holds the download, and the console only its install copy;
//   - install while downloading (A2's stream): nothing kept on the drive, the console needs only its install copy;
//   - Make Room on the drive that is short.
// The queue never holds a package back on this guess (the console decides); this is the button's ask.

import { MARGIN2 } from './space.js';

// The room the console's installer wants beyond the package's size (the queue's roomFor uses the same).
var INSTALL_MARGIN = 2e9;
// The console's own storage, where installs go; every other root is a USB drive or the M.2.
var INTERNAL = "/data";
var internal = (root) => root === INTERNAL || String(root || "").startsWith(`${INTERNAL}/`);

/**
 * size: the package's bytes (listed); target: the drive picked; roots: every drive; freeOf(root): its free bytes or null;
 * installFree: free bytes on the console's storage (null: unknown); canStream: the engine can install while downloading.
 * Returns null when nothing is known or it fits, else { short: { root, need, free }, drives: [{ root, need }],
 * stream: { need } | null, room: { root, need } }. `need` counts the margin; `room.need` is the free space Make Room works towards.
 */
function pkgRoom({ size, target, roots = [], freeOf, installFree, canStream = false }) {
  if (!(size > 0)) return null;
  const consoleFree = installFree ?? freeOf(INTERNAL);
  if (consoleFree === null || consoleFree === void 0) return null;
  const copy = size + INSTALL_MARGIN;
  const fitsConsole = consoleFree >= copy;
  let short = null;
  if (internal(target)) {
    const need = size + MARGIN2 + copy;
    if (consoleFree < need) short = { root: target, need, free: consoleFree };
  } else {
    const free = freeOf(target);
    if (free !== null && free !== void 0 && free < size + MARGIN2) short = { root: target, need: size + MARGIN2, free };
    else if (!fitsConsole) short = { root: INTERNAL, need: copy, free: consoleFree };
  }
  if (!short) return null;
  const drives = fitsConsole ? roots.filter((root) => root !== target && !internal(root)).filter((root) => {
    const free = freeOf(root);
    return free !== null && free !== void 0 && free >= size + MARGIN2;
  }).map((root) => ({ root, need: copy })) : [];
  const stream = canStream && fitsConsole ? { need: copy } : null;
  // The free space the short drive needs for the download as picked (Make Room frees the difference).
  const room = { root: short.root, need: short.need };
  return { short, drives, stream, room };
}

export { INSTALL_MARGIN, pkgRoom };
