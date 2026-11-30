// The library's first open (#12): its folder games' sizes were walked on the render thread, every file of every
// game folder stat'd before a frame was drawn (files/scan.js folderSize, from library/useShelf.js). The library now
// lists at once and sizes its folders a slice at a time between frames, kept for the next open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const scan = await load('app/files/scan.js');
const { shelfEntries } = await load('app/library/shelf.js');
const { planRoom } = await load('app/library/make-room.js');

const HOMEBREW = scan.KINDS.filter((kind) => kind.key === 'images').map((kind) => ({ ...kind, folders: ['homebrew'] }));

// A drive in memory: a tree of objects (folders) and numbers (file sizes), counting what is read.
function drive(tree, { clock = null, costMs = 0 } = {}) {
  const counted = { readDir: 0, entries: 0 };
  const at = (p) => p.split('/').filter(Boolean).reduce((node, part) => node?.[part], tree);
  return {
    counted,
    readDir(p) {
      const node = at(p);
      if (!node || typeof node !== 'object') throw new Error(`ENOENT ${p}`);
      counted.readDir++;
      if (clock) clock.now += costMs;
      return Object.entries(node).map(([name, value]) => {
        counted.entries++;
        return { name, isDirectory: typeof value === 'object', size: typeof value === 'number' ? value : 0, modified: 7 };
      });
    }
  };
}
// An extracted game: `dirs` folders of `files` files, and one folder deeper than the walk goes.
function game(dirs, files, size = 1000) {
  const tree = { 'eboot.bin': 5e6, sce_sys: { 'param.json': 100, deep: { a: { b: { c: { d: { far: 1 } } } } } } };
  for (let d = 0; d < dirs; d++) tree[`data${d}`] = Object.fromEntries(Array.from({ length: files }, (_, i) => [`f${i}`, size]));
  return tree;
}
const library = (games, files = 50) => ({
  mnt: { usb0: { homebrew: {
    ...Object.fromEntries(Array.from({ length: games }, (_, i) => [`PPSA1${String(1000 + i)}-app`, game(4, files)])),
    'PPSA20001.exfat': 3e10,
    backports: { 'PPSA30001': game(2, 10) }
  } } }
});

test('the async folder size is the sync one: same depth, same entry budget, same total', async () => {
  for (const [tree, budget] of [[game(3, 20), 4e3], [game(6, 900), 4e3], [game(2, 30), 25]]) {
    const fs = drive({ g: tree });
    const sync = scan.folderSize(fs, '/g', 4, { left: budget });
    const async = await scan.folderSizeAsync(fs, '/g', 4, { left: budget }, async () => {});
    assert.equal(async, sync);
  }
});

test('the library\'s scan lists its folders without walking them when told sizes are not known yet', () => {
  const fs = drive(library(20));
  const files = scan.scanDrive(fs, '/mnt/usb0', HOMEBREW, { sizeOf: () => null });
  assert.equal(fs.counted.readDir, 2, 'homebrew/ and homebrew/backports only');
  const folders = files.filter((file) => file.isDirectory);
  assert.equal(folders.length, 21);
  assert.ok(folders.every((file) => file.sizing === true && file.size === 0));
  const image = files.find((file) => file.name === 'PPSA20001.exfat');
  assert.equal(image.size, 3e10);
  assert.equal(image.sizing, undefined, 'a file\'s size comes with its listing');
});

test('scanDrive with no sizeOf walks folders as before (Files screen, the phone)', () => {
  const fs = drive(library(3));
  const files = scan.scanDrive(fs, '/mnt/usb0', HOMEBREW);
  const folder = files.find((file) => file.name === 'PPSA11000-app');
  assert.equal(folder.size, scan.folderSize(drive(library(3)), '/mnt/usb0/homebrew/PPSA11000-app', 4, { left: 4e3 }));
  assert.ok(files.every((file) => !file.sizing));
});

test('sizing folders yields between slices, so no stretch on the render thread runs past the slice', async () => {
  scan.clearFolderSizes();
  const clock = { now: 0 };
  const fs = drive(library(20, 200), { clock, costMs: 3 });
  const listed = scan.scanDrive(fs, '/mnt/usb0', HOMEBREW, { sizeOf: () => null }).filter((file) => file.sizing);
  let pauses = 0;
  let longest = 0;
  let since = clock.now;
  const pause = async () => { longest = Math.max(longest, clock.now - since); pauses++; since = clock.now; };
  await scan.sizeFoldersAsync(fs, listed, { pause, now: () => clock.now, sliceMs: 8 });
  longest = Math.max(longest, clock.now - since);
  assert.ok(pauses > 10, `paused ${pauses} times`);
  assert.ok(longest <= 8 + 3, `longest stretch ${longest} ms`);
  for (const file of listed) assert.equal(scan.knownFolderSize(file.path, file.modified), scan.folderSize(drive(library(20, 200)), file.path, 4, { left: 4e3 }));
});

test('sizes are kept for the next open, by path and modified time, and asked once while in flight', async () => {
  scan.clearFolderSizes();
  const fs = drive(library(2));
  const folder = { path: '/mnt/usb0/homebrew/PPSA11000-app', modified: 7 };
  assert.equal(scan.knownFolderSize(folder.path, folder.modified), null);
  await Promise.all([scan.sizeFoldersAsync(fs, [folder]), scan.sizeFoldersAsync(fs, [folder])]);
  const reads = fs.counted.readDir;
  assert.ok(scan.knownFolderSize(folder.path, 7) > 0);
  await scan.sizeFoldersAsync(fs, [folder]);
  assert.equal(fs.counted.readDir, reads, 'known: not walked again');
  assert.equal(scan.knownFolderSize(folder.path, 8), null, 'a folder changed since is not trusted');
  // The second open lists with what is known: nothing left to size, nothing walked.
  const again = scan.scanDrive(drive(library(2)), '/mnt/usb0', HOMEBREW, { sizeOf: scan.knownFolderSize });
  assert.equal(again.find((file) => file.path === folder.path).sizing, undefined);
});

test('a folder that cannot be read is sized 0, not retried forever', async () => {
  scan.clearFolderSizes();
  const fs = drive({});
  await scan.sizeFoldersAsync(fs, [{ path: '/gone', modified: 1 }]);
  assert.equal(scan.knownFolderSize('/gone', 1), 0);
});

test('a shelf entry with a folder still sizing says so, and Make Room leaves it out until it is known', () => {
  const files = [
    { kind: 'images', path: '/mnt/usb0/homebrew/PPSA11000-app', name: 'PPSA11000-app', isDirectory: true, size: 0, sizing: true, titleId: 'PPSA11000', root: '/mnt/usb0' },
    { kind: 'images', path: '/mnt/usb0/homebrew/PPSA20001.exfat', name: 'PPSA20001.exfat', size: 3e10, titleId: 'PPSA20001', root: '/mnt/usb0' }
  ];
  const entries = shelfEntries({ jobs: [], files, gameOf: () => null, homebrewOf: () => null, titleLaunch: () => null });
  assert.equal(entries.find((entry) => entry.key === 'PPSA11000').sizing, true);
  assert.equal(entries.find((entry) => entry.key === 'PPSA20001').sizing, false);
  const GB = 1e9;
  const shelf = entries.map((entry) => ({ ...entry, size: entry.sizing ? 50 * GB : entry.size, root: '/mnt/usb0', addedAt: 1 }));
  const plan = planRoom({ target: '/mnt/usb0', need: 1e12, drives: { '/mnt/usb0': { total: 1e12, free: 0 }, '/data': { total: 667 * GB, free: 0 } }, entries: shelf });
  const keys = plan.items.map((item) => item.entryKey);
  assert.ok(keys.includes('PPSA20001'), 'a game whose size is known is offered');
  assert.ok(!keys.includes('PPSA11000'), 'one still sizing is not, its size being partial');
});

// The runtime's FileSystem.folderSizeAsync (ps5-react disk probe worker, ABI v25): the walk leaves the render
// thread entirely. A few at once, under the worker's queue bound; the JS walk is kept for a runtime without it.
test('with the native walk, folders are sized on the worker: no readDir here, a few at a time, same answer', async () => {
  scan.clearFolderSizes();
  const tree = library(20);
  const reference = drive(tree);
  let inFlight = 0;
  let most = 0;
  const asked = [];
  const fs = {
    readDir() { throw new Error('the render thread must not walk'); },
    async folderSizeAsync(p, { depth, entries }) {
      asked.push([p, depth, entries]);
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return scan.folderSize(reference, p, depth, { left: entries });
    }
  };
  const folders = scan.scanDrive(drive(tree), '/mnt/usb0', HOMEBREW, { sizeOf: () => null }).filter((file) => file.sizing);
  const sizes = await scan.sizeFoldersAsync(fs, folders);
  assert.equal(asked.length, folders.length);
  assert.ok(asked.every(([, depth, entries]) => depth === 4 && entries === 4e3), 'the same depth and budget as the JS walk');
  assert.ok(most > 1 && most <= 8, `${most} in flight at most`);
  folders.forEach((file, index) => {
    const expected = scan.folderSize(drive(tree), file.path, 4, { left: 4e3 });
    assert.equal(sizes[index], expected);
    assert.equal(scan.knownFolderSize(file.path, file.modified), expected);
  });
});

test('a native walk that cannot be queued falls back to the sliced JS walk, one folder at a time', async () => {
  scan.clearFolderSizes();
  const tree = library(4);
  const local = drive(tree);
  let walking = 0;
  let overlap = false;
  const fs = {
    readDir(p) {
      walking++;
      if (walking > 1) overlap = true;
      try { return local.readDir(p); } finally { walking--; }
    },
    folderSizeAsync: async () => { throw new Error('fs.folderSizeAsync: too many disk probes waiting'); }
  };
  const folders = scan.scanDrive(drive(tree), '/mnt/usb0', HOMEBREW, { sizeOf: () => null }).filter((file) => file.sizing);
  const sizes = await scan.sizeFoldersAsync(fs, folders);
  folders.forEach((file, index) => assert.equal(sizes[index], scan.folderSize(drive(tree), file.path, 4, { left: 4e3 })));
  assert.equal(overlap, false);
});

// The phone's Library (companion/library.js) reads the shelf outside React (library/useShelf.js
// scanHomebrewSoon): it lists at once too, and hears when the folders are sized, to read the shelf again.
test('sizeLater sizes a listing\'s folders off the render thread and says so once; nothing to size, nothing said', async () => {
  scan.clearFolderSizes();
  const tree = library(6);
  const local = drive(tree);
  let sized = 0;
  const files = scan.scanDrive(local, '/mnt/usb0', HOMEBREW, { sizeOf: scan.knownFolderSize });
  assert.equal(local.counted.readDir, 2, 'homebrew/ and its backports only, now');
  assert.equal(scan.sizeLater(local, files, () => sized++), 7);
  assert.equal(sized, 0, 'not yet: the walk is under way');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(sized, 1);
  for (const file of files.filter((item) => item.sizing)) assert.equal(scan.knownFolderSize(file.path, file.modified), scan.folderSize(drive(tree), file.path, 4, { left: 4e3 }));
  const again = scan.scanDrive(drive(tree), '/mnt/usb0', HOMEBREW, { sizeOf: scan.knownFolderSize });
  assert.equal(scan.sizeLater(drive(tree), again, () => sized++), 0, 'known now: nothing left to size');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(sized, 1, 'and nothing said');
});
