// Exercises app/state/download-queue.js against an in-memory filesystem, a fake download engine,
// a fake archive extractor and a fake ShadowMount+ API. Run: node --test queue.test.mjs <repo>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const { createDownloadQueue, BUSY } = await load('app/state/download-queue.js');
const { diagnoseLaunch, launchOutcomes } = await load('app/state/launch-diagnosis.js');
const { readinessOf, readinessText, cardReadiness } = await load('app/state/readiness.js');
const { backportAdvice } = await load('app/state/firmware.js');
const { describeSource, preferredRelease, sourceSections } = await load('app/game/sources.js');
const { newer } = await load('app/state/updater.js');
const { configure } = await load('app/i18n/core.js');
const { shelfEntries } = await load('app/library/shelf.js');
const { scanDrive } = await load('app/files/scan.js');
const { busyWhileOpen, shadowRequest } = await load('app/state/shadowmount.js');
const { DownloadFormats } = await load('ps5-react/runtime/js/download-formats.js');
const en = JSON.parse(readFileSync(path.join(repo, 'app/i18n/locales/en.json'), 'utf8'));
// 1.0.2: an install's message while its download's files are still on the drive (download-queue.js leftoversOf).
const LEFTOVERS_KEPT = new RegExp(`^${en['downloads.leftoversKept'].split('{size}')[0].replace(/[.]/g, '\\.')}`);
configure(() => en, en);

function memoryFs() {
  const nodes = new Map([['/', { dir: true, inode: 1 }]]);
  let inode = 2;
  const name = (p) => p.slice(p.lastIndexOf('/') + 1);
  const parent = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
  const fs = {
    nodes,
    stat(p) {
      const n = nodes.get(p);
      return n ? { name: name(p), isDirectory: !!n.dir, isFile: !n.dir, size: n.dir ? 0 : n.size, modified: 0, device: '1', inode: String(n.inode) } : null;
    },
    exists: (p) => nodes.has(p),
    mkdir(p) {
      const parts = p.split('/').filter(Boolean);
      let at = '';
      for (const part of parts) {
        at += `/${part}`;
        if (!nodes.has(at)) nodes.set(at, { dir: true, inode: inode++ });
        else if (!nodes.get(at).dir) throw new Error(`ENOTDIR ${at}`);
      }
    },
    file(p, size, text) {
      fs.mkdir(parent(p));
      nodes.set(p, { size: text === undefined ? size : Buffer.byteLength(text), text, inode: inode++ });
    },
    readFile(p) {
      const n = nodes.get(p);
      if (!n || n.dir) throw new Error(`ENOENT ${p}`);
      return n.text ?? '';
    },
    writeFile(p, text) { fs.file(p, 0, text); },
    appendFile(p, text) { fs.file(p, 0, (nodes.get(p)?.text ?? '') + text); },
    readDir(p) {
      if (!nodes.get(p)?.dir) throw new Error(`ENOENT ${p}`);
      return [...nodes.keys()].filter((k) => k !== p && parent(k) === p).map((k) => fs.stat(k));
    },
    rename(a, b) {
      if (!nodes.has(a)) throw new Error(`ENOENT ${a}`);
      // POSIX: a file replaces a file; a directory only replaces nothing.
      if (nodes.get(b)?.dir || nodes.get(a).dir && nodes.has(b)) throw new Error(`EEXIST ${b}`);
      nodes.delete(b);
      for (const k of [...nodes.keys()]) {
        if (k === a || k.startsWith(`${a}/`)) {
          nodes.set(b + k.slice(a.length), nodes.get(k));
          nodes.delete(k);
        }
      }
    },
    remove(p) { nodes.delete(p); },
    removeTree(p) { for (const k of [...nodes.keys()]) if (k === p || k.startsWith(`${p}/`)) nodes.delete(k); },
    async removeAsync(p) { fs.removeTree(p); },
    diskUsage: () => ({ total: 1e12, free: 1e12 }),
    mounts: () => [],
  };
  fs.mkdir('/data');
  return fs;
}

const task = (work) => {
  let cancel;
  const done = new Promise((resolve, reject) => {
    cancel = () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    setImmediate(() => { try { resolve(work()); } catch (error) { reject(error); } });
  });
  return { subscribe: () => () => {}, done, cancel: () => cancel() };
};

// writes[filename] = bytes the fake engine publishes for that file (default: what the request expects).
function engine(fs, writes = {}) {
  return {
    requests: [],
    enqueue(options) {
      this.requests.push(options);
      return task(() => {
        const file = options.destination.slice(options.destination.lastIndexOf('/') + 1);
        const size = writes[file] ?? options.expectedBytes ?? 1000;
        // The engine publishes by renaming the partial into place.
        fs.remove(`${options.destination}.part`);
        fs.file(options.destination, size);
        fs.file(`${options.destination}.complete`, 0, 'receipt');
        return { written: size, total: options.expectedBytes ?? size };
      });
    },
  };
}

// files: relative path -> size; receipt: include a completion receipt listing these paths (or `listed`).
function extractor(fs, files, { receipt = true, listed } = {}) {
  return {
    streams: false,
    inspect: ([p]) => ({ kind: /\.zip$|part-\d+\.bin$/.test(p) ? 'zip' : null }),
    extract(options) {
      return task(() => {
        fs.mkdir(options.destination);
        for (const [rel, size] of Object.entries(files)) fs.file(`${options.destination}/${rel}`, size, rel.endsWith('.json') ? JSON.stringify({ titleId: 'PPSA01234' }) : undefined);
        if (receipt) fs.file(`${options.destination}/.ps5-react-extraction`, 0, `P5AR001:1:2\n${(listed ?? Object.keys(files)).map((rel) => `${'a'.repeat(64)}|${rel}`).join('\n')}\n`);
        return { artifacts: Object.keys(files).filter((rel) => /\.(exfat|ffpkg|ffpfs|ffpfsc|pkg)$/i.test(rel)) };
      });
    },
  };
}


// A fake ShadowMount+ 1.7: `images` [{path, source_available, complete, mapped, mounted}], `games`
// {TITLE: {...}} (also its /api/v1/games list), `debugLog` / `kernelLog` text.
function shadowMount(state) {
  return {
    calls: [],
    async request(url, options) {
      const route = url.replace('http://127.0.0.1:10101/api/v1/', '');
      const body = JSON.parse(options.body || '{}');
      // The runtime's one network task: a request waits while a download holds it (state.net).
      while (state.net?.busy) await new Promise((resolve) => state.net.waiters.push(resolve));
      this.calls.push(route);
      if (route === 'games/uninstall') state.onUninstall?.(body);
      if (route === 'games/uninstall' && state.uninstallBusy) return { ok: false, status: 409, json: async () => ({ status: 16, error: 'a game is active or awaiting exit; close the game and try again' }) };
      const reply = (status, value) => ({ ok: status < 400, status, json: async () => value });
      if (route === 'version') return reply(200, { api_version: 1, shadowmount_version: '1.7', capabilities: state.capabilities ?? ['list_images', 'list_games', 'game_info', 'rescan', 'read_debug_log', 'read_kernel_log'] });
      if (route === 'images') return reply(200, { images: state.images });
      if (route === 'games') return reply(200, { games: Object.values(state.games) });
      if (route === 'scan') return reply(200, {});
      if (route === 'debug-log') return reply(200, { content: state.debugLog ?? '' });
      if (route === 'kernel-log') return state.kernelLog === undefined ? reply(500, { error: 'no log' }) : reply(200, { content: state.kernelLog });
      if (route === 'games/info') return state.games[body.title_id] ? reply(200, state.games[body.title_id]) : reply(404, { error: 'unknown title' });
      if (route === 'games/fakelib') {
        const game = state.games[body.title_id];
        if (!game) return reply(404, { error: 'unknown title' });
        (state.fakelibs ??= []).push(body.mode);
        game.fakelib_mode_override = body.mode;
        game.fakelib_mode = body.mode === 'default' ? 'full' : body.mode;
        return reply(200, { game });
      }
      if (route === 'games/uninstall' || route === 'games/unmount') return reply(200, {});
      return reply(404, {});
    },
  };
}

function queueWith({ fs, downloads, archives, http, firmware, packages = null, onLaunch, streamInstall, sources, relinkPersonal }) {
  return createDownloadQueue({
    fs, downloads, http: http ?? shadowMount({ images: [], games: {} }), formats: DownloadFormats, dataDir: '/data/app', platform: 'ps5',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: null,
    sources: sources ?? { resolve: async (release) => ({ url: release.url }) }, archives, packages, wait: async () => {},
    firmware: firmware ?? (() => '13.60'), onLaunch, streamInstall, relinkPersonal,
  });
}

async function settle(queue, id) {
  for (let i = 0; i < 200; i++) {
    const job = queue.snapshot().find((item) => item.id === id);
    if (job && !BUSY.includes(job.state)) return job;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('job did not settle');
}

const game = { id: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game' };
const image = (name, sizeBytes = 1000) => ({ id: name, provider: 'host', url: `https://example.com/${name}`, filename: name, sizeBytes });
const param = (fields = {}) => JSON.stringify({ titleId: 'PPSA01234', contentVersion: '01.000.000', requiredSystemSoftwareVersion: '0x1270000000000000', ...fields });

test('a direct image downloads to downloads/images and moves into homebrew only after its check', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads });
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  const job = await settle(queue, id);
  assert.equal(downloads.requests[0].destination, '/data/downloads/images/Game.exfat');
  assert.equal(job.state, 'downloaded');
  assert.equal(job.artifact.destination, '/data/homebrew/Game.exfat');
  assert.deepEqual(job.artifact.images, ['/data/homebrew/Game.exfat']);
  assert.deepEqual(job.payload, [{ path: '/data/homebrew/Game.exfat', size: 1000 }]);
  assert.ok(fs.exists('/data/homebrew/Game.exfat') && !fs.exists('/data/downloads/images/Game.exfat'));
  assert.ok(fs.exists('/data/homebrew/Game.exfat.complete'), 'the completion receipt moves with the file');
});

// 1.0: the server's own size, read once when only the catalog named one (a GiB figure typed as GB is 7% short).
function sizedServer(table, state = { images: [], games: {} }) {
  const mount = shadowMount(state);
  const http = { asked: [], async request(url, options = {}) {
    const answer = table[url];
    if (!answer) return mount.request(url, options);
    http.asked.push({ url, range: options.headers?.Range, follow: options.followRedirects });
    if (answer.to) return { status: 302, ok: false, url, headers: { location: answer.to } };
    return { status: 206, ok: true, url, headers: { 'content-range': `bytes 0-0/${answer.size}` } };
  } };
  return http;
}

test('a listed size a little off (GiB typed as GB) gives way to the server\'s own count, read once', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const http = sizedServer({ 'https://example.com/Game.exfat': { size: 1074 } });
  const queue = queueWith({ fs, downloads, http });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat', 1000), '/data'));
  assert.equal(job.state, 'downloaded');
  assert.equal(downloads.requests[0].expectedBytes, 1074, 'the server\'s size, not the listing\'s 1000');
  assert.deepEqual(http.asked, [{ url: 'https://example.com/Game.exfat', range: 'bytes=0-0', follow: false }], 'one byte asked for, once');
});

test('a size read that failed is asked again on Retry, and a path-relative redirect is followed', async () => {
  const fs = memoryFs();
  // an engine that, like the console's, refuses any size but the server's
  const downloads = { requests: [], enqueue(options) {
    this.requests.push(options);
    return task(() => {
      if (options.expectedBytes && options.expectedBytes !== 1074) throw new Error('expectedBytes does not match the server file size');
      fs.remove(`${options.destination}.part`); fs.file(options.destination, 1074); fs.file(`${options.destination}.complete`, 0, 'receipt');
      return { written: 1074, total: 1074 };
    });
  } };
  let fail = true;
  const sized = sizedServer({ 'https://example.com/Game.exfat': { to: 'x/Game.exfat' }, 'https://example.com/x/Game.exfat': { size: 1074 } });
  const http = { asked: sized.asked, async request(url, options) {
    if (fail && url === 'https://example.com/Game.exfat') { sized.asked.push({ url }); throw new Error('SSL connect error'); }
    return sized.request(url, options);
  } };
  const queue = queueWith({ fs, downloads, http });
  const id = queue.enqueue(game, image('Game.exfat', 1000), '/data');
  let job = await settle(queue, id);
  assert.equal(job.state, 'failed', 'the listing\'s size fails on a strict engine');
  fail = false;
  queue.resume(id);
  job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', 'Retry asks the server again');
  assert.equal(downloads.requests.at(-1).expectedBytes, 1074);
  assert.deepEqual(http.asked.map((a) => a.url), ['https://example.com/Game.exfat', 'https://example.com/Game.exfat', 'https://example.com/x/Game.exfat'], 'the relative redirect resolved against the link');
});

test('a host\'s stand-in stays refused; a real file far from the listing\'s size is taken at the server\'s (12-30)', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const http = sizedServer({ 'https://example.com/Game.exfat': { size: 989 } });
  const queue = queueWith({ fs, downloads, http });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat', 1e9), '/data'));
  // Cycle 2: refused before a byte (it was downloaded and then refused by the engine on the listing's size).
  assert.equal(downloads.requests.length, 0, 'not downloaded');
  assert.match(job.error, /^Not a game file/);
  // 30% of the listing: not a stand-in by size. 12-30: the server's size is taken (1.0.1 kept the listing's, and the engine
  // refused every such file: compressed copies listed with the installed size, add-ons with the whole game's).
  const fs2 = memoryFs();
  const downloads2 = engine(fs2);
  const queue2 = queueWith({ fs: fs2, downloads: downloads2, http: sizedServer({ 'https://example.com/Game.exfat': { size: 3e8 } }) });
  await settle(queue2, queue2.enqueue(game, image('Game.exfat', 1e9), '/data'));
  assert.equal(downloads2.requests[0].expectedBytes, 3e8, 'the server\'s size taken');
});

test('the server\'s size is read through the host\'s redirect to its file', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const http = sizedServer({ 'https://example.com/Game.exfat': { to: 'https://files.example.net/Game.exfat?sig=1' }, 'https://files.example.net/Game.exfat?sig=1': { size: 1050 } });
  const queue = queueWith({ fs, downloads, http });
  await settle(queue, queue.enqueue(game, image('Game.exfat', 1000), '/data'));
  assert.equal(downloads.requests[0].expectedBytes, 1050);
  assert.equal(downloads.requests[0].url, 'https://example.com/Game.exfat', 'the download itself still starts at the catalog\'s link');
});

test('a truncated image fails, never reaches homebrew, and its staged file is deleted', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.exfat': 600 }) });
  const id = queue.enqueue(game, image('Game.exfat', 1000), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /failed its check before mounting: Game\.exfat holds 600 of 1000 bytes/);
  assert.match(job.error, /retrying downloads it again/);
  assert.ok(!fs.exists('/data/homebrew/Game.exfat'));
  assert.ok(!fs.exists('/data/downloads/images/Game.exfat'));
});

test('every image of an archive is tracked, base game first', async () => {
  const fs = memoryFs();
  const files = { 'Game-Update-1.05.exfat': 300, 'Game.exfat': 900, 'readme.txt': 10 };
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, files) });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  // 0.5.4: straight into homebrew/, where ShadowMount's default scan finds images (GitHub issue #1).
  const dir = '/data/homebrew';
  assert.deepEqual(job.artifact.images, [`${dir}/Game.exfat`, `${dir}/Game-Update-1.05.exfat`]);
  assert.equal(job.artifact.destination, `${dir}/Game.exfat`);
  assert.deepEqual(job.payload, [{ path: `${dir}/Game.exfat`, size: 900 }, { path: `${dir}/Game-Update-1.05.exfat`, size: 300 }]);
  assert.ok(!fs.exists('/data/homebrew/Game.zip-extracted'), 'no folder one level down');
  assert.ok(fs.exists('/data/downloads/extracted/Game.zip-extras/readme.txt'), 'the notes are kept outside the scan');
  assert.equal(job.extras, '/data/downloads/extracted/Game.zip-extras');
});

test('an image missing from the extraction receipt fails before anything moves into homebrew', async () => {
  const fs = memoryFs();
  const files = { 'Game.exfat': 900, 'Game-Update.exfat': 300 };
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, files, { listed: ['Game.exfat'] }) });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /Game-Update\.exfat is not in the extraction receipt/);
  assert.ok(!fs.exists('/data/homebrew/Game.zip-extracted'));
  assert.ok(!fs.exists('/data/homebrew/Game.exfat') && !fs.exists('/data/homebrew/Game-Update.exfat'));
});

// ---- 0.5.4, GitHub issue #1: images go straight into homebrew/, archives listed as images are unpacked, a host's
// stand-in is refused, and too little room for the unpacked files stops the extraction at once.

test('an image whose name is taken in homebrew/ is placed under the release id, the other file untouched', async () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/Game.exfat', 50);
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'Game.exfat': 900 }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(job.artifact.images, ['/data/homebrew/Game.zip-Game.exfat']);
  assert.equal(fs.stat('/data/homebrew/Game.exfat').size, 50);
});

test('a file listed as an image whose first bytes say 7z is unpacked, never handed to ShadowMount', async () => {
  const fs = memoryFs();
  const base = extractor(fs, { 'PPSA01234.exfat': 900 });
  const archives = { ...base, inspect: ([p]) => ({ kind: /\/downloads\/images\/Game\.exfat$/.test(p) ? '7z' : null }) };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat', 500), '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(job.artifact.images, ['/data/homebrew/PPSA01234.exfat']);
  assert.ok(!fs.exists('/data/homebrew/Game.exfat'), 'the archive never went where ShadowMount mounts images');
  assert.ok(!fs.exists('/data/downloads/images/Game.exfat'), 'it is deleted once unpacked');
});

test('a file far smaller than the game its listing names is refused as the host stand-in, and deleted', async () => {
  const fs = memoryFs();
  const queue = createDownloadQueue({
    fs, downloads: engine(fs), http: shadowMount({ images: [], games: {} }), formats: DownloadFormats, dataDir: '/data/app', platform: 'ps5',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: null,
    // The host's own size, as a resolver learns it from its answer: 989 bytes for a game listed at 74 GB.
    sources: { resolve: async (release) => ({ url: release.url, expectedBytes: 989 }) },
    archives: extractor(fs, { 'sce_sys/param.json': 0 }), packages: null, wait: async () => {},
  });
  // A host page (MediaFire), whose resolver reads the file's size from the host.
  const page = { ...image('Game.zip', 74e9), url: 'https://www.mediafire.com/file/abc123/Game.zip/file', provider: 'MediaFire' };
  const job = await settle(queue, queue.enqueue(game, page, '/data'));
  assert.equal(job.state, 'failed');
  assert.match(job.error, /Not a game file: the host sent something else/);
  assert.ok(!fs.exists('/data/downloads/archives/Game.zip'), 'deleted, so a retry downloads it again');
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip'), 'never unpacked');
});

test('too little room for what the files unpack to stops the extraction at once, saying how much', async () => {
  const fs = memoryFs();
  const base = extractor(fs, { 'Game.exfat': 900 });
  const archives = { ...base, extract(options) {
    const inner = base.extract(options);
    return { ...inner, subscribe(listener) { listener({ state: 'running', written: 0, total: 2e12 }); return () => {}; } };
  } };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'failed');
  assert.match(job.error, /^Not enough space on \/data: needs .+, .+ free$/);
  const { explainError } = await load('app/downloads/errors.js');
  assert.equal(explainError(job.error).action, en['errors.action.freeOrOtherDrive']);
  assert.ok(fs.exists('/data/downloads/archives/Game.zip'), 'the archive stays for a retry once there is room');
  assert.ok(!fs.exists('/data/homebrew/Game.exfat'));
});

test("the room an extraction needs is the archive's own size, not the engine's total held to the free space (0.5.6)", async () => {
  const fs = memoryFs();
  const base = extractor(fs, { 'Game.exfat': 900 });
  // NBA 2K27: the engine's total stops at its limit, the free space less a margin; `unpacked` is the archive's.
  const archives = { ...base, extract(options) {
    const inner = base.extract(options);
    return { ...inner, subscribe(listener) { listener({ state: 'running', written: 0, total: options.maxBytes, unpacked: 3e12 }); return () => {}; } };
  } };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  const [, needs, free] = /^Not enough space on \/data: needs (.+), (.+) free$/.exec(job.error) ?? [];
  assert.ok(needs && free && needs !== free, job.error);
});

test('a drive back under a new device number is the same one when its id or the download\'s own files say so; another can still be deleted (0.5.6)', async () => {
  const fs = memoryFs();
  fs.mkdir('/mnt/ext1/downloads/images');
  const saved = (name, fields) => {
    const release = image(name);
    return { id: `PPSA01234/${name}`, gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release, root: '/mnt/ext1',
      artifact: DownloadFormats.artifact(release, '/mnt/ext1'), downloadDestination: `/mnt/ext1/downloads/images/${name}`, state: 'paused', written: 400, total: 1000, error: '', ...fields };
  };
  // From before the drive id: its partial file is there, so the drive is the one it used.
  fs.file('/mnt/ext1/downloads/images/Mine.exfat.part', 400);
  // Its drive had another id: this drive is not that one.
  fs.file('/mnt/ext1/downloads/.jobeeslair-drive', 0, 'otherdrive1');
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [
    saved('Mine.exfat', { rootIdentity: '1:999' }),
    saved('Theirs.exfat', { rootIdentity: '1:998', driveMark: 'firstdrive1' }),
  ] }));
  const queue = queueWith({ fs, downloads: engine(fs) });
  queue.resume('PPSA01234/Mine.exfat');
  const mine = await settle(queue, 'PPSA01234/Mine.exfat');
  assert.equal(mine.state, 'downloaded', mine.error);
  assert.equal(mine.driveMark, 'otherdrive1', 'it knows the drive by its id from now on');
  queue.resume('PPSA01234/Theirs.exfat');
  const theirs = await settle(queue, 'PPSA01234/Theirs.exfat');
  assert.equal(theirs.error, 'Storage changed. Reconnect the original drive.');
  const { note } = await queue.deleteFromDisk(theirs.id);
  assert.equal(note, en['downloads.forgottenElsewhere']);
  assert.deepEqual(queue.snapshot().map((job) => job.id), ['PPSA01234/Mine.exfat']);
});

test('a drive with no id gets one, written once (0.5.6)', async () => {
  const fs = memoryFs();
  fs.mkdir('/mnt/ext1');
  const queue = queueWith({ fs, downloads: engine(fs) });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat'), '/mnt/ext1'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.match(fs.readFile('/mnt/ext1/downloads/.jobeeslair-drive'), /^[a-z0-9]{8,40}$/);
  assert.equal(job.driveMark, fs.readFile('/mnt/ext1/downloads/.jobeeslair-drive'));
});

test('images an earlier build left one folder down move up when the queue loads, only while they wait to install', () => {
  const fs = memoryFs();
  const old = '/data/homebrew/Game.zip-extracted';
  const installedOld = '/data/homebrew/Other.zip-extracted';
  fs.file(`${old}/Game.exfat`, 900);
  fs.file(`${old}/Game-Update.exfat`, 300);
  fs.file(`${old}/readme.txt`, 10);
  fs.file(`${old}/.ps5-react-extraction`, 0, 'receipt');
  fs.file(`${installedOld}/Other.exfat`, 500);
  const job = (name, state, dir, names) => ({ id: `PPSA01234/${name}.zip`, gameId: 'PPSA01234', titleId: 'PPSA01234', title: name, release: image(`${name}.zip`),
    root: '/data', state, written: 1, total: 1, error: '', output: dir, publishTo: dir,
    artifact: { format: 'zip', directory: '/data/downloads/archives', destination: `${dir}/${names[0]}`, nextAction: 'shadowmount', images: names.map((item) => `${dir}/${item}`) },
    payload: names.map((item) => ({ path: `${dir}/${item}`, size: fs.stat(`${dir}/${item}`).size })) });
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [job('Game', 'downloaded', old, ['Game.exfat', 'Game-Update.exfat']), job('Other', 'installed', installedOld, ['Other.exfat'])] }));
  const queue = queueWith({ fs, downloads: engine(fs) });
  const [moved, kept] = queue.snapshot();
  assert.deepEqual(moved.artifact.images, ['/data/homebrew/Game.exfat', '/data/homebrew/Game-Update.exfat']);
  assert.equal(moved.artifact.destination, '/data/homebrew/Game.exfat');
  assert.deepEqual(moved.payload, [{ path: '/data/homebrew/Game.exfat', size: 900 }, { path: '/data/homebrew/Game-Update.exfat', size: 300 }]);
  assert.ok(!fs.exists(old), 'the folder is gone from homebrew/');
  assert.ok(fs.exists('/data/downloads/extracted/Game.zip-extras/readme.txt'), 'its notes are kept outside the scan');
  assert.equal(moved.extras, '/data/downloads/extracted/Game.zip-extras');
  assert.equal(kept.artifact.images[0], `${installedOld}/Other.exfat`, 'one ShadowMount installed from there stays');
  const saved = JSON.parse(fs.readFile('/data/app/JobeesLair/downloads.json'));
  assert.deepEqual(saved.jobs[0].artifact.images, moved.artifact.images, 'saved at once');
});

test('an app closed while images moved into homebrew/ puts them back, checks the extraction and places them again', async () => {
  const fs = memoryFs();
  const out = '/data/downloads/extracted/Game.zip';
  fs.file('/data/downloads/archives/Game.zip', 500);
  fs.file('/data/downloads/archives/Game.zip.complete', 0, 'receipt');
  fs.file(`${out}/Game-Update.exfat`, 300);
  fs.file('/data/homebrew/Game.exfat', 900);
  const info = fs.stat('/data');
  const artifact = DownloadFormats.artifact(image('Game.zip', 500), '/data');
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [{
    id: 'PPSA01234/Game.zip', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release: image('Game.zip', 500),
    root: '/data', rootIdentity: `${info.device}:${info.inode}`, artifact, downloadDestination: '/data/downloads/archives/Game.zip',
    output: out, placing: [{ from: `${out}/Game.exfat`, to: '/data/homebrew/Game.exfat' }, { from: `${out}/Game-Update.exfat`, to: '/data/homebrew/Game-Update.exfat' }],
    state: 'queued', written: 500, total: 500, error: '' }] }));
  const base = extractor(fs, { 'Game.exfat': 900, 'Game-Update.exfat': 300 });
  let putBack = null;
  const archives = { ...base, extract(options) { putBack ??= fs.exists(`${options.destination}/Game.exfat`); return base.extract(options); } };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, 'PPSA01234/Game.zip');
  assert.equal(putBack, true, 'the moved image went back before the extraction was checked');
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(job.artifact.images, ['/data/homebrew/Game.exfat', '/data/homebrew/Game-Update.exfat']);
  assert.equal(job.placing, undefined);
});

// An extractor whose game folder gets this param.json (and, optionally, files beside it).
function folderArchive(fs, { paramText = param(), files = { 'Game/eboot.bin': 50, 'Game/sce_module/libc.prx': 20 }, extras = {} } = {}) {
  const archives = extractor(fs, { ...files, 'Game/sce_sys/param.json': 0, ...extras });
  const original = archives.extract;
  archives.extract = (options) => {
    const t = original(options);
    return { ...t, done: t.done.then((r) => { fs.file(`${options.destination}/Game/sce_sys/param.json`, 0, paramText); return r; }) };
  };
  return archives;
}

test('an extracted game folder with an unreadable param.json fails its check', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs, { paramText: '{not json' }) });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /sce_sys\/param\.json cannot be read/);
  assert.ok(!fs.exists('/data/homebrew/Game.zip-app'));
});

// 0.5.1: Assassin's Creed Black Flag Resynced: "PPSA28183-app" beside "backport (4.xx to 11.xx)", which has an
// eboot.bin and a param.json of its own. The game is found; the backport is kept with the extras.
test('an archive with the game beside a backport folder installs the game, not the backport', async () => {
  const fs = memoryFs();
  const archives = folderArchive(fs, { extras: { 'backport (4.xx to 11.xx)/eboot.bin': 5, 'backport (4.xx to 11.xx)/sce_sys/param.json': 1 } });
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.7z', 500), '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.equal(job.artifact.destination, '/data/homebrew/Game.7z-app');
  assert.ok(fs.exists('/data/homebrew/Game.7z-app/eboot.bin'));
  assert.ok(!fs.exists('/data/homebrew/Game.7z-app/backport (4.xx to 11.xx)'), 'the backport is not part of the game');
});

test('a download left at "extracted" installs once its game folder can be found (Install on its card)', async () => {
  const fs = memoryFs();
  // Two game folders: which one is the game cannot be said, so the job stops at "extracted" (as Pre Release 1
  // left Black Flag, its game beside a backport folder). With the other one gone, Install finds the game.
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs, { extras: { 'Other/eboot.bin': 5, 'Other/sce_sys/param.json': 1 } }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'extracted', job.error);
  fs.removeTree(`${job.output}/Other`);
  await queue.installExtracted(job.id);
  const after = queue.snapshot().find((item) => item.id === job.id);
  assert.equal(after.artifact.nextAction, 'shadowmount');
  assert.equal(after.artifact.destination, '/data/homebrew/Game.zip-app');
  assert.ok(fs.exists('/data/homebrew/Game.zip-app/eboot.bin'));
});

test('a valid extracted game folder is checked and its payload recorded, with no warnings', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs) });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  assert.equal(job.artifact.destination, '/data/homebrew/Game.zip-app');
  assert.equal(job.payload[0].path, '/data/homebrew/Game.zip-app/eboot.bin');
  assert.deepEqual(job.warnings, []);
  assert.doesNotMatch(job.message, /Check before playing/);
});

test('a folder needing newer system software, or without sce_module, is handed off with a warning', async () => {
  const fs = memoryFs();
  const archives = folderArchive(fs, { paramText: param({ requiredSystemSoftwareVersion: '0x1300000000000000' }), files: { 'Game/eboot.bin': 50 } });
  const queue = queueWith({ fs, downloads: engine(fs), archives, firmware: () => '12.70' });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  assert.match(job.message, /^Check before playing: it needs system software 13\.00, and this console runs 12\.70, so it may need a backport; it has no sce_module folder/);
  assert.ok(fs.exists('/data/homebrew/Game.zip-app/eboot.bin'), 'a warning does not block the handoff');
});

test('a folder needing older system software than the console has no firmware warning', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs), firmware: () => '13.6' });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.deepEqual(job.warnings, []);
});

test("the archive's other files are kept as -extras outside homebrew, and deleted with the job", async () => {
  const fs = memoryFs();
  const archives = folderArchive(fs, { extras: { 'README - needs backport.txt': 30 } });
  const state = { images: [], games: {} };
  const queue = queueWith({ fs, downloads: engine(fs), archives, http: shadowMount(state) });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  const job = await settle(queue, id);
  const kept = '/data/downloads/extracted/Game.zip-extras';
  assert.equal(job.extras, kept);
  assert.ok(fs.exists(`${kept}/README - needs backport.txt`));
  assert.ok(!fs.exists(`${kept}/.ps5-react-extraction`), 'the extraction receipt is not kept');
  assert.match(job.message, /other files are kept in \/data\/downloads\/extracted\/Game\.zip-extras/);
  await queue.deleteFromDisk(id);
  assert.ok(!fs.exists(kept) && !fs.exists('/data/homebrew/Game.zip-app'));
});

test('an archive holding only the game folder leaves no -extras behind', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.extras, undefined);
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip') && !fs.exists('/data/downloads/extracted/Game.zip-extras'));
});

async function downloadedImage(state, files) {
  const fs = memoryFs();
  const http = shadowMount(state);
  const queue = queueWith({ fs, downloads: engine(fs), archives: files && extractor(fs, files), http });
  const id = queue.enqueue(game, files ? image('Game.zip', 500) : image('Game.exfat'), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  return { fs, http, queue, id };
}
// ShadowMount 1.7's record of an installed title at rest: its runtime is not mounted.
const atRest = (path, title = 'PPSA01234', fields = {}) => ({ title_id: title, path, runtime_path: path, source_type: 'image', installed: true, managed: true, mounted: false, source_available: true, ...fields });
const listed = (path, fields = {}) => ({ path, mount_point: '', complete: true, source_available: true, mapped: true, mounted: false, ...fields });

test('a title at rest (runtime not mounted) counts as installed', async () => {
  const state = { images: [], games: {} };
  const { queue, id } = await downloadedImage(state);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  assert.equal(await queue.syncInstalls(id), true);
  const job = queue.snapshot()[0];
  assert.equal(job.state, 'installed');
  assert.equal(job.installedTitleId, 'PPSA01234');
  assert.equal(job.error, '');
});

test('files ShadowMount cannot reach need attention, and a later check moves it on', async () => {
  const state = { images: [], games: {} };
  const { queue, id } = await downloadedImage(state);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat', 'PPSA01234', { source_available: false });
  assert.equal(await queue.syncInstalls(id), false);
  let job = queue.snapshot()[0];
  assert.equal(job.state, 'attention');
  assert.match(job.error, /cannot reach the files of PPSA01234/);
  state.games.PPSA01234.source_available = true;
  assert.equal(await queue.syncInstalls(id), true);
  job = queue.snapshot()[0];
  assert.equal(job.state, 'installed');
  assert.equal(job.error, '');
});

test('a title ShadowMount does not manage needs attention', async () => {
  const state = { images: [], games: {} };
  const { queue, id } = await downloadedImage(state);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat', 'PPSA01234', { managed: false });
  await queue.syncInstalls(id);
  assert.equal(queue.snapshot()[0].state, 'attention');
  assert.match(queue.snapshot()[0].error, /does not manage PPSA01234/);
});

test('an older ShadowMount that sends no source_available is not held to it', async () => {
  const state = { images: [], games: {} };
  const { queue, id } = await downloadedImage(state);
  const record = atRest('/data/homebrew/Game.exfat');
  delete record.source_available;
  state.games.PPSA01234 = record;
  assert.equal(await queue.syncInstalls(id), true);
});

test('a set counts as installed once every image is complete and registered, mapped through /api/v1/games', async () => {
  const state = { images: [], games: {} };
  const dir = '/data/homebrew';
  const { queue, id } = await downloadedImage(state, { 'Game.exfat': 900, 'Game-DLC.exfat': 300 });
  state.games.PPSA01234 = atRest(`${dir}/Game.exfat`);
  // The add-on is not scanned yet: waiting.
  state.images = [listed(`${dir}/Game.exfat`)];
  assert.equal(await queue.syncInstalls(id), false);
  let job = queue.snapshot()[0];
  assert.equal(job.state, 'downloaded');
  assert.match(job.message, /finish 1 more image of this set/);
  // Scanned but still being checked: waiting.
  state.images.push(listed(`${dir}/Game-DLC.exfat`, { complete: false, mapped: false }));
  assert.equal(await queue.syncInstalls(id), false);
  assert.equal(queue.snapshot()[0].state, 'downloaded');
  // Registered under its own title: installed, with both titles.
  state.images[1] = listed(`${dir}/Game-DLC.exfat`);
  state.games.PPSA05678 = atRest(`${dir}/Game-DLC.exfat`, 'PPSA05678');
  assert.equal(await queue.syncInstalls(id), true);
  job = queue.snapshot()[0];
  assert.equal(job.state, 'installed');
  assert.deepEqual(job.installedTitles, ['PPSA01234', 'PPSA05678']);
});

test("an image of a set ShadowMount cannot reach needs attention; one it skipped (shared title ID) does not", async () => {
  const state = { images: [], games: {} };
  const dir = '/data/homebrew';
  const { queue, id } = await downloadedImage(state, { 'Game.exfat': 900, 'Game-Update.exfat': 300 });
  state.games.PPSA01234 = atRest(`${dir}/Game.exfat`);
  state.images = [listed(`${dir}/Game.exfat`), listed(`${dir}/Game-Update.exfat`, { source_available: false })];
  await queue.syncInstalls(id);
  assert.equal(queue.snapshot()[0].state, 'attention');
  assert.match(queue.snapshot()[0].error, /cannot reach Game-Update\.exfat/);
  // Reachable, scanned, but no title registered from it: ShadowMount keeps one source per title ID.
  state.images[1] = listed(`${dir}/Game-Update.exfat`);
  assert.equal(await queue.syncInstalls(id), true);
  const job = queue.snapshot()[0];
  assert.equal(job.state, 'installed');
  assert.match(job.message, /did not register Game-Update\.exfat: it keeps one source per title ID/);
});

test('without list_games a set is checked by its first title only', async () => {
  const state = { images: [], games: {}, capabilities: ['game_info'] };
  const dir = '/data/homebrew';
  const { http, queue, id } = await downloadedImage(state, { 'Game.exfat': 900, 'Game-Update.exfat': 300 });
  state.games.PPSA01234 = atRest(`${dir}/Game.exfat`);
  assert.equal(await queue.syncInstalls(id), true);
  assert.ok(!http.calls.includes('games'));
});

test('a payload that changed after its check is never marked installed', async () => {
  const state = { images: [], games: {} };
  const { fs, queue, id } = await downloadedImage(state);
  fs.file('/data/homebrew/Game.exfat', 10);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  assert.equal(await queue.syncInstalls(id), false);
  const job = queue.snapshot()[0];
  assert.equal(job.state, 'downloaded');
  assert.match(job.error, /Game\.exfat is now 10 bytes, it was 1000 when checked/);
});

test('a queue saved with the earlier "unmounted" state is checked again', async () => {
  const fs = memoryFs();
  const artifact = DownloadFormats.artifact(image('Game.exfat'), '/data');
  fs.file('/data/homebrew/Game.exfat', 1000);
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [{
    id: 'PPSA01234/Game.exfat', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release: image('Game.exfat'), root: '/data',
    artifact, state: 'unmounted', error: 'PPSA01234 is installed but not mounted', message: 'x', written: 1000, total: 1000 }] }));
  const state = { images: [], games: { PPSA01234: atRest('/data/homebrew/Game.exfat') } };
  const queue = queueWith({ fs, downloads: engine(fs), http: shadowMount(state) });
  assert.equal(queue.snapshot()[0].state, 'downloaded');
  assert.equal(queue.snapshot()[0].error, '');
  assert.equal(await queue.syncInstalls(), true);
  assert.equal(queue.snapshot()[0].state, 'installed');
});

// 0.5.1 Pre Release 2: installed folder games are opened to everyone when the queue loads; an installed image's
// destination is a file, and asking the console for a path under a file throws ("Not a directory"), which the
// first build of this did and so lost the whole queue.
test('loading the queue opens installed folder games once and survives installed images', () => {
  const fs = memoryFs();
  const strict = (fn) => (p) => {
    let at = '';
    for (const part of p.split('/').filter(Boolean).slice(0, -1)) {
      at += `/${part}`;
      const node = fs.nodes.get(at);
      if (node && !node.dir) throw new Error(`fs.stat ${p}: Not a directory`);
    }
    return fn(p);
  };
  fs.stat = strict(fs.stat.bind(fs));
  fs.exists = strict(fs.exists);
  const opened = [];
  fs.chmod = (p, mode) => opened.push(`${p} ${mode.toString(8)}`);
  fs.file('/data/homebrew/Game.ffpfsc', 1000);
  fs.file('/data/homebrew/Dump-app/eboot.bin', 10);
  fs.file('/data/homebrew/Dump-app/sce_module/libc.prx', 10);
  const job = (id, release, destination, extra = {}) => ({
    id, gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release, root: '/data', state: 'installed', error: '', message: '', written: 1000, total: 1000,
    artifact: { ...DownloadFormats.artifact(release, '/data'), destination, nextAction: 'shadowmount' }, ...extra,
  });
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [
    job('PPSA01234/Game.ffpfsc', image('Game.ffpfsc'), '/data/homebrew/Game.ffpfsc'),
    job('PPSA01234/Dump', image('Dump.rar'), '/data/homebrew/Dump-app'),
    job('PPSA01234/Done', image('Done.rar'), '/data/homebrew/Done-app', { opened: true }),
  ] }));
  const queue = queueWith({ fs, downloads: engine(fs) });
  assert.equal(queue.snapshot().length, 3, 'the queue loaded');
  assert.deepEqual(opened.sort(), ['/data/homebrew/Dump-app 777', '/data/homebrew/Dump-app/eboot.bin 777', '/data/homebrew/Dump-app/sce_module 777', '/data/homebrew/Dump-app/sce_module/libc.prx 777']);
  assert.equal(queue.snapshot().find((item) => item.id === 'PPSA01234/Dump').opened, true, 'remembered, so it is not walked again');
});

test('a split set with a volume cut short fails and deletes that volume', async () => {
  const fs = memoryFs();
  const release = { id: 'set', provider: 'host', filename: 'Game', parts: [1, 2].map((number) => ({ number, sources: [{ url: `https://example.com/Game.part${number}.rar`, sizeBytes: 100 }] })) };
  const queue = queueWith({ fs, downloads: engine(fs, { 'part-2.bin': 40 }), archives: extractor(fs, { 'Game.exfat': 150 }) });
  const id = queue.enqueue(game, release, '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /Part 2 of 2: part-2\.bin holds 40 of 100 bytes/);
  assert.ok(fs.exists('/data/downloads/sets/Game/part-1.bin'));
  assert.ok(!fs.exists('/data/downloads/sets/Game/part-2.bin'));
  assert.equal(job.parts[1].completed, false);
});

test('a complete split set extracts and tracks its image', async () => {
  const fs = memoryFs();
  const release = { id: 'set', provider: 'host', filename: 'Game', parts: [1, 2].map((number) => ({ number, sources: [{ url: `https://example.com/Game.part${number}.rar`, sizeBytes: 100 }] })) };
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'Game.exfat': 150 }) });
  const id = queue.enqueue(game, release, '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(job.artifact.images, ['/data/homebrew/Game.exfat']);
});

test('a set whose first part is a whole image is that image: placed in homebrew/, the other parts never downloaded (0.5.4)', async () => {
  const fs = memoryFs();
  // As DREDGE's "exFAT v01.000 Base - Vikingfile part 1 / part 2": two copies of PPSA09076.exfat, numbered as parts.
  const release = { id: 'set', provider: 'VikingFile', filename: 'Game', label: 'exFAT v01.000 Base', parts: [1, 2].map((number) => ({ number, sources: [{ url: `https://example.com/copy${number}`, sizeBytes: 900 }] })) };
  const downloads = engine(fs);
  const archives = { ...extractor(fs, {}), inspect: ([p]) => ({ kind: /part-1\.bin(\.part)?$/.test(p) ? 'exfat' : null }) };
  const queue = queueWith({ fs, downloads, archives });
  const job = await settle(queue, queue.enqueue(game, release, '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(job.artifact.images, ['/data/homebrew/PPSA01234.exfat']);
  assert.deepEqual(job.payload, [{ path: '/data/homebrew/PPSA01234.exfat', size: 900 }]);
  assert.deepEqual(downloads.requests.map((request) => request.url), ['https://example.com/copy1'], 'part 2 is never downloaded');
  assert.ok(!fs.exists('/data/downloads/sets/Game'), 'the set folder goes');
});

test('a leftover staged image blocks a new download of the same name', () => {
  const fs = memoryFs();
  fs.file('/data/downloads/images/Game.exfat', 1000);
  const queue = queueWith({ fs, downloads: engine(fs) });
  assert.throws(() => queue.enqueue(game, image('Game.exfat'), '/data'), /Destination already exists/);
});

test('a partial an older build started in homebrew keeps downloading in place', async () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/Game.exfat.part', 400);
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat'), '/data'));
  assert.equal(downloads.requests[0].destination, '/data/homebrew/Game.exfat');
  assert.equal(job.state, 'downloaded', job.error);
});

test('an image published before the queue was saved is picked up in place, not downloaded again', async () => {
  const fs = memoryFs();
  const artifact = DownloadFormats.artifact(image('Game.exfat'), '/data');
  fs.file('/data/homebrew/Game.exfat', 1000);
  fs.file('/data/homebrew/Game.exfat.complete', 0, 'receipt');
  const info = fs.stat('/data');
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [{
    id: 'PPSA01234/Game.exfat', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release: image('Game.exfat'),
    root: '/data', rootIdentity: `${info.device}:${info.inode}`, artifact, downloadDestination: '/data/downloads/images/Game.exfat',
    state: 'queued', written: 1000, total: 1000, error: '' }] }));
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads });
  const job = await settle(queue, 'PPSA01234/Game.exfat');
  assert.equal(downloads.requests[0].destination, '/data/homebrew/Game.exfat');
  assert.equal(job.state, 'downloaded', job.error);
});

test('deleting a set also uninstalls its add-on title', async () => {
  const state = { images: [], games: {} };
  const dir = '/data/homebrew';
  const { fs, http, queue, id } = await downloadedImage(state, { 'Game.exfat': 900, 'Game-DLC.exfat': 300 });
  state.images = [listed(`${dir}/Game.exfat`), listed(`${dir}/Game-DLC.exfat`)];
  state.games.PPSA01234 = atRest(`${dir}/Game.exfat`);
  state.games.PPSA05678 = atRest(`${dir}/Game-DLC.exfat`, 'PPSA05678');
  assert.equal(await queue.syncInstalls(id), true);
  await queue.deleteFromDisk(id);
  assert.deepEqual(http.calls.filter((route) => route === 'games/uninstall').length, 2);
  assert.ok(!fs.exists(`${dir}/Game.exfat`) && !fs.exists(`${dir}/Game-DLC.exfat`));
  assert.ok(fs.exists(dir), 'homebrew/ itself stays');
  assert.equal(queue.snapshot().length, 0);
});

// "Why won't it start?", on excerpts of a real ShadowMount+ 1.7 log from this console.
const fixture = (name) => readFileSync(new URL(`./fixtures/fixture-${name}.log`, import.meta.url), 'utf8');

test('diagnosis: a launch whose sandbox was built but whose game never started', () => {
  const result = diagnoseLaunch({ title: 'PPSA24588', debug: fixture('notstarted'), kernel: '', version: '1.7-beta5fix1' });
  assert.equal(result.verdict.key, 'notStarted');
  assert.match(result.verdict.text, /never started: the console refused to run its eboot\.bin or one of its modules/);
  assert.equal(result.launches, 1);
  assert.ok(result.lines.some((line) => line.includes('sandbox ready handled: PPSA24588')));
  assert.ok(!result.lines.some((line) => line.includes('PPSA15573')), "another title's lines are left out");
});

test('diagnosis: a game that started and ran', () => {
  const result = diagnoseLaunch({ title: 'PPSA99058', debug: fixture('started'), kernel: null });
  assert.equal(result.verdict.key, 'ran');
  assert.equal(result.kernelRead, false);
});

test('diagnosis: a game that started and then hit a module-load error', () => {
  const debug = `${fixture('started')}\n[01:40:14]   [MDBG] module load error: PPSA99058 pid=102 libSceAmpr.sprx (0x80020002)\n`;
  const result = diagnoseLaunch({ title: 'PPSA99058', debug, kernel: '' });
  assert.equal(result.verdict.key, 'crashed');
  assert.match(result.verdict.text, /started, then failed: \[MDBG\] module load error: PPSA99058 pid=102 libSceAmpr\.sprx/);
});

test('diagnosis: a game that froze and was closed when the console paused it says so in plain words', () => {
  const result = diagnoseLaunch({ title: 'PPSA32236', debug: fixture('froze'), kernel: '' });
  assert.equal(result.verdict.key, 'crashed', 'still counted as a crash, for Fix it and the players\' numbers');
  assert.match(result.verdict.text, /GPU_FAULT_SUSPENDPOINT_TIMEOUT_IN_SUSPEND_ASYNC/);
  assert.equal(result.froze, true);
  const other = `${fixture('started')}\n[01:40:14]   [MDBG] module load error: PPSA99058 pid=102 libSceAmpr.sprx (0x80020002)\n`;
  assert.equal(diagnoseLaunch({ title: 'PPSA99058', debug: other, kernel: '' }).froze, false, 'another crash is not a freeze');
  assert.equal(diagnoseLaunch({ title: 'PPSA99058', debug: fixture('started'), kernel: '' }).froze, false);
  assert.equal(diagnoseLaunch({ title: 'PPSA00001', debug: fixture('froze'), kernel: '' }).froze, false, 'no launch of it, nothing to say');
});

test('diagnosis: a title ShadowMount could not register', () => {
  const result = diagnoseLaunch({ title: 'PPSA15573', debug: fixture('register'), kernel: '' });
  assert.equal(result.verdict.key, 'notRegistered');
});

test('diagnosis: nothing in the log', () => {
  assert.equal(diagnoseLaunch({ title: 'PPSA00001', debug: fixture('started'), kernel: '' }).verdict.key, 'noLog');
});

test('diagnose() reads both logs through the API and keeps the kernel lines about the title or its modules', async () => {
  const state = { images: [], games: {}, debugLog: fixture('notstarted'), kernelLog: 'boot\n[PPSA24588] failed to load eboot.bin: 0x80020002\nunrelated line\nload sce_module/libc.prx\n' };
  const { queue, id, http } = await downloadedImage(state);
  const result = await queue.diagnose(id);
  assert.ok(http.calls.includes('debug-log') && http.calls.includes('kernel-log'));
  assert.equal(result.verdict.key, 'noLog', 'the job is PPSA01234, not the fixture title');
  assert.deepEqual(result.kernel, ['load sce_module/libc.prx'], "a loader line naming another title is not this one's");
  const other = diagnoseLaunch({ title: 'PPSA24588', debug: state.debugLog, kernel: state.kernelLog });
  assert.deepEqual(other.kernel, ['[PPSA24588] failed to load eboot.bin: 0x80020002', 'load sce_module/libc.prx']);
});

test('diagnose() without a kernel-log capability reads only the debug log', async () => {
  const state = { images: [], games: {}, debugLog: '', capabilities: ['read_debug_log'] };
  const { queue, id, http } = await downloadedImage(state);
  const result = await queue.diagnose(id);
  assert.ok(!http.calls.includes('kernel-log'));
  assert.equal(result.kernelRead, false);
});

// ---- 0.5.2: Fix it ----
const { fixNeeded, fixStateText, fixText } = await load('app/game/fix-text.js');
const keys = (key) => key;
// PPSA01234 launched at `time`: its sandbox built and no game process (the real PPSA24588 launch).
const neverStarted = (time = '23:53:12') => fixture('notstarted').replaceAll('PPSA24588', 'PPSA01234').replaceAll('[23:53:12]', `[${time}]`);
// PPSA01234 launched at `time` with its own fakelib mounted (the real PPSA02530 launch): it ran, or then crashed.
const fakelibRan = (time = '01:37:35') => fixture('fakelib').replaceAll('PPSA02530', 'PPSA01234').replaceAll('[01:37:35]', `[${time}]`);
const fakelibCrash = (time) => `${fakelibRan(time)}\n[01:37:40]   [MDBG] game crashed: PPSA01234 pid=246 signal 11\n`;
// An installed PPSA01234: a folder game (or an image) asking for system software `requires`, on a 13.60 console.
function fixWorld({ folder = true, requires = '0x1300000000000000', backport = false, debugLog = '', onLaunch } = {}) {
  const fs = memoryFs();
  const opened = [];
  fs.chmod = (p) => opened.push(p);
  const destination = folder ? '/data/homebrew/PPSA01234-app' : '/data/homebrew/Game.exfat';
  if (folder) {
    fs.file(`${destination}/eboot.bin`, 10);
    fs.file(`${destination}/sce_module/libc.prx`, 10);
  } else fs.file(destination, 1000);
  fs.file(folder ? `${destination}/sce_sys/param.json` : '/user/app/PPSA01234/sce_sys/param.json', 0, param({ requiredSystemSoftwareVersion: requires }));
  if (backport) fs.file('/data/homebrew/backports/PPSA01234/eboot.bin', 10);
  const release = image(folder ? 'Game.rar' : 'Game.exfat');
  const job = { id: 'PPSA01234/r', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release, root: '/data', state: 'installed', error: '', message: '', written: 1000, total: 1000, opened: true, artifact: { ...DownloadFormats.artifact(release, '/data'), destination, nextAction: 'shadowmount' } };
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [job] }));
  const state = { images: [], games: { PPSA01234: { title_id: 'PPSA01234', path: destination, fakelib_mode: 'full', fakelib_mode_override: 'default', can_toggle_fakelib: true } }, debugLog };
  const queue = queueWith({ fs, downloads: engine(fs), http: shadowMount(state), firmware: () => '13.60', onLaunch });
  return { fs, opened, state, queue, id: job.id };
}

test('Fix it: a game not started yet is told to start it first, and nothing changes', async () => {
  const { queue, id, opened, state } = fixWorld();
  const result = await queue.fixIt(id);
  assert.equal(result.step, 'notLaunched');
  assert.equal(queue.fixState('PPSA01234'), 'notLaunched');
  assert.deepEqual([opened.length, state.fakelibs], [0, undefined]);
  assert.equal(fixText(keys, result, 'X').text, 'fix.notLaunched');
  assert.equal(fixNeeded('notLaunched'), false, 'so no Fix it button shows');
});

test('Fix it: a game that started fine last time does not need fixing', async () => {
  const { queue, id, opened, state } = fixWorld({ debugLog: fakelibRan() });
  assert.equal((await queue.fixIt(id)).step, 'fine');
  assert.equal(queue.fixState('PPSA01234'), 'fine');
  assert.deepEqual([opened.length, state.fakelibs], [0, undefined]);
  assert.equal(fixStateText(keys, 'fine', 'X'), 'fix.fine');
});

test('Fix it: opens a game folder and its backport, turns its own fakelibs off, then waits for a launch, then tries once more', async () => {
  const { opened, state, queue, id } = fixWorld({ backport: true, debugLog: fakelibCrash() });
  assert.equal(queue.fixState('PPSA01234'), 'notLaunched', 'nothing known before the log is read');
  const first = await queue.fixIt(id);
  assert.deepEqual([first.step, first.fakelib], ['applied', 'off']);
  for (const path of ['/data/homebrew/PPSA01234-app/eboot.bin', '/data/homebrew/PPSA01234-app/sce_module/libc.prx', '/data/homebrew/backports/PPSA01234/eboot.bin']) assert.ok(opened.includes(path), path);
  assert.equal(first.opened, opened.length);
  assert.deepEqual(state.fakelibs, ['disabled']);
  assert.equal(fixText(keys, first, 'X').text, 'fix.appliedBoth');
  const job = queue.snapshot()[0];
  assert.equal(readinessText(readinessOf(job)), "Won't start · Start it to try the fix");
  // Pressed again before the game was started: it says so and changes nothing.
  assert.equal((await queue.fixIt(id)).step, 'waiting');
  assert.deepEqual(state.fakelibs, ['disabled']);
  // Started, and it still crashed: fakelibs go back on, the files stay open.
  state.debugLog = fakelibCrash('02:10:00');
  assert.equal(queue.fixState('PPSA01234'), 'waiting', 'the queue has not read the newer launch yet');
  assert.equal((await queue.fixIt(id)).step, 'restored');
  assert.deepEqual(state.fakelibs, ['disabled', 'default']);
  assert.equal((await queue.fixIt(id)).step, 'waiting');
  // And once more: nothing left to try.
  state.debugLog = fakelibCrash('02:20:00');
  assert.equal((await queue.fixIt(id)).step, 'none');
  assert.deepEqual(state.fakelibs, ['disabled', 'default']);
});

test('Fix it: fakelibs stay on for a game that asks for newer firmware; an image it can change nothing on says so', async () => {
  const newer = fixWorld({ requires: '0x1370000000000000', debugLog: fakelibCrash() });
  const opened = await newer.queue.fixIt(newer.id);
  assert.deepEqual([opened.step, opened.fakelib, newer.state.fakelibs], ['applied', null, undefined], 'its files opened, its fakelibs left on');
  const image2 = fixWorld({ folder: false, requires: '0x1370000000000000', debugLog: fakelibCrash() });
  assert.equal((await image2.queue.fixIt(image2.id)).step, 'none');
  assert.equal(image2.queue.fixState('PPSA01234'), 'none', 'and it keeps saying so until the game is started again');
  assert.equal(image2.opened.length, 0, 'an image has no files to open');
  const own = fixWorld({ folder: false, debugLog: fakelibCrash() });
  const off = await own.queue.fixIt(own.id);
  assert.deepEqual([off.step, off.opened, off.fakelib, own.state.fakelibs], ['applied', 0, 'off', ['disabled']]);
  assert.equal(fixText(keys, off, 'X').text, 'fix.appliedFakelib');
});

test('Fix it: a launch ShadowMount could not prepare is not something it can change', async () => {
  const { queue, id, opened } = fixWorld({ debugLog: '[10:00:00]   [SHELLCORE] launch mount ready: PPSA01234\n[10:00:01]   [LINK] runtime layers released: PPSA01234\n' });
  const result = await queue.fixIt(id);
  assert.deepEqual([result.step, result.verdict.key], ['none', 'mountFailed']);
  assert.equal(opened.length, 0);
  assert.deepEqual(fixText(keys, result, 'X'), { text: 'fix.none', bad: true });
});

test('Fix it: a launch that plays afterwards ends its rounds and keeps what it changed', async () => {
  const { state, queue, id } = fixWorld({ debugLog: fakelibCrash() });
  await queue.fixIt(id);
  state.debugLog = fakelibRan('03:00:00');
  await queue.refreshLaunches();
  assert.equal(queue.snapshot()[0].fixIt, null);
  assert.equal(queue.fixState('PPSA01234'), 'fine');
  assert.equal(readinessOf(queue.snapshot()[0]).stage, 'played');
  assert.deepEqual(state.fakelibs, ['disabled'], 'fakelibs stay off: that is what made it start');
});

test('Fix it works on a Homebrew app or a game copied by hand, by its title ID, and its tile offers it', async () => {
  const { fs, opened, state, queue } = fixWorld({ debugLog: neverStarted().replaceAll('PPSA01234', 'PPSA50011') });
  fs.file('/data/homebrew/PPSA50011/eboot.bin', 10);
  fs.file('/data/homebrew/PPSA50011/saves/profile', 5);
  state.games.PPSA50011 = { title_id: 'PPSA50011', fakelib_mode: 'full', can_toggle_fakelib: true };
  const result = await queue.fixTitle({ title: 'PPSA50011', folders: ['/data/homebrew/PPSA50011'], root: '/data' });
  assert.deepEqual([result.step, result.fakelib], ['applied', null], 'it loaded no fakelib of its own');
  assert.ok(opened.includes('/data/homebrew/PPSA50011/eboot.bin'));
  assert.deepEqual([queue.titleLaunch('PPSA50011').launch.outcome, queue.titleLaunch('PPSA50011').fixIt.round], ['wontStart', 1]);
  const file = { kind: 'images', path: '/data/homebrew/PPSA50011', root: '/data', installed: true, titleId: 'PPSA50011', name: 'PPSA50011', size: 1 };
  const [entry] = shelfEntries({ jobs: [], files: [file], gameOf: () => undefined, titleLaunch: (title) => queue.titleLaunch(title) });
  assert.deepEqual([entry.ready.stage, entry.ready.note, entry.action.name], ['wontStart', 'ready.note.fixWaiting', 'fixIt']);
  const [unknown] = shelfEntries({ jobs: [], files: [file], gameOf: () => undefined });
  assert.equal(unknown.ready.stage, 'installed', 'without launches it is simply installed, as before');
});

// ---- 0.1.1 beta 1: readiness ladder, launches, backports, source rows, firmware, versions ----

test('readiness: every queue state lands on one of the five stages', () => {
  const at = (state, extra = {}) => readinessOf({ state, artifact: { nextAction: 'shadowmount' }, ...extra });
  for (const state of ['queued', 'resolving', 'connecting', 'downloading', 'pausing', 'paused', 'failed', 'awaiting-browser']) assert.equal(at(state).stage, 'downloading', state);
  for (const state of ['verifying', 'extracting', 'installing', 'downloaded', 'installer-required', 'extraction-required', 'extracted', 'file-downloaded', 'removing']) assert.equal(at(state).stage, 'preparing', state);
  assert.equal(at('installed').stage, 'installed');
  assert.equal(readinessText(at('installed')), 'Installed · Not played yet');
  assert.equal(at('installed', { launch: { outcome: 'played' } }).stage, 'played');
  const wont = at('installed', { launch: { outcome: 'wontStart' } });
  assert.deepEqual([wont.stage, wont.tone, wont.action], ['wontStart', 'bad', 'seeWhy']);
  assert.equal(readinessText(wont), "Won't start · It did not start last time");
  assert.deepEqual([at('attention').stage, at('attention').action], ['wontStart', 'checkAgain']);
  assert.equal(at('failed').tone, 'bad', 'a stopped download is red');
  assert.equal(at('paused').tone, 'accent', 'a paused one is not');
  assert.equal(at('installed', { role: 'backport' }).note, 'ready.note.backport');
});

test("readiness: a card speaks for the game's own job, and for what needs the gamer most", () => {
  const job = (state, extra = {}) => ({ state, artifact: { nextAction: 'shadowmount' }, ...extra });
  assert.equal(cardReadiness([job('installed', { role: 'backport' }), job('downloading')]).stage, 'downloading');
  assert.equal(cardReadiness([job('downloading', { role: 'backport' }), job('installed', { launch: { outcome: 'played' } })]).stage, 'played');
  assert.equal(cardReadiness([job('installed'), job('installed', { launch: { outcome: 'wontStart' } })]).stage, 'wontStart');
  assert.equal(cardReadiness([]), null);
});

test('launch outcomes: the real PPSA24588 launch is "wontStart", a launch that started is "played"', () => {
  const plain = (outcomes) => Object.fromEntries(Object.entries(outcomes).map(([title, { outcome, verdict }]) => [title, { outcome, verdict }]));
  assert.deepEqual(plain(launchOutcomes(fixture('notstarted'))), { PPSA24588: { outcome: 'wontStart', verdict: 'notStarted' } });
  assert.deepEqual(plain(launchOutcomes(fixture('started'))), { PPSA99058: { outcome: 'played', verdict: 'ran' } });
  assert.match(launchOutcomes(fixture('notstarted')).PPSA24588.mark, /launch mount ready: PPSA24588/, 'each outcome is marked with its launch');
  assert.deepEqual(launchOutcomes(''), {});
});

test("the queue learns launches from ShadowMount's log, shows them on installed jobs, and keeps them", async () => {
  const state = { images: [], games: {}, debugLog: '' };
  const { fs, queue, id } = await downloadedImage(state);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  await queue.syncInstalls(id);
  assert.equal(queue.snapshot()[0].launch, null, 'no launch logged yet');
  state.debugLog = fixture('notstarted').replaceAll('PPSA24588', 'PPSA01234');
  assert.equal(await queue.refreshLaunches(), true);
  assert.deepEqual([queue.snapshot()[0].launch.outcome, readinessOf(queue.snapshot()[0]).stage], ['wontStart', 'wontStart']);
  // The log rotates away; what was learned stays (launches.json beside the queue).
  state.debugLog = '';
  assert.equal(await queue.refreshLaunches(), false);
  assert.equal(queue.snapshot()[0].launch.outcome, 'wontStart');
  assert.equal(JSON.parse(fs.readFile('/data/app/JobeesLair/launches.json')).titles.PPSA01234.verdict, 'notStarted');
  // A later launch that started turns it to Played.
  state.debugLog = fixture('started').replaceAll('PPSA99058', 'PPSA01234');
  await queue.refreshLaunches();
  assert.equal(readinessOf(queue.snapshot()[0]).stage, 'played');
});

// 0.5.4: each launch learned goes to the players' numbers (state/online.js launched), with how the game is installed.
test('each launch learned is told once, with how the game is installed; the history gives every one', async () => {
  const told = [];
  const fs = memoryFs();
  const state = { images: [], games: {}, debugLog: '' };
  const queue = queueWith({ fs, downloads: engine(fs), http: shadowMount(state), onLaunch: (title, report) => told.push([title, report]) });
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  assert.equal((await settle(queue, id)).state, 'downloaded');
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  await queue.syncInstalls(id);
  state.debugLog = fixture('notstarted').replaceAll('PPSA24588', 'PPSA01234');
  await queue.refreshLaunches();
  await queue.refreshLaunches();
  assert.deepEqual(told, [['PPSA01234', { outcome: 'wontStart', verdict: 'notStarted', format: 'exfat', fixed: false, backport: false }]], 'the same launch once');
  state.debugLog = fixture('started').replaceAll('PPSA99058', 'PPSA01234');
  await queue.refreshLaunches();
  assert.deepEqual(told[1], ['PPSA01234', { outcome: 'played', verdict: 'ran', format: 'exfat', fixed: false, backport: false }]);
  assert.deepEqual(queue.launchHistory(), [{ title: 'PPSA01234', outcome: 'played', verdict: 'ran', format: 'exfat', fixed: false, backport: false }]);
});

test('a launch after Fix it changed something says so, and a game folder is a folder', async () => {
  const told = [];
  const { state, queue, id } = fixWorld({ debugLog: fakelibCrash(), onLaunch: (title, report) => told.push(report) });
  assert.equal((await queue.fixIt(id)).step, 'applied');
  state.debugLog = fakelibRan('02:10:00');
  await queue.refreshLaunches();
  assert.deepEqual(told.map((report) => [report.outcome, report.verdict, report.format, report.fixed]), [['wontStart', 'crashed', 'folder', false], ['played', 'ran', 'folder', true]]);
  assert.equal(queue.launchHistory()[0].fixed, false, "once it played, Fix it's rounds are over");
});

// A backport archive: a folder named for the title, which carries an eboot.bin and a param.json too.
function backportArchive(fs, files = { 'PPSA01234/eboot.bin': 40, 'PPSA01234/sce_sys/param.json': 0, 'PPSA01234/fakelib/libSceAmpr.sprx': 10, 'README.txt': 5 }) {
  return extractor(fs, files);
}
const backportRelease = (name = 'Game-Backport.zip') => ({ ...image(name, 500), label: 'USA Backport (v01.10) - Direct' });

test('a backport goes to homebrew/backports/<TITLE_ID>/, never where games are scanned', async () => {
  const fs = memoryFs();
  const opened = [];
  fs.chmod = (p, mode) => opened.push(`${p} ${mode.toString(8)}`);
  const queue = queueWith({ fs, downloads: engine(fs), archives: backportArchive(fs) });
  const job = await settle(queue, queue.enqueue(game, backportRelease(), '/data'));
  assert.equal(job.role, 'backport');
  assert.equal(job.state, 'installed', job.error);
  assert.equal(job.artifact.nextAction, 'backport');
  assert.equal(job.artifact.destination, '/data/homebrew/backports/PPSA01234');
  assert.ok(fs.exists('/data/homebrew/backports/PPSA01234/fakelib/libSceAmpr.sprx'));
  // 0.5.2: its files opened to everyone, as a game folder's are: ShadowMount lays them over the game.
  for (const path of ['eboot.bin', 'fakelib/libSceAmpr.sprx', 'fakelib']) assert.ok(opened.includes(`/data/homebrew/backports/PPSA01234/${path} 777`), path);
  assert.equal(job.opened, true);
  assert.ok(!fs.exists('/data/homebrew/Game-Backport.zip-app'), 'not registered as a second copy of the game');
  assert.ok(fs.exists('/data/downloads/extracted/Game-Backport.zip-extras/README.txt'), "the archive's notes are kept");
  assert.match(job.message, /Backport for PPSA01234 is in place/);
  assert.equal(readinessOf(job).stage, 'installed');
  await queue.deleteFromDisk(job.id);
  assert.ok(!fs.exists('/data/homebrew/backports/PPSA01234'));
});

test('a backport archive with its files at the top goes to backports/<TITLE_ID>/ as a whole', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: backportArchive(fs, { 'eboot.bin': 40, 'sce_module/libc.prx': 10 }) });
  const job = await settle(queue, queue.enqueue(game, backportRelease(), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.ok(fs.exists('/data/homebrew/backports/PPSA01234/eboot.bin') && fs.exists('/data/homebrew/backports/PPSA01234/sce_module/libc.prx'));
  assert.ok(!fs.exists('/data/homebrew/backports/PPSA01234/.ps5-react-extraction'));
});

test('a backport already in place is not overwritten', async () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/backports/PPSA01234/old.sprx', 10);
  const queue = queueWith({ fs, downloads: engine(fs), archives: backportArchive(fs) });
  const job = await settle(queue, queue.enqueue(game, backportRelease(), '/data'));
  assert.equal(job.state, 'failed');
  assert.match(job.error, /already in \/data\/homebrew\/backports\/PPSA01234/);
  assert.ok(fs.exists('/data/homebrew/backports/PPSA01234/old.sprx'));
});

test('a backport that is a disk image stays out of homebrew', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs) });
  const job = await settle(queue, queue.enqueue(game, { ...image('Game-Backport.exfat'), label: 'Backport' }, '/data'));
  assert.equal(job.state, 'file-downloaded');
  assert.ok(!fs.exists('/data/homebrew/Game-Backport.exfat'));
  assert.match(job.message, /disk image/);
});

test('source rows lead with what the gamer gets: format, region, version', () => {
  const row = describeSource({ provider: 'VikingFile', format: 'exfat', label: 'USA Base (v01.10) - VikingFile', sizeBytes: 22e9 });
  // 1.0.2: the region in the player's own words (release-kind.js regionOf, region.*).
  assert.equal(row.name, 'Disk image · US v1.10');
  assert.match(row.detail, /^VikingFile/);
  assert.equal(row.host, 'VikingFile');
  assert.equal(describeSource({ provider: '1fichier.com', format: 'binary', label: 'EUR Base (v01.28) - Direct' }).name, 'Format unknown until downloaded · Europe v1.28');
  assert.equal(describeSource({ provider: 'MediaFire', format: 'rar', label: 'Backport (v01.00)', version: '01.02' }).name, 'Archive · v1.2');
  assert.match(describeSource({ provider: 'MediaFire', format: 'rar', label: 'USA Backport' }).detail, /Backport/);
});

test('disk images are recommended over archives and unknown formats; backports get their own section', () => {
  const releases = [
    { id: 'a', provider: 'gofile.io', format: 'binary', label: 'USA Base', url: 'https://gofile.io/d/x', health: 'ok' },
    { id: 'b', provider: 'gofile.io', format: 'rar', label: 'USA Base', url: 'https://gofile.io/d/y', health: 'ok' },
    { id: 'c', provider: 'gofile.io', format: 'ffpfsc', label: 'USA Base', url: 'https://gofile.io/d/z', health: 'ok' },
    { id: 'd', provider: 'gofile.io', format: 'exfat', label: 'USA Backport', url: 'https://gofile.io/d/w', health: 'ok' },
  ];
  assert.equal(releases[preferredRelease(releases)].id, 'c');
  const sections = sourceSections(releases);
  assert.deepEqual(sections.find((section) => section.group === 'backport').items.map(({ release }) => release.id), ['d']);
  assert.ok(!sections.filter((section) => section.group !== 'backport').some(({ items }) => items.some(({ release }) => release.id === 'd')));
});

test("backport tag: the game's required system software against the console's", () => {
  const fs = memoryFs();
  fs.file('/user/app/PPSA24588/sce_sys/param.json', 0, param({ titleId: 'PPSA24588', requiredSystemSoftwareVersion: '0x1270000000000000' }));
  const advice = (firmware, titleId = 'PPSA24588', jobs = []) => backportAdvice({ fs, titleId, firmware, jobs });
  assert.deepEqual([advice('13.60').key, advice('13.60').text], ['notNeeded', 'Not needed on your console: the game needs system software 12.70, and you have 13.60.']);
  assert.equal(advice('12.70').key, 'notNeeded');
  assert.equal(advice('11.0').key, 'recommended');
  assert.match(advice('11.0').text, /^Backport recommended: the game needs system software 12\.70, and you have 11\.00\./);
  assert.equal(advice('13.60', 'PPSA00001').key, 'unknown', 'not installed or downloaded');
  assert.equal(advice(null).key, 'unknown', 'console firmware not known');
  // A downloaded (not yet installed) game folder answers too.
  fs.file('/data/homebrew/Game.zip-app/sce_sys/param.json', 0, param({ requiredSystemSoftwareVersion: '0x1400000000000000' }));
  assert.equal(advice('13.60', 'PPSA01234', [{ titleId: 'PPSA01234', artifact: { destination: '/data/homebrew/Game.zip-app' } }]).key, 'recommended');
});

test('versions: 0.1.1 beta 1 is newer than 0.1.0, older than 0.1.1 and beta 2', () => {
  assert.equal(newer('0.1.1-beta.1', '0.1.0'), true);
  assert.equal(newer('v0.1.1', '0.1.1-beta.1'), true, 'the release over its own pre-release');
  assert.equal(newer('0.1.1-beta.2', '0.1.1-beta.1'), true);
  assert.equal(newer('0.1.1-beta.10', '0.1.1-beta.9'), true);
  assert.equal(newer('0.1.1-beta.1', '0.1.1'), false);
  assert.equal(newer('0.1.1-beta.1', '0.1.1-beta.1'), false);
  assert.equal(newer('0.1.1 beta 1', '0.1.0'), false, 'a label with spaces is not a version');
});

// ---- 0.1.1 beta 2: Delete from disk everywhere, the library's entries, backports listed one by one ----

// Every file (not folder) left under the queue's folders.
const leftovers = (fs) => [...fs.nodes.keys()].filter((p) => /^\/data\/(downloads|homebrew)\//.test(p) && !fs.nodes.get(p).dir);

test('Delete from disk on a finished archive takes every image, the extracted folder and its sidecars', async () => {
  const state = { images: [], games: {} };
  const { fs, queue, id } = await downloadedImage(state, { 'Game.exfat': 900, 'Game-Update.exfat': 300 });
  assert.ok(leftovers(fs).length >= 2);
  await queue.deleteFromDisk(id);
  assert.deepEqual(leftovers(fs), []);
  assert.equal(queue.snapshot().length, 0);
});

test('Delete from disk takes a download that failed after extracting, with what it extracted', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs, { paramText: '{not json' }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'failed');
  assert.ok(leftovers(fs).length > 0, 'the failed extraction left files');
  await queue.deleteFromDisk(job.id);
  assert.deepEqual(leftovers(fs), []);
  assert.equal(queue.snapshot().length, 0);
});

test('a download that is running is not deleted from disk: it is cancelled instead', async () => {
  const fs = memoryFs();
  const hanging = { enqueue: () => ({ subscribe: () => () => {}, done: new Promise(() => {}), cancel() {} }) };
  const queue = queueWith({ fs, downloads: hanging });
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(BUSY.includes(queue.snapshot()[0].state));
  await assert.rejects(queue.deleteFromDisk(id), /still downloading/);
  assert.equal(queue.snapshot().length, 1);
});

test("a running download's X (cancel) stops it and then removes it, its partial file included", async () => {
  const fs = memoryFs();
  let started = null;
  const running = { enqueue: (options) => {
    let fail;
    const done = new Promise((_, reject) => { fail = reject; });
    fs.writeFile(`${options.destination}.part`, 'x'.repeat(10));
    started = options;
    return { subscribe: (fn) => (fn({ state: 'downloading', written: 10, total: 1000 }), () => {}), done, cancel: () => fail(Object.assign(new Error('cancelled'), { name: 'AbortError' })) };
  } };
  const queue = queueWith({ fs, downloads: running });
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  for (let i = 0; i < 20 && !started; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(started, 'the download started');
  assert.ok(BUSY.includes(queue.snapshot()[0].state), queue.snapshot()[0].state);
  await queue.cancel(id);
  for (let i = 0; i < 50 && queue.snapshot().length; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(queue.snapshot().map((job) => job.state), [], 'gone from the queue, not left paused');
  assert.deepEqual(leftovers(fs), []);
});

test("deleting a game clears its launch history; the log's old launch is not learned again, a new one is", async () => {
  const state = { images: [], games: {}, debugLog: '' };
  const { fs, queue, id } = await downloadedImage(state);
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  await queue.syncInstalls(id);
  state.debugLog = fixture('notstarted').replaceAll('PPSA24588', 'PPSA01234');
  await queue.refreshLaunches();
  assert.equal(readinessOf(queue.snapshot()[0]).stage, 'wontStart');
  await queue.deleteFromDisk(id);
  assert.equal(queue.snapshot().length, 0);
  // Downloaded again: the same old launch is still in ShadowMount's log.
  const again = await settle(queue, queue.enqueue(game, image('Game.exfat'), '/data'));
  assert.equal(again.state, 'downloaded', again.error);
  await queue.syncInstalls(again.id);
  await queue.refreshLaunches();
  assert.equal(readinessText(readinessOf(queue.snapshot()[0])), 'Installed · Not played yet');
  assert.ok('forgotten' in JSON.parse(fs.readFile('/data/app/JobeesLair/launches.json')).titles.PPSA01234);
  // A launch after that counts.
  state.debugLog += `\n${fixture('started').replaceAll('PPSA99058', 'PPSA01234')}`;
  await queue.refreshLaunches();
  assert.equal(readinessOf(queue.snapshot()[0]).stage, 'played');
});

test("a job's kept notes are deleted alone, the game stays", async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs, { extras: { 'README.txt': 30 } }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  await queue.deleteExtras(job.id);
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip-extras'));
  assert.ok(fs.exists('/data/homebrew/Game.zip-app/eboot.bin'));
  assert.equal(queue.snapshot()[0].extras, undefined);
});

test('the library: one entry per game (its backport with it), FTP copies too, the game that will not start first', () => {
  const done = (gameId, extra = {}) => ({ id: `${gameId}/${extra.role ?? 'game'}`, gameId, title: gameId, root: '/data', state: 'installed', total: 100, artifact: { nextAction: 'shadowmount', destination: `/data/homebrew/${gameId}.exfat` }, ...extra });
  const jobs = [
    done('PPSA00001', { launch: { outcome: 'played' } }),
    done('PPSA00001', { role: 'backport', artifact: { nextAction: 'backport', destination: '/data/homebrew/backports/PPSA00001' }, backportPath: '/data/homebrew/backports/PPSA00001', total: 5 }),
    done('PPSA00002', { launch: { outcome: 'wontStart' } }),
    { ...done('PPSA00003'), state: 'downloading' },
  ];
  const files = [
    { kind: 'images', path: '/data/homebrew/PPSA00001.exfat', name: 'PPSA00001.exfat', size: 100, titleId: 'PPSA00001', root: '/data', installed: true },
    { kind: 'images', path: '/data/homebrew/PPSA00009-copy', name: 'PPSA00009-copy', size: 70, titleId: 'PPSA00009', root: '/data', installed: true },
    { kind: 'other', backport: true, path: '/data/homebrew/backports/PPSA00001', name: 'PPSA00001', size: 5, titleId: 'PPSA00001', root: '/data' },
  ];
  const catalog = { PPSA00001: { id: 'PPSA00001', title: 'One', art: {} }, PPSA00002: { id: 'PPSA00002', title: 'Two', art: {} } };
  const entries = shelfEntries({ jobs, files, gameOf: (id) => catalog[id] });
  assert.deepEqual(entries.map((entry) => entry.key), ['PPSA00002', 'PPSA00001', 'PPSA00009']);
  const [two, one, copy] = entries;
  assert.deepEqual([two.ready.stage, two.action.name, two.action.label], ['wontStart', 'fixIt', 'fix.label'], 'a game that will not start offers Fix it (0.5.2)');
  assert.deepEqual([one.ready.stage, one.jobs.length, one.files.length, one.size, one.action.name], ['played', 2, 0, 105, 'gamePage']);
  assert.equal(one.job.role, undefined, "the game's own job speaks for it, not its backport");
  assert.deepEqual([copy.game.title, copy.ready.stage, copy.catalog, copy.action, copy.files.length], ['PPSA00009-copy', 'installed', false, null, 1]);
  assert.ok(!entries.some((entry) => entry.key === 'PPSA00003'), 'a download still running is in Downloads, not the library');
});

test('Files lists each backport on its own, never the whole backports folder', () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/Game.exfat', 100);
  fs.file('/data/homebrew/backports/PPSA00001/fakelib/a.sprx', 10);
  fs.file('/data/homebrew/backports/PPSA00002/eboot.bin', 20);
  const files = scanDrive(fs, '/data');
  assert.ok(!files.some((file) => file.path === '/data/homebrew/backports'));
  assert.deepEqual(files.filter((file) => file.backport).map((file) => [file.path, file.titleId, file.size]).sort(), [
    ['/data/homebrew/backports/PPSA00001', 'PPSA00001', 10],
    ['/data/homebrew/backports/PPSA00002', 'PPSA00002', 20]
  ]);
  assert.equal(files.find((file) => file.name === 'Game.exfat').kind, 'images');
});

test('versions: 0.1.1 beta 2 is newer than beta 1 and older than 0.1.1', () => {
  assert.equal(newer('0.1.1-beta.2', '0.1.1-beta.1'), true);
  assert.equal(newer('v0.1.1', '0.1.1-beta.2'), true);
  assert.equal(newer('0.1.1-beta.1', '0.1.1-beta.2'), false);
});

test("a failed card's X (cancel) deletes what the download put on the drive, archive and extraction included", async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: folderArchive(fs, { paramText: '{not json' }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'failed');
  await queue.cancel(job.id);
  assert.deepEqual(leftovers(fs), []);
  assert.equal(queue.snapshot().length, 0);
});

test('a stopped image download never deletes a homebrew file of the same name it did not publish', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.exfat': 600 }) });
  const job = await settle(queue, queue.enqueue(game, image('Game.exfat', 1000), '/data'));
  assert.equal(job.state, 'failed');
  // Copied over FTP after the download started (the queue refuses to start over an existing file).
  fs.file('/data/homebrew/Game.exfat', 777);
  await queue.deleteFromDisk(job.id);
  assert.ok(fs.exists('/data/homebrew/Game.exfat'), "someone else's copy stays");
  assert.equal(queue.snapshot().length, 0);
});

// ---- 0.1.1 beta 3: deleting while a download runs, and while ShadowMount refuses to uninstall ----

// An engine whose first image downloads at once and whose later ones hold the runtime's one network task
// (state.net) until cancelled, like a large file on the console.
function sharedEngine(fs, net) {
  const quick = engine(fs);
  return {
    requests: [],
    hold: false,
    enqueue(options) {
      this.requests.push(options);
      if (!this.hold) return quick.enqueue(options);
      net.busy = true;
      let reject;
      const done = new Promise((_, fail) => { reject = fail; });
      done.catch(() => {});
      return {
        subscribe: () => () => {},
        done,
        cancel() {
          net.busy = false;
          for (const waiter of net.waiters.splice(0)) waiter();
          reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
        },
      };
    },
  };
}
const within = (promise, ms, what) => Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error(`${what} did not finish within ${ms} ms`)), ms))]);
const other = { id: 'PPSA05678', titleId: 'PPSA05678', title: 'Big Game' };

async function installedWhileAnotherDownloads(extra = {}) {
  const net = { busy: false, waiters: [] };
  const state = { images: [], games: {}, net, ...extra };
  const fs = memoryFs();
  const http = shadowMount(state);
  const downloads = sharedEngine(fs, net);
  const queue = queueWith({ fs, downloads, http });
  const first = await settle(queue, queue.enqueue(game, image('Game.exfat'), '/data'));
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  await queue.syncInstalls(first.id);
  assert.equal(queue.snapshot()[0].state, 'installed');
  downloads.hold = true;
  const big = queue.enqueue(other, image('Big.exfat', 5e9), '/data');
  for (let i = 0; i < 50 && !net.busy; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(net.busy, 'the second download holds the network');
  return { fs, http, state, net, downloads, queue, first, big };
}

test('Delete from disk while another download runs: it pauses, ShadowMount answers, the files go, it resumes', async () => {
  const { fs, http, net, downloads, queue, first, big } = await installedWhileAnotherDownloads();
  const result = await within(queue.deleteFromDisk(first.id), 2000, 'the delete');
  assert.deepEqual(result, { note: null });
  assert.ok(!fs.exists('/data/homebrew/Game.exfat') && !fs.exists('/data/homebrew/Game.exfat.complete'));
  assert.ok(http.calls.includes('games/uninstall'));
  assert.ok(!queue.snapshot().some((job) => job.id === first.id));
  // 0.5.1: paused only while ShadowMount is asked (is it mounted, then the uninstall), not while the files go:
  // started again after each.
  for (let i = 0; i < 50 && downloads.requests.length < 4; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.requests.length, 4, 'the paused download started again after each question');
  assert.ok(net.busy);
  assert.ok(BUSY.includes(queue.snapshot().find((job) => job.id === big).state));
});

test('deleting a game does not hold the queue while its files go, only while ShadowMount is asked', async () => {
  const { fs, net, queue, first } = await installedWhileAnotherDownloads();
  let busyWhileDeleting = null;
  const remove = fs.removeAsync;
  fs.removeAsync = async (path) => {
    for (let i = 0; i < 50 && !net.busy; i++) await new Promise((resolve) => setImmediate(resolve));
    busyWhileDeleting = net.busy;
    return remove(path);
  };
  await within(queue.deleteFromDisk(first.id), 2000, 'the delete');
  assert.equal(busyWhileDeleting, true, 'the other download ran while the files were deleted');
});

test("ShadowMount refusing to uninstall while Jobee'sLair runs (EBUSY): the files still go first, the task goes, a note says why", async () => {
  let onDiskAtUninstall = null;
  const { fs, queue, first, state } = await installedWhileAnotherDownloads({ uninstallBusy: true });
  state.onUninstall = () => { onDiskAtUninstall = fs.exists('/data/homebrew/Game.exfat'); };
  const { note } = await within(queue.deleteFromDisk(first.id), 2000, 'the delete');
  assert.equal(onDiskAtUninstall, false, 'the source is gone before ShadowMount is asked to uninstall');
  assert.match(note, /can't uninstall a game while Jobee'sLair is open/);
  assert.ok(!fs.exists('/data/homebrew/Game.exfat'));
  assert.ok(!queue.snapshot().some((job) => job.id === first.id));
});

test('an image ShadowMount keeps mounted is never deleted', async () => {
  const state = { images: [], games: {} };
  const { fs, queue, id } = await downloadedImage(state);
  state.images = [listed('/data/homebrew/Game.exfat', { mounted: true })];
  await assert.rejects(queue.deleteFromDisk(id), /still has \/data\/homebrew\/Game\.exfat mounted, so its files were kept/);
  assert.ok(fs.exists('/data/homebrew/Game.exfat'));
  assert.equal(queue.snapshot()[0].state, 'downloaded', 'the task is back as it was');
});

test('a request ShadowMount does not answer in time is cancelled and fails, never waits forever', async () => {
  let cancelled = false;
  const silent = { request: (url, options) => new Promise((_, fail) => options.signal.addEventListener('abort', () => { cancelled = true; fail(new Error('cancelled')); })) };
  await assert.rejects(shadowRequest(silent, 'images', {}, { timeoutMs: 30 }), (error) => error.timedOut === true && /did not answer images within/.test(error.message));
  assert.ok(cancelled, 'the waiting native task is cancelled');
});

test('ShadowMount errors carry its status: EBUSY reads as "busy while the app is open"', async () => {
  const answer = (status, body) => ({ request: async () => ({ ok: false, status, json: async () => body }) });
  const busy = await shadowRequest(answer(409, { status: 16, error: 'a game is active or awaiting exit; close the game and try again' }), 'games/uninstall').catch((error) => error);
  assert.deepEqual([busy.httpStatus, busy.status, busyWhileOpen(busy)], [409, 16, true]);
  const missing = await shadowRequest(answer(404, { status: 2, error: 'unknown title' }), 'games/uninstall').catch((error) => error);
  assert.equal(busyWhileOpen(missing), false);
});

test('versions: 0.1.1 beta 3 is newer than beta 2 and older than 0.1.1', () => {
  assert.equal(newer('0.1.1-beta.3', '0.1.1-beta.2'), true);
  assert.equal(newer('v0.1.1', '0.1.1-beta.3'), true);
});

test("the console's queue as beta 2 left it (a delete cut off in 'removing', its files gone since) deletes on the next try", async () => {
  const saved = JSON.parse(readFileSync(new URL('./fixtures/fixture-console-queue.json', import.meta.url), 'utf8'));
  const stuck = saved.jobs.find((job) => job.state === 'removing');
  const fs = memoryFs();
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ ...saved, jobs: [{ ...stuck, rootIdentity: '1:2' }] }));
  const state = { images: [], games: { PPSA24588: atRest('/data/homebrew/set-177a7e1bba8addf-app', 'PPSA24588', { source_type: 'folder' }) }, uninstallBusy: true };
  const queue = queueWith({ fs, downloads: engine(fs), http: shadowMount(state) });
  const job = queue.snapshot()[0];
  assert.deepEqual([job.state, job.error], ['installed', 'The app closed while deleting its files. Delete it again.']);
  const { note } = await within(queue.deleteFromDisk(job.id), 2000, 'the delete');
  assert.match(note, /close the app/);
  assert.equal(queue.snapshot().length, 0);
});

// ---- 0.1.1 beta 4: play time, deeper ShadowMount, moving games between drives, Make Room ----
const { sessionsIn, createPlaytime, playParts } = await load('app/state/playtime.js');
const { civilDays, parseStamp } = await load('app/state/clock.js');
const { createShadowClient, reregister, scanCovers, launchedAt } = await load('app/state/shadowmount.js');
const { createMountMonitor } = await load('app/state/mount-monitor.js');
const { planRoom, selection, ticked0, toggle } = await load('app/library/make-room.js');
const { findLeftovers } = await load('app/library/leftovers.js');
const { createRoomRunner } = await load('app/library/room-runner.js');

const H = 3600e3;
// 2026-10-16 00:30 local in a zone 120 minutes east of UTC.
const OCT16 = civilDays(2026, 10, 16) * 864e5;

test('play time: a session is the time from "[GAME] started" to its exit, across midnight, dated from when the log was read', () => {
  const log = [
    '[23:50:00]   [SHELLCORE] launch mount ready: PPSA11111',
    '[23:50:02]   [GAME] started: PPSA11111 pid=5 app_id=0x00000018',
    '[00:20:02]   [GAME] process exited, awaiting same-app handoff: PPSA11111 pid=5 app_id=0x00000018',
    '[00:20:03]   [GAME] finalizing stopped application: PPSA11111 pid=5',
    '[00:21:00]   [GAME] started: PPSA99058 pid=9 app_id=0x00002018',
    '[00:25:00]   [GAME] started: PPSA22222 pid=12 app_id=0x00004018',
  ].join('\n');
  const now = OCT16 + 30 * 60e3 - 120 * 60e3;
  const sessions = sessionsIn(log, { now, offsetMinutes: 120 });
  assert.equal(sessions.length, 1, "the app's own session and one still running are left out");
  assert.deepEqual({ ...sessions[0], endedAt: undefined }, { key: 'PPSA11111|5|23:50:02', title: 'PPSA11111', pid: 5, seconds: 1800, endedAt: undefined, approximate: false });
  assert.equal(sessions[0].endedAt, OCT16 + (20 * 60 + 2) * 1e3 - 120 * 60e3, 'ended at 00:20:02 local on the 16th');
});

test("play time: the console's own log, Jobee'sLair left out, durations exact, sessions before ShadowMount's restart approximate", () => {
  const text = readFileSync(new URL('./fixtures/console-sessions.log', import.meta.url), 'utf8');
  const sessions = sessionsIn(text, { now: Date.now(), offsetMinutes: 0 });
  assert.ok(!sessions.some((session) => session.title === 'PPSA99058'));
  const first = sessions.find((session) => session.title === 'PPSA03524');
  assert.equal(first.seconds, 281, '23:39:48 to 23:44:29');
  assert.equal(sessions.find((session) => session.title === 'CUSA11302').seconds, 167, '00:03:47 to 00:06:34, after midnight');
  assert.ok(sessions.length >= 5);
});

test('play time: the store counts each session once, keeps totals and the last played time, and survives a restart', () => {
  const fs = memoryFs();
  let now = OCT16;
  const make = () => createPlaytime({ fs, file: '/data/q/playtime.json', now: () => now, log: () => {} });
  const store = make();
  const log = '[10:00:00]   [GAME] started: PPSA11111 pid=5 app_id=0x1\n[12:30:00]   [GAME] process exited, awaiting same-app handoff: PPSA11111 pid=5 app_id=0x1\n';
  now = OCT16 + 13 * H;
  assert.equal(store.learn(log), true);
  assert.equal(store.learn(log), false, 'the same session again counts nothing');
  assert.deepEqual(store.of('PPSA11111'), { seconds: 9000, sessions: 1, lastPlayed: OCT16 + 12.5 * H });
  const later = log + '[13:00:00]   [GAME] started: PPSA11111 pid=7 app_id=0x2\n[14:00:00]   [GAME] process exited, awaiting same-app handoff: PPSA11111 pid=7 app_id=0x2\n';
  now = OCT16 + 15 * H;
  store.learn(later);
  const again = make();
  assert.deepEqual(again.of('PPSA11111'), { seconds: 12600, sessions: 2, lastPlayed: OCT16 + 14 * H });
  assert.equal(again.played('PPSA11111', OCT16 + 20 * H), true, "ShadowMount's later last launch wins");
  assert.equal(again.played('PPSA11111', OCT16), false);
});

test('play time reads as "42 hours played · Last played yesterday"', () => {
  const t = (part) => part && format(part);
  const format = ({ key, params }) => key.replace('play.', '') + (params ? `:${params.count}` : '');
  const now = OCT16 + 10 * H;
  assert.deepEqual(Object.values(playParts({ seconds: 42 * 3600, lastPlayed: now - 24 * H }, { now })).map(t), ['hours:42', 'lastYesterday']);
  assert.deepEqual(Object.values(playParts({ seconds: 2.25 * 3600, lastPlayed: now - H }, { now })).map(t), ['hours:2.3', 'lastToday']);
  assert.deepEqual(Object.values(playParts({ seconds: 20 * 60, lastPlayed: now - 5 * 24 * H }, { now })).map(t), ['minutes:20', 'lastDays:5']);
  assert.deepEqual(Object.values(playParts({ seconds: 0, lastPlayed: now - 70 * 24 * H }, { now })).map(t), [null, 'lastLong:2']);
  assert.deepEqual(playParts(null), { time: null, last: null });
});

test("ShadowMount's timestamps: epoch seconds or ms, or a local date-time string", () => {
  assert.equal(parseStamp(1760000000), 1760000000e3);
  assert.equal(parseStamp(1760000000123), 1760000000123);
  assert.equal(parseStamp('2026-10-16 00:30:00', 120), OCT16 + 30 * 60e3 - 120 * 60e3);
  assert.equal(parseStamp('2026-10-16T00:30:00Z'), OCT16 + 30 * 60e3);
  assert.equal(parseStamp('2026-10-16T02:30:00+02:00'), OCT16 + 30 * 60e3);
  assert.equal(parseStamp(0), null);
  assert.equal(parseStamp('never'), null);
  assert.equal(launchedAt({ last_access_time: '2026-10-16 00:30:00' }, (value) => parseStamp(value, 0)), OCT16 + 30 * 60e3);
});

test('the background ShadowMount client never waits behind a download, rests after a timeout, and the urgent path pauses downloads', async () => {
  let busy = true, now = 0, quiet = 0;
  const calls = [];
  const http = { request: async (url, options) => {
    calls.push(url.split('/v1/')[1]);
    if (url.endsWith('slow')) return new Promise((_, fail) => options.signal.addEventListener('abort', () => fail(new Error('cancelled'))));
    return { ok: true, status: 200, json: async () => ({ status: 0 }) };
  } };
  const client = createShadowClient({ http, transferring: () => busy, quiet: (reason, work) => (quiet++, work()), now: () => now });
  await assert.rejects(client.background('images'), (error) => error.skipped === true);
  assert.deepEqual(calls, [], 'not asked while a download holds the network');
  busy = false;
  await client.background('images');
  await assert.rejects(client.background('slow', {}, { timeoutMs: 20 }), (error) => error.timedOut === true);
  await assert.rejects(client.background('images'), (error) => error.skipped === true, 'resting after the timeout');
  await client.now('see why', 'debug-log');
  assert.equal(quiet, 1, 'the gamer-facing call goes through quietNetwork');
  now = 61e3;
  await client.background('images');
  assert.deepEqual(calls, ['images', 'slow', 'debug-log', 'images']);
});

test('scan paths: a game directly in a scan path is found by the scan; one deeper, or elsewhere, is not', () => {
  assert.equal(scanCovers(['/data/homebrew', '/mnt/usb0/homebrew'], '/mnt/usb0/homebrew/Game.exfat'), true);
  assert.equal(scanCovers(['/data/homebrew/'], '/mnt/usb0/homebrew/Game.exfat'), false);
  assert.equal(scanCovers(['/mnt/usb0'], '/mnt/usb0/homebrew/Game.exfat'), false);
  assert.equal(scanCovers(['/mnt/usb0'], '/mnt/usb0/homebrew/Game.exfat', 2), true);
});

// The fake ShadowMount's settings and manual list (state.scanPaths, state.manual), around shadowMount().
function withSettings(http, state) {
  const request = http.request.bind(http);
  http.request = async (url, options) => {
    const route = url.replace('http://127.0.0.1:10101/api/v1/', '');
    const body = JSON.parse(options.body || '{}');
    const reply = (value) => ({ ok: true, status: 200, json: async () => value });
    if (route === 'settings') return http.calls.push(route), reply({ scan_paths: state.scanPaths ?? ['/data/homebrew'] });
    if (route === 'manual/list') return http.calls.push(route), reply({ paths: state.manual ?? [] });
    if (route === 'manual/add') return http.calls.push(`${route} ${body.path}`), state.manual = [...state.manual ?? [], body.path], reply({});
    if (route === 'manual/remove') return http.calls.push(`${route} ${body.path}`), state.manual = (state.manual ?? []).filter((path) => path !== body.path), reply({});
    return request(url, options);
  };
  return http;
}

test('re-registration: a new place outside the scan paths goes into manual.lst, the old entry goes, a rescan is asked', async () => {
  const state = { images: [], games: {}, scanPaths: ['/data/homebrew'], manual: ['/data/homebrew/Game.exfat'] };
  const http = withSettings(shadowMount(state), state);
  const { steps, failed } = await reregister((route, body) => shadowRequest(http, route, body), { from: '/data/homebrew/Game.exfat', to: '/mnt/usb0/homebrew/Game.exfat' });
  assert.equal(failed, false, steps.join('; '));
  assert.deepEqual(state.manual, ['/mnt/usb0/homebrew/Game.exfat']);
  assert.ok(http.calls.includes('scan'));
  state.scanPaths = ['/data/homebrew', '/mnt/usb0/homebrew'];
  state.manual = [];
  await reregister((route, body) => shadowRequest(http, route, body), { from: '/mnt/usb0/homebrew/Game.exfat', to: '/data/homebrew/Game.exfat' });
  assert.deepEqual(state.manual, [], 'a scan path holds it: no manual entry');
});

// FileSystem.copyAsync over memoryFs: `<to>.partial` then a rename, like copies.cpp. `copies.failAt`: the
// bytes after which the next copy fails (as a drive pulled would), its partial kept.
function withCopies(fs, drives = {}) {
  const copies = { calls: [], failAt: null };
  fs.copies = copies;
  fs.diskUsage = (root) => drives[root.match(/^\/(?:data|mnt\/(?:usb|ext)\d+)/)?.[0]] ?? { total: 1e12, free: 1e12 };
  fs.copyAsync = (from, to, options) => {
    copies.calls.push({ from, to, options });
    const listeners = new Set();
    let reject, stopped = false;
    const done = new Promise((resolve, fail) => {
      reject = fail;
      setImmediate(() => {
        if (fs.exists(to)) return fail(new Error(`fs.copyAsync ${to}: the destination already exists`));
        if (!fs.exists(from)) return fail(new Error(`fs.copyAsync ${to}: read the source: No such file or directory`));
        const partial = `${to}.partial`;
        const total = [...fs.nodes].filter(([key, node]) => (key === from || key.startsWith(`${from}/`)) && !node.dir).reduce((sum, [, node]) => sum + node.size, 0);
        // copies.cpp counts the whole source on its worker thread and reports that total before it writes a byte.
        for (const listener of listeners) listener({ state: 'copying', written: 0, verified: 0, total });
        if (stopped) return;
        for (const [key, node] of [...fs.nodes]) {
          if (key !== from && !key.startsWith(`${from}/`)) continue;
          fs.mkdir(parentOf(partial + key.slice(from.length)));
          fs.nodes.set(partial + key.slice(from.length), { ...node });
        }
        if (copies.failAt !== null) {
          const at = copies.failAt;
          copies.failAt = null;
          for (const listener of listeners) listener({ state: 'copying', written: at, verified: 0, total });
          return fail(new Error(`fs.copyAsync ${to}: write the copy: Input/output error`));
        }
        for (const listener of listeners) listener({ state: 'verifying', written: total, verified: total, total });
        fs.rename(partial, to);
        resolve({ state: 'completed', receipt: fs.exists(`${from}.complete`) ? 'matched' : 'none' });
      });
    });
    done.catch(() => {});
    const cancel = () => {
      stopped = true;
      reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    };
    return { done, cancel, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)) };
  };
  return fs;
}
const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';

async function installedOnData(extra = {}, drives) {
  const state = { images: [], games: {}, scanPaths: ['/data/homebrew'], ...extra };
  const fs = withCopies(memoryFs(), drives);
  fs.mkdir('/mnt/usb0');
  const http = withSettings(shadowMount(state), state);
  const queue = queueWith({ fs, downloads: engine(fs), http });
  const first = await settle(queue, queue.enqueue(game, image('Game.exfat', 5000), '/data'));
  state.games.PPSA01234 = atRest('/data/homebrew/Game.exfat');
  await queue.syncInstalls(first.id);
  assert.equal(queue.snapshot()[0].state, 'installed');
  return { fs, http, state, queue, id: first.id };
}

test('a game moves to USB: copied and read back, the job follows it, the original and its receipt go, ShadowMount is told', async () => {
  const { fs, http, state, queue, id } = await installedOnData();
  const steps = [];
  const { note } = await queue.relocate(id, '/mnt/usb0', { onProgress: (fraction) => steps.push(fraction) });
  assert.ok(fs.exists('/mnt/usb0/homebrew/Game.exfat') && !fs.exists('/mnt/usb0/homebrew/Game.exfat.partial'));
  assert.ok(!fs.exists('/data/homebrew/Game.exfat') && !fs.exists('/data/homebrew/Game.exfat.complete'), 'the original and its receipt are deleted');
  assert.ok(!fs.exists('/mnt/usb0/homebrew/Game.exfat.complete'), "a receipt tied to the original's inode is not copied");
  assert.deepEqual(fs.copies.calls.map((call) => [call.from, call.to, call.options.receipt]), [['/data/homebrew/Game.exfat', '/mnt/usb0/homebrew/Game.exfat', true]]);
  const job = queue.snapshot()[0];
  assert.equal(job.root, '/mnt/usb0');
  assert.equal(job.artifact.destination, '/mnt/usb0/homebrew/Game.exfat');
  assert.deepEqual(job.artifact.images, ['/mnt/usb0/homebrew/Game.exfat']);
  assert.deepEqual(job.payload, [{ path: '/mnt/usb0/homebrew/Game.exfat', size: 5000 }]);
  assert.equal(job.state, 'installed');
  assert.equal(job.moving, undefined);
  assert.equal(job.release.url, 'https://example.com/Game.exfat', 'where it came from stays');
  assert.ok(http.calls.includes('manual/add /mnt/usb0/homebrew/Game.exfat') && http.calls.includes('scan'));
  assert.match(note, /once you close Jobee'sLair/);
  assert.equal(steps.at(-1), 1);
  assert.deepEqual(state.manual, ['/mnt/usb0/homebrew/Game.exfat']);
  // And back: internal storage is in a scan path, so no manual entry is added for it.
  await queue.relocate(id, '/data');
  assert.ok(fs.exists('/data/homebrew/Game.exfat') && !fs.exists('/mnt/usb0/homebrew/Game.exfat'));
  assert.equal(queue.snapshot()[0].root, '/data');
});

test('a mounted game is never moved; nor one with no room on the other drive', async () => {
  const { fs, state, queue, id } = await installedOnData({}, { '/mnt/usb0': { total: 1e6, free: 1000 } });
  await assert.rejects(queue.relocate(id, '/mnt/usb0'), /There isn't room there/);
  fs.diskUsage = () => ({ total: 1e12, free: 1e12 });
  state.images = [listed('/data/homebrew/Game.exfat', { mounted: true })];
  await assert.rejects(queue.relocate(id, '/mnt/usb0'), /still has \/data\/homebrew\/Game\.exfat mounted, so it stays where it is/);
  assert.equal(fs.copies.calls.length, 0, 'nothing was copied');
  assert.ok(fs.exists('/data/homebrew/Game.exfat'));
  assert.equal(queue.snapshot()[0].moving, undefined);
});

// 0.5.2: a move counts a game's files on the JS thread only so far (20,000 entries); its copy counts every one before
// it writes, and the room is checked again on that count.
test("a folder game with more files than the move counts first is checked again on its copy's own count, before it fills the drive", async () => {
  const fs = withCopies(memoryFs(), { '/mnt/usb0': { total: 1e9, free: 17 * 1024 ** 2 } });
  fs.mkdir('/mnt/usb0');
  const folder = '/data/homebrew/Big.zip-app';
  fs.file(`${folder}/eboot.bin`, 10);
  fs.file(`${folder}/sce_sys/param.json`, 0, param());
  // 20,000 small files first (as far as the first count gets), then 10 MB it never reaches.
  for (let n = 0; n < 20000; n++) fs.file(`${folder}/data/${String(n).padStart(5, '0')}.bin`, 1);
  for (let n = 0; n < 5; n++) fs.file(`${folder}/data/z${n}.bin`, 2e6);
  const job = { id: 'PPSA01234/big', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Big Game', role: 'game', release: { id: 'big', provider: 'host', url: 'https://example.com/Big.zip', filename: 'Big.zip' }, requestedId: 'big', fallbacks: [], root: '/data', artifact: { nextAction: 'shadowmount', directory: '/data/homebrew', destination: folder }, output: folder, publishTo: folder, state: 'installed', written: 0, total: 1000, error: '', opened: true };
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [job] }));
  const queue = queueWith({ fs, downloads: engine(fs) });
  await assert.rejects(queue.relocate(job.id, '/mnt/usb0'), /There isn't room there: it needs/);
  const after = queue.snapshot()[0];
  assert.equal(after.root, '/data');
  assert.ok(fs.exists(`${folder}/data/z4.bin`), 'the game stays where it was');
  assert.ok(!fs.exists('/mnt/usb0/homebrew/Big.zip-app') && !fs.exists('/mnt/usb0/homebrew/Big.zip-app.partial'), 'nothing was written there');
  assert.match(after.moving.error, /There isn't room there/);
  // With room there, the same move goes through.
  fs.diskUsage = () => ({ total: 1e12, free: 1e12 });
  await queue.relocate(job.id, '/mnt/usb0');
  assert.equal(queue.snapshot()[0].root, '/mnt/usb0');
  assert.ok(fs.exists('/mnt/usb0/homebrew/Big.zip-app/data/z4.bin') && !fs.exists(folder));
});

test('a move cut off keeps the game where it was and its copy so far; moving again resumes it, cancelling deletes it', async () => {
  const { fs, queue, id } = await installedOnData();
  fs.copies.failAt = 2000;
  await assert.rejects(queue.relocate(id, '/mnt/usb0'), /Input\/output error/);
  let job = queue.snapshot()[0];
  assert.equal(job.root, '/data');
  assert.ok(fs.exists('/data/homebrew/Game.exfat'), 'the original is untouched');
  assert.ok(fs.exists('/mnt/usb0/homebrew/Game.exfat.partial'), 'the copy so far is kept for a resume');
  assert.deepEqual([job.moving.to, job.moving.interrupted], ['/mnt/usb0', true]);
  assert.match(job.moving.error, /Input\/output error/);
  await queue.cancelMove(id);
  assert.ok(!fs.exists('/mnt/usb0/homebrew/Game.exfat.partial') && fs.exists('/data/homebrew/Game.exfat'));
  assert.equal(queue.snapshot()[0].moving, undefined);
  fs.copies.failAt = 10;
  await queue.relocate(id, '/mnt/usb0').catch(() => {});
  await queue.relocate(id, '/mnt/usb0');
  job = queue.snapshot()[0];
  assert.equal(job.root, '/mnt/usb0');
  assert.equal(fs.copies.calls.at(-1).options.resume, true);
});

test('a queue saved in the middle of a move reads it back as stopped, the game where it was', async () => {
  const { fs, queue, id } = await installedOnData();
  fs.copies.failAt = 100;
  await queue.relocate(id, '/mnt/usb0').catch(() => {});
  const saved = JSON.parse(fs.readFile('/data/app/JobeesLair/downloads.json'));
  saved.jobs[0].moving = { to: '/mnt/usb0', total: 5000, written: 2500, at: 1 };
  fs.writeFile('/data/app/JobeesLair/downloads.json', JSON.stringify(saved));
  const again = queueWith({ fs, downloads: engine(fs) });
  const job = again.snapshot().find((item) => item.id === id);
  assert.deepEqual([job.root, job.moving.interrupted, job.moving.written], ['/data', true, 0]);
});

test('deleting a game whose move stopped deletes its copy on the other drive too', async () => {
  const { fs, queue, id } = await installedOnData();
  fs.copies.failAt = 100;
  await queue.relocate(id, '/mnt/usb0').catch(() => {});
  await queue.deleteFromDisk(id);
  assert.ok(!fs.exists('/mnt/usb0/homebrew/Game.exfat.partial') && !fs.exists('/data/homebrew/Game.exfat'));
});

test('a game moved outside the app (FTP, another tool): the job follows the file ShadowMount points at', async () => {
  const { fs, state, queue, id } = await installedOnData();
  fs.rename('/data/homebrew/Game.exfat', '/mnt/usb0/homebrew/Game.exfat');
  fs.remove('/data/homebrew/Game.exfat.complete');
  state.games.PPSA01234 = atRest('/mnt/usb0/homebrew/Game.exfat');
  await queue.syncInstalls();
  const job = queue.snapshot()[0];
  assert.deepEqual([job.root, job.artifact.destination, job.state], ['/mnt/usb0', '/mnt/usb0/homebrew/Game.exfat', 'installed']);
});

test("a download that doesn't fit says how much more its drive needs", async () => {
  const fs = memoryFs();
  fs.diskUsage = () => ({ total: 1e12, free: 5e9 });
  const queue = queueWith({ fs, downloads: engine(fs) });
  const error = (() => { try { queue.enqueue(game, image('Big.exfat', 50e9), '/data'); } catch (failure) { return failure; } })();
  assert.match(error.message, /Not enough space on \/data/);
  assert.deepEqual([error.shortfall.root, error.shortfall.free, error.shortfall.need > 50e9], ['/data', 5e9, true]);
});

// Library entries as library/useShelf.js makes them.
const entry = (key, size, { root = '/data', stage = 'played', addedAt = 0, title = key } = {}) => ({
  key, size, root, addedAt, removing: false, game: { id: key, title }, ready: { stage, tone: stage === 'wontStart' ? 'bad' : 'good' },
  jobs: [{ id: `${key}/r`, root, titleId: key, state: 'installed', artifact: { nextAction: 'shadowmount', destination: `${root}/homebrew/${key}.exfat` } }], files: [],
});
const GB = 1e9;
const day = 864e5;

test('Make Room: leftovers first and ticked, then the least recently played games moved until the drive has room; deleting is never ticked', () => {
  const entries = [
    entry('PPSA00001', 60 * GB), entry('PPSA00002', 40 * GB), entry('PPSA00003', 30 * GB), entry('PPSA00004', 80 * GB, { stage: 'wontStart' }),
    entry('PPSA00005', 50 * GB), entry('PPSA00006', 20 * GB, { root: '/mnt/usb0' }),
  ];
  const playtimes = {
    PPSA00001: { seconds: 0, lastPlayed: 5 * day }, PPSA00002: { seconds: 0, lastPlayed: 1 * day }, PPSA00003: { seconds: 0, lastPlayed: 9 * day },
  };
  const plan = planRoom({
    target: '/data', need: 120 * GB, drives: { '/data': { total: 667 * GB, free: 20 * GB }, '/mnt/usb0': { total: 1e12, free: 500 * GB } }, entries, playtimes,
    kept: new Set(['PPSA00005']),
    leftovers: [{ id: 'archive:x', kind: 'archive', root: '/data', path: '/data/downloads/archives/x.zip', bytes: 10 * GB, selected: true }, { id: 'paused:y', kind: 'paused', root: '/data', bytes: 5 * GB, selected: false }],
  });
  assert.deepEqual(plan.tiers.reclaim.map((item) => [item.id, item.selected]), [['archive:x', true], ['paused:y', false]]);
  // PPSA00005 is kept on internal storage; PPSA00004 won't start, so it is offered for deleting, not moving.
  // The rest by last played, oldest first: PPSA00002 (day 1), PPSA00001 (day 5), PPSA00003 (day 9).
  assert.deepEqual(plan.tiers.relocate.map((item) => [item.entryKey, item.to, item.selected]), [['PPSA00002', '/mnt/usb0', true], ['PPSA00001', '/mnt/usb0', true], ['PPSA00003', '/mnt/usb0', false]]);
  assert.deepEqual(plan.tiers.remove.map((item) => [item.entryKey, item.kind, item.selected]).slice(0, 1), [['PPSA00004', 'wontStart', false]]);
  assert.ok(!plan.tiers.remove.some((item) => item.entryKey === 'PPSA00006'), 'only games on the drive being freed');
  const ticked = ticked0(plan);
  const chosen = selection(plan, ticked);
  assert.deepEqual([chosen.freed, chosen.after['/data'], chosen.after['/mnt/usb0'], chosen.enough], [110 * GB, 130 * GB, 400 * GB, true]);
  // A game is moved or deleted, never both.
  const flipped = toggle(plan, ticked, 'remove:PPSA00002');
  assert.ok(flipped.has('remove:PPSA00002') && !flipped.has('relocate:PPSA00002'));
});

test('Make Room never moves the five most played, a held game, or onto internal storage', () => {
  const entries = Array.from({ length: 7 }, (_, index) => entry(`PPSA0000${index}`, 10 * GB));
  const playtimes = Object.fromEntries(entries.map((item, index) => [item.key, { seconds: (index + 1) * 3600, lastPlayed: index * day }]));
  const plan = planRoom({ target: '/data', need: 999 * GB, drives: { '/data': { total: 667 * GB, free: 0 }, '/mnt/usb0': { total: 1e12, free: 900 * GB } }, entries, playtimes, held: (item) => item.key === 'PPSA00000' });
  assert.deepEqual(plan.tiers.relocate.map((item) => item.entryKey), ['PPSA00001'], 'PPSA00002..6 are the five most played; PPSA00000 is held');
  const usb = planRoom({ target: '/mnt/usb0', need: 999 * GB, drives: { '/data': { total: 667 * GB, free: 600 * GB }, '/mnt/usb0': { total: 1e12, free: 0 } }, entries: [entry('PPSA00009', 10 * GB, { root: '/mnt/usb0' })] });
  assert.deepEqual(usb.tiers.relocate, [], 'freeing a USB drive never fills internal storage');
});

test('Make Room finds what no game needs: an unpacked archive, a leftover partial, kept notes, a stray backport, a stopped copy', () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/Game.zip-extracted/Game.exfat', 900);
  fs.file('/data/downloads/archives/Game.zip', 500);
  fs.file('/data/downloads/extracted/Game.zip-extras/readme.txt', 30);
  fs.file('/data/downloads/images/Old.exfat.part', 400);
  fs.file('/data/downloads/images/Live.exfat.part', 300);
  fs.file('/data/homebrew/Other.exfat.partial', 200);
  const jobs = [
    { id: 'a', title: 'Game', root: '/data', state: 'installed', artifact: { nextAction: 'shadowmount', destination: '/data/homebrew/Game.zip-extracted/Game.exfat' }, downloadDestination: '/data/downloads/archives/Game.zip', extras: '/data/downloads/extracted/Game.zip-extras', release: {} },
    { id: 'b', title: 'Live', root: '/data', state: 'paused', written: 300, artifact: { nextAction: 'shadowmount', destination: '/data/homebrew/Live.exfat' }, downloadDestination: '/data/downloads/images/Live.exfat', release: {} },
  ];
  const backports = [{ path: '/data/homebrew/backports/PPSA07777', name: 'PPSA07777', titleId: 'PPSA07777', size: 50, root: '/data', backport: true }, { path: '/data/homebrew/backports/PPSA01234', name: 'PPSA01234', titleId: 'PPSA01234', size: 60, root: '/data', backport: true }];
  const found = findLeftovers({ fs, roots: ['/data'], jobs, installed: new Set(['PPSA01234']), backports });
  const byKind = Object.fromEntries(found.map((item) => [item.kind, [item.path, item.bytes, item.selected]]));
  assert.deepEqual(byKind.archive, ['/data/downloads/archives/Game.zip', 500, true]);
  assert.deepEqual(byKind.notes, ['/data/downloads/extracted/Game.zip-extras', 30, true]);
  assert.deepEqual(byKind.orphan, ['/data/downloads/images/Old.exfat.part', 400, true]);
  assert.deepEqual(byKind.paused, ['/data/downloads/images/Live.exfat', 300, false], 'a paused download may be resumed: not ticked');
  assert.deepEqual(byKind.backport, ['/data/homebrew/backports/PPSA07777', 50, true], 'a backport of an installed game stays');
  assert.deepEqual(byKind.copy, ['/data/homebrew/Other.exfat.partial', 200, true]);
  assert.equal(found.length, 6);
});

test('Make Room leaves a running extraction its staging, and offers one no download owns', () => {
  const fs = memoryFs();
  fs.file('/data/downloads/files/Big.binary', 900);
  fs.file('/data/downloads/extracted/Big.binary.extracting/game/eboot.bin', 700);
  fs.file('/data/downloads/extracted/Gone.binary.extracting/game/eboot.bin', 100);
  const jobs = [{ id: 'a', title: 'Big', root: '/data', state: 'extracting', artifact: { nextAction: 'extraction-required', destination: '/data/downloads/files/Big.binary' }, downloadDestination: '/data/downloads/files/Big.binary', output: '/data/downloads/extracted/Big.binary', release: {} }];
  const found = findLeftovers({ fs, roots: ['/data'], jobs });
  assert.deepEqual(found.map((item) => [item.kind, item.path]), [['orphan', '/data/downloads/extracted/Gone.binary.extracting']]);
});

test('Make Room runs: downloads held until the drive has room, then let go; a failed step does not stop the rest; the waiting download starts', async () => {
  const log = [];
  let free = 10, holding = false, enqueued = null;
  const queue = {
    quietNetwork: async (reason, work) => { holding = true; log.push(`hold ${reason}`); try { return await work(); } finally { holding = false; log.push('release'); } },
    deleteExtras: async () => { log.push(`notes ${holding}`); free += 5; },
    relocate: async (id, to) => { log.push(`move ${id} ${to} ${holding}`); if (id === 'B/r') throw new Error('drive pulled'); free += 50; return { note: 'after close' }; },
    deleteFromDisk: async () => {},
    enqueue: (gameValue) => { enqueued = gameValue.title; },
  };
  const fs = { exists: (p) => !/.(complete|part|resume)$/.test(p), removeAsync: async (p) => { log.push(`rm ${p} ${holding}`); free += 20; } };
  const runner = createRoomRunner({ queue, fs, deleteFile: async () => ({}), moveFile: async () => ({}), freeOf: async () => free, log: () => {} });
  const items = [
    { id: 'archive:x', tier: 'reclaim', bytes: 20, action: { type: 'path', path: '/data/downloads/archives/x.zip' } },
    { id: 'notes:y', tier: 'reclaim', bytes: 5, action: { type: 'deleteExtras', jobId: 'y' } },
    { id: 'relocate:B', tier: 'relocate', entryKey: 'B', bytes: 50, to: '/mnt/usb0', action: { type: 'relocate', entryKey: 'B', to: '/mnt/usb0' } },
    { id: 'relocate:A', tier: 'relocate', entryKey: 'A', bytes: 50, to: '/mnt/usb0', action: { type: 'relocate', entryKey: 'A', to: '/mnt/usb0' } },
    { id: 'relocate:C', tier: 'relocate', entryKey: 'C', bytes: 50, to: '/mnt/usb0', action: { type: 'relocate', entryKey: 'C', to: '/mnt/usb0' } },
  ];
  const plan = { target: '/data', need: 80, freeBefore: 10, items, tiers: { reclaim: items.slice(0, 2), relocate: items.slice(2), remove: [] } };
  const jobOf = (key) => ({ key, jobs: [{ id: `${key}/r`, role: 'game' }], files: [] });
  const state = await runner.run({ plan, ticked: new Set(items.map((item) => item.id)), entries: new Map(['A', 'B', 'C'].map((key) => [key, jobOf(key)])), then: { game: { title: 'GTA' }, release: {}, root: '/data' } });
  // 10 free, 80 needed: the archive (30), the notes (35), B fails, A (85): enough, so C runs beside downloads.
  assert.deepEqual(log, ['hold make room', 'rm /data/downloads/archives/x.zip true', 'notes true', 'move B/r /mnt/usb0 true', 'move A/r /mnt/usb0 true', 'release', 'move C/r /mnt/usb0 false']);
  assert.deepEqual(Object.fromEntries(Object.entries(state.items).map(([id, item]) => [id, item.state])), { 'archive:x': 'done', 'notes:y': 'done', 'relocate:B': 'failed', 'relocate:A': 'done', 'relocate:C': 'done' });
  assert.equal(state.items['relocate:B'].error, 'drive pulled');
  assert.equal(enqueued, 'GTA');
  assert.deepEqual([state.running, state.finished, state.startedDownload, state.notes], [false, true, 'GTA', ['after close']]);
});

test("the mount monitor: what ShadowMount has mounted, each game's health, its last launch; quiet while a download runs", async () => {
  const fs = memoryFs();
  fs.file('/data/homebrew/Here.exfat', 10);
  let busy = false;
  const state = { images: [listed('/mnt/usb0/homebrew/Gone.exfat', { mounted: true, source_available: false })], games: {
    PPSA00001: atRest('/data/homebrew/Here.exfat', 'PPSA00001', { last_access_time: 1760000000 }),
    PPSA00002: atRest('/mnt/usb0/homebrew/Gone.exfat', 'PPSA00002'),
    PPSA00003: atRest('/data/homebrew/Missing.exfat', 'PPSA00003'),
  } };
  const http = shadowMount(state);
  const launches = [];
  const monitor = createMountMonitor({ client: createShadowClient({ http, transferring: () => busy }), fs, parse: (value) => parseStamp(value), onLaunch: (title, at) => launches.push([title, at]), log: () => {} });
  const seen = await monitor.refresh();
  assert.deepEqual(Object.fromEntries(Object.entries(seen.titles).map(([title, health]) => [title, [health.mounted, health.problem]])), {
    PPSA00001: [false, null], PPSA00002: [true, 'sourceLost'], PPSA00003: [false, 'sourceMissing'],
  });
  assert.deepEqual(launches, [['PPSA00001', 1760000000e3]]);
  assert.deepEqual(monitor.mountedAmong(['/mnt/usb0/homebrew/Gone.exfat'], '/mnt/usb0').length, 1);
  busy = true;
  const calls = http.calls.length;
  await monitor.refresh();
  assert.equal(http.calls.length, calls, 'not asked while a download holds the network; the last answer stays');
  assert.equal(monitor.snapshot().titles.PPSA00002.problem, 'sourceLost');
});

test('versions: 0.1.1 beta 4 is newer than beta 3 and older than 0.1.1', () => {
  assert.equal(newer('0.1.1-beta.4', '0.1.1-beta.3'), true);
  assert.equal(newer('v0.1.1', '0.1.1-beta.4'), true);
});

test('a set of images unpacked into one folder moves image by image, and the emptied folder goes', async () => {
  const state = { images: [], games: {}, scanPaths: ['/data/homebrew'] };
  const fs = withCopies(memoryFs());
  fs.mkdir('/mnt/usb0');
  const http = withSettings(shadowMount(state), state);
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'Game-Update-1.05.exfat': 300, 'Game.exfat': 900 }), http });
  const id = queue.enqueue(game, image('Game.zip', 500), '/data');
  await settle(queue, id);
  const dir = '/data/homebrew';
  state.games.PPSA01234 = atRest(`${dir}/Game.exfat`);
  state.images = [listed(`${dir}/Game.exfat`), listed(`${dir}/Game-Update-1.05.exfat`)];
  await queue.syncInstalls(id);
  assert.equal(queue.snapshot()[0].state, 'installed');
  await queue.relocate(id, '/mnt/usb0');
  const usb = '/mnt/usb0/homebrew';
  assert.ok(fs.exists(`${usb}/Game.exfat`) && fs.exists(`${usb}/Game-Update-1.05.exfat`));
  assert.ok(!fs.exists(`${dir}/Game.exfat`) && !fs.exists(`${dir}/Game-Update-1.05.exfat`), 'the originals are gone');
  assert.ok(fs.exists(dir), 'homebrew/ itself stays');
  assert.deepEqual(queue.snapshot()[0].artifact.images, [`${usb}/Game.exfat`, `${usb}/Game-Update-1.05.exfat`]);
  assert.deepEqual(state.manual, [`${usb}/Game.exfat`, `${usb}/Game-Update-1.05.exfat`]);
});

test('versions: 0.2.0 is newer than every 0.1.1 beta and 0.1.1, and the app now reports 1.0', async () => {
  assert.equal(newer('v0.2.0', '0.1.1-beta.4'), true);
  assert.equal(newer('v0.2.0', '0.1.1'), true);
  assert.equal(newer('0.1.1-beta.4', '0.2.0'), false);
  const { VERSION, VERSION_LABEL } = await load('app/version.js');
  assert.deepEqual([VERSION, VERSION_LABEL], ['1.0.2', '1.0.2']);
});


// ---- 0.2.1 beta 1: installing updates (release assets, the network lent while idle, staging, the updater) ----
const { describe: describeRelease, contentVersionOf, ASSETS } = await load('app/state/updater.js');
const { createAutoUpdater, STAGING, IMAGE_NAME } = await load('app/state/auto-update.js');
const { VERSION, TITLE_ID } = await load('app/version.js');

const SHA = (c) => c.repeat(64);
const releaseJson = (overrides = {}) => ({
  tag_name: 'v0.5.1', html_url: 'https://github.com/JVK3R/JobeesLair/releases/tag/v0.5.1', body: 'notes', published_at: '2026-10-20T00:00:00Z',
  assets: [
    { name: 'JobeesLair.exfat', size: 5000, digest: `sha256:${SHA('a')}`, browser_download_url: 'https://github.com/JVK3R/JobeesLair/releases/download/v0.5.1/JobeesLair.exfat' },
    { name: 'update.zip', size: 300, digest: `sha256:${SHA('b')}`, browser_download_url: 'https://github.com/JVK3R/JobeesLair/releases/download/v0.5.1/update.zip' },
  ],
  ...overrides,
});

test('versions: 0.5.0 is newer than 0.4.1 and every 0.5.0 pre-release, and older than 0.5.1; 1.0 is newer than 0.5.7, every 0.5.8 pre-release and 1.0 Pre Release 1', () => {
  assert.equal(VERSION, '1.0.2');
  assert.equal(newer(VERSION, '0.5.7'), true, 'it is newer than 0.5.7');
  assert.equal(newer('v0.5.7', VERSION), false, 'so 0.5.7 is not offered to it');
  assert.equal(newer('v1.0.1', '1.0.0'), true, '1.0.1 is offered to 1.0');
  assert.equal(newer('v1.0.0', VERSION), false, '1.0 is never offered to it');
  assert.equal(newer('v0.5.8', VERSION), false, 'an old 0.5.8 never is');
  assert.equal(newer('v1.0.1', VERSION), false, 'nor to a build after it');
  assert.equal(newer('v1.0.2', '1.0.2-pre.10'), true, '1.0.2 is offered to its pre-releases');
  assert.equal(newer('v1.0.2', VERSION), false, 'and never to itself');
  assert.equal(newer('v1.0.0', '1.0.0-pre.1'), true, '1.0 is offered to 1.0 Pre Release 1 testers');
  assert.equal(newer('v1.0.0-pre.1', '0.5.8-pre.1'), true, '1.0 Pre Release 1 is offered to 0.5.8 Pre Release 1 testers');
  assert.equal(newer(VERSION, '0.5.6'), true, 'it is newer than 0.5.6');
  assert.equal(newer('v0.5.6', VERSION), false, 'so 0.5.6 is not offered to it');
  assert.equal(newer(VERSION, '0.5.5'), true, 'it is newer than 0.5.5');
  assert.equal(newer('v0.5.6', '0.5.6-pre.1'), true, '0.5.6 is offered to its testers');
  assert.equal(newer(VERSION, '0.5.4'), true, 'it is newer than 0.5.4');
  assert.equal(newer('v0.5.4', VERSION), false, 'so 0.5.4 is not offered to it');
  assert.equal(newer('v0.5.5', VERSION), false, 'not to itself');
  assert.equal(newer('v0.5.5', '0.5.5-pre.1'), true, '0.5.5 is offered to its testers');
  assert.equal(newer(VERSION, '0.5.3'), true, 'it is newer than 0.5.3');
  assert.equal(newer('v0.5.3', VERSION), false, 'so 0.5.3 is not offered to it');
  assert.equal(newer('v0.5.3', '0.5.3-pre.1'), true, '0.5.3 was offered to its testers');
  assert.equal(newer('v0.5.4', '0.5.4-pre.1'), true, '0.5.4 was offered to its testers');
  assert.equal(contentVersionOf(VERSION), '02.000.002', 'the package version leaves the pre-release part out');
  assert.equal(newer('v0.5.2', '0.5.2-pre.1'), true, '0.5.2 was offered to its pre-release testers');
  assert.equal(newer('0.5.2', '0.5.1'), true, 'and to 0.5.1');
  assert.equal(newer(VERSION, '0.5.0'), true, 'it is newer than 0.5.0');
  assert.equal(newer('v0.5.1', '0.5.1-pre.2'), true, '0.5.1 was offered to its pre-release testers');
  assert.equal(contentVersionOf('0.5.1'), '01.005.001');
  assert.equal(newer('v0.5.0', '0.5.0-pre.4'), true, 'testers on Pre Release 4 are offered 0.5.0');
  assert.equal(newer('0.5.0', '0.4.1'), true, 'and so is everyone on 0.4.1');
  assert.equal(newer('v0.5.1', '0.5.0'), true, '0.5.1 will be offered to 0.5.0');
  assert.equal(contentVersionOf('0.5.0'), '01.005.000');
  assert.equal(newer('0.2.1-beta.1', '0.2.0'), true);
  assert.equal(newer('v0.2.1', '0.2.1-beta.1'), true);
  assert.equal(newer('0.2.0', '0.2.1-beta.1'), false);
  assert.equal(contentVersionOf('0.2.1-beta.1'), '01.002.001');
  assert.equal(contentVersionOf('0.2.1'), '01.002.001', 'the beta and the release share one package version');
  assert.equal(contentVersionOf('0.2.3'), '01.002.003');
  assert.equal(newer('v0.2.3', '0.2.1'), true);
  assert.equal(newer('0.3.0-beta.1', '0.2.3'), true);
  assert.equal(newer('v0.3.0', '0.3.0-beta.1'), true);
  assert.equal(contentVersionOf('0.3.0-beta.1'), '01.003.000');
  assert.equal(newer('0.4.0-pre.5', '0.3.0'), true, 'a 0.4.0 pre-release is newer than the published 0.3.0');
  assert.equal(newer('v0.4.0', '0.4.0-pre.5'), true, 'and older than 0.4.0 itself');
  assert.equal(newer('v0.4.0', '0.3.0'), true);
  assert.equal(contentVersionOf('0.4.0-pre.5'), '01.004.000', 'the pre-releases and 0.4.0 share one package version');
  assert.equal(contentVersionOf('0.4.0'), '01.004.000');
  assert.equal(newer('0.4.1-pre.1', '0.4.0'), true, 'a 0.4.1 pre-release is newer than the published 0.4.0');
  assert.equal(newer('v0.4.1', '0.4.1-pre.1'), true, 'and older than 0.4.1 itself');
  assert.equal(contentVersionOf('0.4.1-pre.1'), '01.004.001');
  assert.equal(contentVersionOf('0.4.1'), '01.004.001');
  assert.equal(newer('v0.4.1', '0.4.0'), true);
  assert.equal(contentVersionOf('0.2.0'), '01.002.000', "0.2.0's own package version");
  assert.equal(contentVersionOf('v1.10.2'), '02.010.002');
  assert.equal(contentVersionOf('99.0.0'), null);
  const app = JSON.parse(readFileSync(path.join(repo, 'app/app.json'), 'utf8'));
  assert.equal(app.version, contentVersionOf(VERSION), "app.json's package version is the version's");
  assert.equal(app.userAgent, `JobeesLair/${VERSION} (PS5)`);
});

test("release assets: offered only at the release's own download path, with GitHub's SHA-256 and a size", () => {
  const offered = describeRelease(releaseJson(), 'JVK3R/JobeesLair');
  assert.deepEqual(offered.assets, {
    image: { url: 'https://github.com/JVK3R/JobeesLair/releases/download/v0.5.1/JobeesLair.exfat', size: 5000, sha256: SHA('a') },
    zip: { url: 'https://github.com/JVK3R/JobeesLair/releases/download/v0.5.1/update.zip', size: 300, sha256: SHA('b') },
  });
  assert.deepEqual(Object.values(ASSETS), ['JobeesLair.exfat', 'update.zip']);
  const without = (change) => describeRelease(releaseJson({ assets: releaseJson().assets.map((asset) => asset.name === 'JobeesLair.exfat' ? change(asset) : asset) }), 'JVK3R/JobeesLair');
  assert.equal(without((asset) => ({ ...asset, digest: undefined })).assets, null, 'no digest, nothing to check it against');
  assert.equal(without((asset) => ({ ...asset, digest: 'sha1:abc' })).assets, null);
  assert.equal(without((asset) => ({ ...asset, browser_download_url: 'https://evil.example/JobeesLair.exfat' })).assets, null, 'another host');
  assert.equal(without((asset) => ({ ...asset, browser_download_url: 'https://github.com/someone/fork/releases/download/v0.5.1/JobeesLair.exfat' })).assets, null, 'another repository');
  assert.equal(without((asset) => ({ ...asset, browser_download_url: asset.browser_download_url.replace('v0.5.1', 'v0.2.1') })).assets, null, "another release's file");
  assert.equal(without((asset) => ({ ...asset, size: '5000' })).assets, null);
  assert.equal(without((asset) => ({ ...asset, size: 0 })).assets, null);
  assert.equal(describeRelease(releaseJson({ assets: releaseJson().assets.slice(0, 1) }), 'JVK3R/JobeesLair').assets, null, 'both files, or neither');
  assert.equal(describeRelease(releaseJson({ assets: undefined }), 'JVK3R/JobeesLair').version, '0.5.1', 'still offered to read and install by hand');
});

test('the queue lends the network only while idle, and takes it back the moment a game download is queued', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads });
  let yielded = 0;
  const giveBack = queue.lendNetwork(() => { yielded++; });
  assert.equal(typeof giveBack, 'function');
  assert.equal(queue.transferring(), true, 'background ShadowMount requests stay off the borrowed network');
  assert.equal(queue.lendNetwork(() => {}), null, 'one borrower at a time');
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(yielded, 1, 'the borrower is asked to stop');
  assert.equal(downloads.requests.length, 0, 'the game download waits until the network is given back');
  assert.equal(queue.lendNetwork(() => {}), null, 'nothing is lent while a job is queued');
  giveBack();
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded');
  assert.equal(downloads.requests.length, 1);
  giveBack();
  const again = queue.lendNetwork(() => {});
  assert.equal(typeof again, 'function', 'idle again: lent again');
  again();
});

test('a request to ShadowMount that cannot wait asks the borrower to stop first', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs) });
  let giveBack;
  giveBack = queue.lendNetwork(() => giveBack());
  const order = [];
  await queue.quietNetwork('test', async () => { order.push(queue.transferring() ? 'still lent' : 'free'); });
  assert.deepEqual(order, ['free']);
});

// The install's world: a USB drive with the installed image, a fake download engine that publishes each file
// at its expected size (or fails as told), an extractor that unpacks update.zip's title folder.
function installWorld({ param: paramFields = {}, eboot = 2000, lendable = () => true, failures = {}, free = 1e12, located = '/mnt/usb0/homebrew/JobeesLair.exfat', armed = () => true, automatic = false, version = '0.5.0' } = {}) {
  // The running version: a released one older than the fake 0.5.1 release these tests install, whatever the app's own VERSION is.
  const fs = memoryFs();
  fs.mkdir('/mnt/usb0/homebrew');
  fs.file('/mnt/usb0/homebrew/JobeesLair.exfat', 4000);
  const saved = { value: {} };
  const world = { fs, requests: [], extracts: [], arms: [], yields: [], lendCalls: 0, notified: [], logs: [] };
  world.downloads = {
    enqueue(options) {
      world.requests.push(options);
      const file = options.destination.slice(options.destination.lastIndexOf('/') + 1);
      const listeners = new Set();
      let cancel;
      const done = new Promise((resolve, reject) => {
        cancel = () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
        setImmediate(() => {
          for (const listener of listeners) listener({ written: Math.floor(options.expectedBytes / 2) });
          setImmediate(() => {
            const failure = failures[file]?.shift?.();
            if (failure) return reject(new Error(failure));
            fs.file(options.destination, options.expectedBytes);
            fs.file(`${options.destination}.complete`, 0, 'receipt');
            resolve({ state: 'completed' });
          });
        });
      });
      done.catch(() => {});
      return { done, cancel: () => cancel(), subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
    },
  };
  world.archives = {
    extract(options) {
      world.extracts.push(options);
      return task(() => {
        const top = `${options.destination}/${TITLE_ID}`;
        fs.file(`${top}/sce_sys/param.json`, 0, JSON.stringify({ titleId: TITLE_ID, contentVersion: '01.005.001', ...paramFields }));
        if (eboot) fs.file(`${top}/eboot.bin`, eboot);
        return { artifacts: [] };
      });
    },
  };
  let lent = null;
  world.updater = createAutoUpdater({
    fs, downloads: world.downloads, archives: world.archives,
    lend: (onYield) => {
      world.lendCalls++;
      if (lent || !lendable()) return null;
      lent = { onYield };
      world.borrower = lent;
      return () => { lent = null; world.borrower = null; };
    },
    locate: async () => located,
    arm: (dir) => { world.arms.push(dir); return armed(); },
    freeBytes: async () => free,
    store: { get: () => saved.value, set: (next) => { saved.value = next; } },
    controlDir: '/data/JobeesLair/update', version, titleId: TITLE_ID,
    // A wait that lets the rest of the test run (an already-resolved promise would spin the loop forever).
    automatic: () => automatic, notify: (v) => world.notified.push(v), wait: () => new Promise((resolve) => setImmediate(resolve)), log: (line) => world.logs.push(line),
  });
  world.saved = saved;
  world.release = { ...describeRelease(releaseJson(), 'JVK3R/JobeesLair') };
  // A release one version past this build (0.5.1, package version 01.005.001), with its assets.
  world.until = async (test, limit = 500) => {
    for (let i = 0; i < limit; i++) {
      if (test(world.updater.state())) return world.updater.state();
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`never reached: ${JSON.stringify(world.updater.state())}`);
  };
  return world;
}
const STAGED = `/mnt/usb0/${STAGING}/0.5.1`;

test('0.5.3 install: what a check cut off earlier left (the extractor\'s staging) is cleared before update.zip is unpacked again', async () => {
  const world = installWorld();
  // The extractor refuses staging recorded for another download of update.zip ("Staging belongs to another extraction").
  world.fs.file(`${STAGED}/update.extracting/${TITLE_ID}/eboot.bin`, 10);
  world.fs.file(`${STAGED}/update.extracting-1.discard/x`, 1);
  const extract = world.archives.extract;
  world.archives.extract = (options) => world.fs.exists(`${options.destination}.extracting`)
    ? task(() => { throw new Error(`Archives.extract ${options.destination}: Staging belongs to another extraction; files preserved.`); })
    : extract(options);
  world.updater.download(world.release);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'ready', state.error);
  assert.ok(!world.fs.exists(`${STAGED}/update.extracting`) && !world.fs.exists(`${STAGED}/update.extracting-1.discard`));
});

test('0.5.3 install: update.zip waits while a game download is being extracted (one archive at a time), then is checked', async () => {
  const world = installWorld();
  const extract = world.archives.extract;
  let refused = 0;
  world.archives.extract = (options) => {
    if (refused < 3) {
      refused++;
      throw new Error('archives.extract: An archive task is already running; poll its completion first.');
    }
    return extract(options);
  };
  world.updater.download(world.release);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'ready', state.error);
  assert.equal(refused, 3);
});

test('install: both files download into staging on the installed image\'s drive, checked against their SHA-256; update.zip is unpacked, checked and removed', async () => {
  const world = installWorld();
  assert.equal(world.updater.download(world.release), true);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'ready', state.error);
  assert.deepEqual(world.requests.map(({ url, destination, sha256, expectedBytes, recoverCompleted }) => ({ url, destination, sha256, expectedBytes, recoverCompleted })), [
    { url: world.release.assets.zip.url, destination: `${STAGED}/update.zip`, sha256: SHA('b'), expectedBytes: 300, recoverCompleted: true },
    { url: world.release.assets.image.url, destination: `${STAGED}/${IMAGE_NAME}`, sha256: SHA('a'), expectedBytes: 5000, recoverCompleted: true },
  ]);
  assert.equal(IMAGE_NAME.endsWith('.exfat'), false, 'ShadowMount+ never takes the staged image for a second copy');
  assert.equal(world.extracts[0].destination, `${STAGED}/update`);
  assert.deepEqual(world.extracts[0].sources, [`${STAGED}/update.zip`]);
  assert.equal(world.fs.stat(`${STAGED}/${IMAGE_NAME}`).size, 5000);
  assert.ok(!world.fs.exists(`${STAGED}/update.zip`) && !world.fs.exists(`${STAGED}/update`), 'the zip and its unpacked copy are gone once checked');
  assert.equal(world.saved.value.target, '/mnt/usb0/homebrew/JobeesLair.exfat');
  assert.equal(world.saved.value.checked, true);
  assert.equal(state.written, 5300, 'progress counts both files');
  assert.deepEqual(world.notified, ['0.5.1']);
  assert.equal(world.borrower, null, 'the network is given back');
  assert.deepEqual(world.arms, [], 'nothing is armed without automatic installs');
});

test('install: a download that fails its SHA-256 check is tried again, then fails the install; nothing is staged', async () => {
  const world = installWorld({ failures: { [IMAGE_NAME]: ['Downloads.enqueue: SHA-256 mismatch', 'Downloads.enqueue: SHA-256 mismatch', 'Downloads.enqueue: SHA-256 mismatch', 'Downloads.enqueue: SHA-256 mismatch'] } });
  world.updater.download(world.release);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'failed');
  assert.match(state.error, /SHA-256 mismatch/);
  assert.equal(world.requests.filter((r) => r.destination.endsWith(IMAGE_NAME)).length, 4);
  assert.ok(!world.fs.exists(`${STAGED}/${IMAGE_NAME}`));
  assert.equal(world.borrower, null);
});

test('install: one failed try is retried and the install goes on', async () => {
  const world = installWorld({ failures: { [IMAGE_NAME]: ['connection reset'] } });
  world.updater.download(world.release);
  assert.equal((await world.until((s) => ['ready', 'failed'].includes(s.phase))).phase, 'ready');
});

for (const [name, fields, eboot, reason] of [
  ['another title', { titleId: 'PPSA12345' }, 2000, /is for PPSA12345, not PPSA99471/],
  ['another version', { contentVersion: '01.002.000' }, 2000, /is version 01\.002\.000, not 01.005.001/],
  ['no eboot.bin', {}, 0, /has no eboot\.bin/],
]) {
  test(`install: an update.zip for ${name} fails the check, and the image is never downloaded`, async () => {
    const world = installWorld({ param: fields, eboot });
    world.updater.download(world.release);
    const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
    assert.equal(state.phase, 'failed');
    assert.match(state.error, reason);
    assert.equal(world.requests.length, 1, 'only update.zip');
    assert.ok(!world.fs.exists(`${STAGED}/update`), 'its unpacked copy is removed');
  });
}

test('install: it waits while the queue needs the network, and steps aside when a game download is queued', async () => {
  let free = false;
  const world = installWorld({ lendable: () => free });
  world.updater.download(world.release);
  await world.until((s) => s.phase === 'waiting');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(world.requests.length, 0);
  free = true;
  await world.until(() => world.requests.length === 2);
  // The image is downloading: a game download is queued, the borrower is asked to yield.
  world.borrower.onYield();
  await world.until(() => world.requests.length === 3, 50);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'ready', 'the yield is not counted as a failure');
  assert.equal(world.requests.filter((r) => r.destination.endsWith(IMAGE_NAME)).length, 2, 'the image download started again after the yield');
});

test('install: not enough space on the drive fails before anything downloads, with the shortfall', async () => {
  const world = installWorld({ free: 1000 });
  world.updater.download(world.release);
  const state = await world.until((s) => s.phase === 'failed');
  assert.match(state.error, /needs \d+ bytes free on \/mnt\/usb0/);
  assert.equal(world.requests.length, 0);
});

test('install: an app not installed from a managed .exfat image is not replaced', async () => {
  for (const located of ['/mnt/usb0/homebrew/PPSA99058', '/user/app/PPSA99058/app.pkg', '']) {
    const world = installWorld({ located });
    world.updater.download(world.release);
    const state = await world.until((s) => s.phase === 'failed');
    assert.match(state.error, /not installed from an \.exfat image/);
  }
});

test('install: Restart to apply writes apply.txt for the updater and arms it; a failed arm withdraws it', async () => {
  const world = installWorld();
  world.updater.download(world.release);
  await world.until((s) => s.phase === 'ready');
  assert.deepEqual(world.updater.applyNow(), { ok: true });
  assert.deepEqual(world.arms, ['/data/JobeesLair/update']);
  assert.equal(world.fs.readFile('/data/JobeesLair/update/apply.txt'),
    `UPD1\nversion=0.5.1\ntarget=/mnt/usb0/homebrew/JobeesLair.exfat\nstaged=${STAGED}/${IMAGE_NAME}\nsize=5000\nrelaunch=1\n`);
  assert.equal(world.updater.state().phase, 'armed');
  const failing = installWorld({ armed: () => 'payload loader: connection refused' });
  failing.updater.download(failing.release);
  await failing.until((s) => s.phase === 'ready');
  assert.deepEqual(failing.updater.applyNow(), { ok: false, reason: 'payload loader: connection refused' });
  assert.ok(!failing.fs.exists('/data/JobeesLair/update/apply.txt'));
  assert.equal(failing.updater.state().phase, 'ready');
  assert.equal(failing.updater.state().error, 'payload loader: connection refused');
});

test('install: with automatic installs on, a found release downloads by itself and the updater is armed for the next close', async () => {
  const world = installWorld({ automatic: true });
  world.updater.offer(world.release);
  const state = await world.until((s) => s.phase === 'armed');
  assert.equal(state.phase, 'armed');
  assert.match(world.fs.readFile('/data/JobeesLair/update/apply.txt'), /relaunch=0\n$/);
  world.updater.disarm();
  assert.equal(world.updater.state().phase, 'ready');
  assert.ok(!world.fs.exists('/data/JobeesLair/update/apply.txt'), 'turned off: the request is withdrawn');
});

test('install: without automatic installs a found release only shows; cancel removes what was staged', async () => {
  const world = installWorld();
  world.updater.offer(world.release);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(world.requests.length, 0);
  world.updater.download(world.release);
  await world.until((s) => s.phase === 'ready');
  world.updater.cancel();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(world.updater.state().phase, 'idle');
  assert.ok(!world.fs.exists(STAGED));
  assert.deepEqual(world.saved.value, {});
});

test('install: the new build at launch says it started, cleans up its staging and reports the update', async () => {
  const world = installWorld({ version: '0.5.1' });
  world.saved.value = { phase: 'armed', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
  world.fs.file(`${STAGED}/leftover`, 1);
  world.fs.file('/data/JobeesLair/update/result.txt', 0, 'outcome=swapped\nversion=0.5.1\nreason=\n');
  world.updater.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(world.fs.readFile('/data/JobeesLair/update/booted.txt'), '0.5.1\n', 'the updater waits for this');
  assert.ok(world.fs.exists('/data/JobeesLair/update/result.txt'), 'the updater still watches: its result stays');
  assert.ok(!world.fs.exists(STAGED));
  assert.deepEqual(world.saved.value, {});
  assert.equal(world.updater.state().outcome.outcome, 'applied');
});

test('install: after a rollback the old build reports why; after a refusal the update stays ready (and is armed again when automatic)', async () => {
  const rolled = installWorld();
  rolled.saved.value = { phase: 'armed', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
  rolled.fs.file('/data/JobeesLair/update/result.txt', 0, 'outcome=rolledback\nversion=0.5.1\nreason=the new version closed before it finished starting\n');
  rolled.updater.start();
  assert.equal(rolled.updater.state().phase, 'failed');
  assert.equal(rolled.updater.state().outcome.reason, 'the new version closed before it finished starting');
  assert.ok(!rolled.fs.exists('/data/JobeesLair/update/result.txt'), 'read once');
  assert.equal(rolled.fs.readFile('/data/JobeesLair/update/booted.txt'), '0.5.0\n', 'the running build says it started');

  const refused = installWorld({ automatic: true });
  refused.saved.value = { phase: 'armed', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
  refused.fs.file(`${STAGED}/${IMAGE_NAME}`, 5000);
  refused.fs.file('/data/JobeesLair/update/result.txt', 0, 'outcome=refused\nversion=0.5.1\nreason=ShadowMount+ keeps the image mounted (persistent image mounts?)\n');
  refused.updater.start();
  assert.equal(refused.updater.state().phase, 'armed', 'automatic: armed again for the next close');
  assert.deepEqual(refused.arms, ['/data/JobeesLair/update']);

  const rebooted = installWorld();
  rebooted.saved.value = { phase: 'armed', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
  rebooted.fs.file(`${STAGED}/${IMAGE_NAME}`, 5000);
  rebooted.updater.start();
  assert.equal(rebooted.updater.state().phase, 'ready', 'armed, but the updater never ran (the console restarted): ready again');
  assert.equal(rebooted.updater.state().error, '');

  const gone = installWorld();
  gone.saved.value = { phase: 'ready', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
  gone.updater.start();
  assert.equal(gone.updater.state().phase, 'failed', 'the staged image was deleted: download it again');
});

test('install: a download cut off by closing the app resumes when the release is offered again', async () => {
  const world = installWorld();
  world.saved.value = { phase: 'downloading', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: world.release.assets.image, zip: world.release.assets.zip, checked: true };
  world.updater.start();
  assert.equal(world.updater.state().phase, 'paused');
  world.updater.offer(world.release);
  const state = await world.until((s) => ['ready', 'failed'].includes(s.phase));
  assert.equal(state.phase, 'ready');
  assert.deepEqual(world.requests.map((r) => r.destination), [`${STAGED}/${IMAGE_NAME}`], 'update.zip was already checked');
});

test('install: a newer release drops the files of the one before', async () => {
  const world = installWorld();
  world.saved.value = { phase: 'ready', version: '0.2.1-beta.1x', staging: `/mnt/usb0/${STAGING}/old`, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 1 } };
  world.fs.file(`/mnt/usb0/${STAGING}/old/${IMAGE_NAME}`, 1);
  world.fs.file('/data/JobeesLair/update/apply.txt', 0, 'old');
  world.updater.download(world.release);
  await world.until((s) => s.phase === 'ready');
  assert.ok(!world.fs.exists(`/mnt/usb0/${STAGING}/old`));
  assert.ok(!world.fs.exists('/data/JobeesLair/update/apply.txt'));
});


// ---- 0.2.1 beta 1: the Settings freeze (feed refreshes in slices, no re-render without a change) ----
const feedFormat = await load('app/state/feed-format.js');
const sampleFeed = (count) => ({
  version: 1, name: 'Sample feed', mirrors: ['https://mirror.example.com/feed.json'],
  games: Array.from({ length: count }, (_, i) => ({
    id: `PPSA${String(10000 + i).padStart(5, '0')}`, title: `Sample Game ${i}`, description: 'A game. '.repeat(20),
    releases: [{ name: `Sample Game ${i} v1.00`, url: `https://example.com/files/${i}/game.exfat`, size: '42 GB' }],
  })),
});

// A clock that moves 1 ms each time it is read, for the paced steps' 6 ms of work between frames.
async function withSteppingClock(run) {
  const realNow = Date.now;
  let clock = 0;
  Date.now = () => clock++;
  try {
    return await run();
  } finally {
    Date.now = realNow;
  }
}

test('feeds: the paced check gives exactly what the one-shot check gives, a frame after each 6 ms of it', async () => {
  const document = sampleFeed(1600);
  const once = feedFormat.parseFeed(document, 'https://example.com/feed.json');
  let pauses = 0;
  const paced = await withSteppingClock(() => feedFormat.parseFeedAsync(document, 'https://example.com/feed.json', async () => { pauses++; }));
  assert.deepEqual(paced, once);
  assert.equal(once.games.length, 1500, 'the 1500-game cap holds');
  // Steps of 4 games, one clock read each: a frame after every 6 of them.
  assert.equal(pauses, Math.floor(1500 / 4 / 6));
  // On the real clock a fast check needs few frames or none, and gives the same.
  assert.deepEqual(await feedFormat.parseFeedAsync(document, 'https://example.com/feed.json', async () => {}), once);
  await assert.rejects(feedFormat.parseFeedAsync({ version: 2 }, 'https://example.com/feed.json', async () => {}), /Not a catalog feed/);
});

test('feeds: the paced hash is the same key, a frame after each 6 ms of it', async () => {
  const text = JSON.stringify(feedFormat.feedDocument(feedFormat.parseFeed(sampleFeed(1500), 'https://example.com/feed.json')));
  let pauses = 0;
  const key = await withSteppingClock(() => feedFormat.stableKeyAsync(text, async () => { pauses++; }));
  assert.equal(key, feedFormat.stableKey(text));
  assert.ok(pauses > 0 && pauses < text.length / 4096, `${pauses} frames for ${Math.ceil(text.length / 4096)} slices`);
  // The hash before it came in steps (0.2.0): cache file names and release ids must stay the same.
  function before(value) {
    let first = 2166136261, second = 5381;
    for (let index = 0; index < value.length; index++) {
      first = Math.imul(first ^ value.charCodeAt(index), 16777619);
      second = Math.imul(second, 33) ^ value.charCodeAt(index);
    }
    return `${(first >>> 0).toString(16)}${(second >>> 0).toString(16)}`;
  }
  for (const value of ['', 'https://example.com/feed.json', 'é漢字🎮', text]) assert.equal(feedFormat.stableKey(value), before(value));
});

test("feeds: a refresh writes the cache whole, readable as before, without stringifying the document twice", async () => {
  const src = readFileSync(path.join(repo, 'app/state/feeds.js'), 'utf8');
  assert.match(src, /feed = await parseFeedTextAsync\(decoded, url, nextFrame\);\s+decoded = null;/, '1.0: the text read a game at a time, never parsed whole (feed-text.test.mjs)');
  assert.match(src, /let text = await feedDocumentTextAsync\(feed, nextFrame\);\s+feed = null;/, 'the cache text made a game at a time, with frames between, the feed let go before the hash and the write');
  assert.match(src, /FileSystem\.appendFile\(temporary, text\);/, 'the text written as it is, never joined into a second copy');
  const format = await load('app/state/feed-format.js');
  const parsed = format.parseFeed(sampleFeed(40), 'https://example.com/feed.json');
  assert.equal(format.feedDocumentText(parsed), JSON.stringify(format.feedDocument(parsed)), 'the same text as before, piece by piece');
  const consumed = sampleFeed(40);
  assert.deepEqual(format.parseFeed(consumed, 'https://example.com/feed.json', { consume: true }), parsed, 'consuming parses the same');
  assert.ok(consumed.games.every((game) => game === null), 'and lets every raw game go');
  const kept = sampleFeed(40);
  format.parseFeed(kept, 'https://example.com/feed.json');
  assert.ok(kept.games.every((game) => game !== null), 'without it the document is left as it was');
  assert.match(src, /await stableKeyAsync\(text, nextFrame\)/);
  const cache = { url: 'u', from: 'u', hash: 'h', fetchedAt: 't', name: 'n', games: 1, skipped: 0, mirrors: [] };
  const text = JSON.stringify({ version: 1, games: [] });
  const written = `${JSON.stringify(cache).slice(0, -1)},"document":${text}}`;
  assert.deepEqual(JSON.parse(written), { ...cache, document: JSON.parse(text) });
});

test('feeds: a copy the server tags with the ETag the cache has is not read, checked, hashed or written again', async () => {
  const core = await import('@ps5-react/core');
  const feeds = await load('app/state/feeds.js');
  const kept = { ...core.FileSystem, request: core.Http.request };
  const files = new Map();
  const caches = () => [...files].filter(([file]) => file.includes('/feeds/'));
  core.FileSystem.writeFile = (file, text) => files.set(file, text);
  core.FileSystem.appendFile = (file, text) => files.set(file, (files.get(file) ?? '') + text);
  core.FileSystem.rename = (from, to) => { files.set(to, files.get(from)); files.delete(from); };
  core.FileSystem.mkdir = () => {};
  const body = JSON.stringify(sampleFeed(30));
  let reads = 0, etag = '"v1"';
  // (1.0: the catalog's edits and the details it lacks are asked for too; none here)
  core.Http.request = async (url) => /\/(?:edits|meta)\.jlx$/.test(url) ? { ok: false, status: 404, headers: {}, text: async () => '' } : ({ ok: true, status: 200, headers: { etag }, text: async () => { reads++; return body; } });
  try {
    await feeds.refreshFeeds();
    assert.equal(reads, 1);
    assert.equal(caches().length, 1);
    assert.equal(JSON.parse(caches()[0][1]).etag, '"v1"', 'the cache keeps the ETag');
    assert.equal(JSON.parse(caches()[0][1]).document.games.length, 30, '0.5.8: written in pieces, it reads back whole');
    files.clear();
    await feeds.refreshFeeds();
    assert.equal(reads, 1, 'the same copy is not read again');
    assert.equal(caches().length, 0, 'nor written');
    assert.equal(feeds.feedsSnapshot([feeds.LIVE_FEED])[0].state, 'ok');
    etag = '"v2"';
    await feeds.refreshFeeds();
    assert.equal(reads, 2, 'a new copy is read');
    assert.equal(JSON.parse(caches()[0][1]).etag, '"v2"');
    // A weak ETag does not name one exact copy: every refresh reads it.
    etag = 'W/"v2"';
    await feeds.refreshFeeds();
    await feeds.refreshFeeds();
    assert.equal(reads, 4);
  } finally {
    Object.assign(core.FileSystem, { writeFile: kept.writeFile, appendFile: kept.appendFile, rename: kept.rename, mkdir: kept.mkdir });
    core.Http.request = kept.request;
  }
});

test('settings: the companion card reads the server once a second for all its viewers and draws only on a change', () => {
  const src = readFileSync(path.join(repo, 'app/companion/service.js'), 'utf8');
  assert.match(src, /if \(sameState\(shown, next\)\) return;/);
  assert.match(src, /if \(!reading\) reading = setInterval\(readState, 1e3\)/);
  assert.doesNotMatch(src, /const id = setInterval\(update, 1e3\)/, 'no timer per card');
});

test('settings: nothing in a render asks the console for its device info or user', () => {
  for (const file of ['app/ui/Settings.jsx', 'app/i18n/index.js', 'app/game/SourcePicker.jsx', 'app/state/downloads.js'])
    assert.doesNotMatch(readFileSync(path.join(repo, file), 'utf8'), /DeviceInfo\.get\(\)/, file);
  const themes = readFileSync(path.join(repo, 'app/ui/themes.js'), 'utf8');
  assert.match(themes, /var userName = \(\) => name;/);
});

test('the one thank-you (0.5.6): after the fifth finished download, once, with the count kept in settings.json', async () => {
  const SETTINGS = '/download0/JobeesLair/settings.json';
  globalThis.__stubFiles = new Map([[SETTINGS, JSON.stringify({ language: 'de' })]]);
  try {
    const { countFinished } = await load('app/state/thanks.js');
    const said = Array.from({ length: 8 }, () => countFinished());
    assert.deepEqual(said, [false, false, false, false, true, false, false, false]);
    assert.deepEqual(JSON.parse(globalThis.__stubFiles.get(SETTINGS)), { language: 'de', thanked: true }, 'the other settings stay; the count goes');
  } finally {
    delete globalThis.__stubFiles;
  }
  const toast = readFileSync(path.join(repo, 'app/ui/DownloadToast.jsx'), 'utf8');
  assert.match(toast, /if \(next\.kind === "complete" && countFinished\(\)\) thanks\.current = true;/, 'only a finished download counts');
  assert.match(toast, /nav\.focusLater\("settings:support"\)/, 'R2 opens Settings on Support development');
});

test('settings: the support panel is opt-in, says nothing is locked, and its QR code reads as the page', () => {
  const settings = readFileSync(path.join(repo, 'app/ui/Settings.jsx'), 'utf8');
  assert.match(settings, /support \? \/\* @__PURE__ \*\/ \(0, jsx\)\(SupportPanel, \{ onClose:/, 'shown only once its row is opened');
  // Opening it gives it focus, so the whole code scrolls into view and stays there to be scanned.
  assert.match(settings, /if \(!support\) focusLater\("settings:support:qr"\)/);
  assert.match(settings, /focusKey: "settings:support:qr"/);
  // 1.0: jobees.org's Support screen: donations are crypto only (0.5.6 to 0.5.8 had Ko-fi), and never for servers.
  assert.match(settings, /var SUPPORT_URL = "https:\/\/jobees\.org\/#support"/);
  assert.doesNotMatch(en['settings.support.note'], /server|hosting/i);
  assert.match(en['phone.support.note'], /Crypto only/);
  assert.match(en['settings.support.free'], /Nothing in Jobee'sLair is locked/);
  assert.match(en['settings.support.detail'], /Optional/);
  const png = readFileSync(path.join(repo, 'app/assets/support-qr.png'));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [222, 222], 'exactly its on-screen size: 37 modules of 6 px, no scaling');
  assert.match(settings, /style: \{ width: 222, height: 222 \}/);
  const funding = readFileSync(path.join(repo, '.github/FUNDING.yml'), 'utf8');
  // The repository's Sponsor button: jobees.org's Support page (crypto only), no Ko-fi.
  assert.match(funding, /^custom: \["https:\/\/jobees\.org\/#support"\]$/m);
  assert.doesNotMatch(funding, /ko_fi/);
  assert.doesNotMatch(funding, /buy_me_a_coffee/);
});

// ---- link health: a download's own 404 (download-queue.js reportLink → state/link-health.js) ----
const { createLinkHealth, onLinkReport } = await load('app/state/link-health.js');

test("links: a download that fails with 404 reports its link, falls over to the mirror, and the dead link is ranked last (still listed) on the next pick", async () => {
  const fs = memoryFs();
  const reports = [];
  const off = onLinkReport((url, message) => reports.push([url, message]));
  const base = engine(fs);
  const downloads = {
    requests: base.requests,
    enqueue(options) {
      if (options.url.includes('gone.example.com')) {
        base.requests.push(options);
        return task(() => { throw new Error(`Downloads.enqueue ${options.destination}: HTTP 404`); });
      }
      return base.enqueue(options);
    },
  };
  try {
    const queue = queueWith({ fs, downloads });
    const dead = image('Game.exfat');
    dead.url = 'https://gone.example.com/Game.exfat';
    const mirror = { ...image('Game.exfat'), id: 'mirror', provider: 'mirror', url: 'https://mirror.example.com/Game.exfat' };
    const id = queue.enqueue(game, dead, '/data', [mirror]);
    const job = await settle(queue, id);
    assert.equal(job.release.url, mirror.url, 'the mirror took over');
    assert.deepEqual(reports, [['https://gone.example.com/Game.exfat', 'HTTP 404']]);
    const health = createLinkHealth({ http: { request: async () => ({ status: 200 }) }, store: { get: () => null, set() {} }, wait: async () => {} });
    for (const [url, message] of reports) health.report(url, message);
    const shown = health.overlay([dead, mirror]);
    assert.equal(describeSource(shown[0]).group, 'direct', 'still listed, as 0.1.0 listed every link');
    assert.equal(shown[0].linkHealth.status, 'dead');
    assert.equal(preferredRelease(shown), 1);
  } finally {
    off();
  }
});

// ---- a release that does not say its size: the room is checked once the server does ----
function sizedLater(fs, total) {
  // An engine that reports the file's size on its first progress, then runs until cancelled or `finish()`.
  const state = { cancelled: false, requests: [] };
  state.enqueue = (options) => {
    state.requests.push(options);
    let finish, fail;
    const done = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
    state.finish = () => {
      fs.remove(`${options.destination}.part`);
      fs.file(options.destination, total);
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      finish({ written: total, total });
    };
    return {
      done,
      cancel: () => { state.cancelled = true; fail(Object.assign(new Error('cancelled'), { name: 'AbortError' })); },
      subscribe: (listener) => { setImmediate(() => listener({ state: 'downloading', written: 0, total, received: 0, connections: 8, bytesPerSecond: 0 })); return () => {}; },
    };
  };
  return state;
}

test('unknown size: once the server reports 50 GB and the drive has 20 GB, the download stops with "Not enough space" (no failover, partial kept)', async () => {
  const fs = memoryFs();
  fs.diskUsage = () => ({ total: 1e12, free: 20e9 });
  const downloads = sizedLater(fs, 50e9);
  const queue = queueWith({ fs, downloads });
  const sizeless = { ...image('Big.exfat'), sizeBytes: null };
  const mirror = { ...image('Big.exfat'), id: 'mirror', provider: 'mirror', url: 'https://mirror.example.com/Big.exfat', sizeBytes: null };
  const id = queue.enqueue(game, sizeless, '/data', [mirror]);
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.match(job.error, /^Not enough space on \/data: needs 50 GB, 20 GB free$/);
  assert.equal(downloads.cancelled, true, 'stopped before the drive filled');
  assert.equal(downloads.requests.length, 1, 'no failover: another host would need the same room');
  assert.equal(job.release.url, sizeless.url);
});

test('unknown size: when the reported size fits, the download carries on', async () => {
  const fs = memoryFs();
  fs.diskUsage = () => ({ total: 1e12, free: 80e9 });
  const downloads = sizedLater(fs, 50e9);
  const queue = queueWith({ fs, downloads });
  const id = queue.enqueue(game, { ...image('Big.exfat'), sizeBytes: null }, '/data', []);
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(downloads.cancelled, false);
  assert.equal(queue.snapshot().find((item) => item.id === id).total, 50e9);
  downloads.finish();
  const job = await settle(queue, id);
  assert.notEqual(job.state, 'failed', job.error);
});

// ---- the updater loop: a release whose build is not the version its tag says ----
test('install: a swapped-in release that starts as another version fails once with why, and is never fetched by itself again', async () => {
  // The swap happened (result says 0.5.1 swapped/applied), but the build that started reports this VERSION.
  for (const outcome of ['swapped', 'applied']) {
    const world = installWorld({ automatic: true });
    world.saved.value = { phase: 'armed', version: '0.5.1', staging: STAGED, target: '/mnt/usb0/homebrew/JobeesLair.exfat', image: { size: 5000 } };
    world.fs.file('/data/JobeesLair/update/result.txt', 0, `outcome=${outcome}\nversion=0.5.1\nreason=\n`);
    world.fs.file('/data/JobeesLair/update/apply.txt', 0, 'UPD1\n');
    world.updater.start();
    const state = world.updater.state();
    assert.equal(state.phase, 'failed', outcome);
    assert.match(state.error, /^The 0\.5\.1 update started as version 0\.5\.0: the release's files are not the version it says/);
    assert.equal(world.saved.value.mismatched, '0.5.1');
    assert.ok(!world.fs.exists('/data/JobeesLair/update/apply.txt'), 'nothing left armed');
    assert.deepEqual(world.arms, [], 'not armed again');
    // The daily check finds the same release: with automatic installs on, it is shown, not downloaded.
    world.updater.offer(world.release);
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(world.requests, [], `${outcome}: no download loop`);
    // The gamer can still ask for it.
    assert.equal(world.updater.download(world.release), true);
    const asked = await world.until((s) => ['ready', 'armed', 'failed'].includes(s.phase));
    assert.equal(asked.phase, 'armed', asked.error || 'automatic: armed for the next close');
  }
});

test('install: the set-aside version does not hold back the next release', async () => {
  const world = installWorld({ automatic: true, param: { contentVersion: '01.005.002' } });
  world.saved.value = { phase: 'failed', version: '0.5.1', mismatched: '0.5.1', error: 'x' };
  const next = { ...world.release, version: '0.5.2', assets: {
    image: { ...world.release.assets.image, url: world.release.assets.image.url.replace('v0.5.1', 'v0.5.2') },
    zip: { ...world.release.assets.zip, url: world.release.assets.zip.url.replace('v0.5.1', 'v0.5.2') } } };
  world.updater.offer(next);
  const done = await world.until((s) => ['ready', 'armed', 'failed'].includes(s.phase) && s.version === '0.5.2');
  assert.equal(done.phase, 'armed', done.error);
  assert.equal(world.requests.length, 2, 'the newer release downloaded by itself');
});

test('boot confirmation: the installer starts once, from Boot, before the startup notice; App remounts do not redo it', () => {
  const index = readFileSync(path.join(repo, 'app/index.jsx'), 'utf8');
  const update = readFileSync(path.join(repo, 'app/state/update.js'), 'utf8');
  const boot = index.slice(index.indexOf('function Boot()'));
  assert.match(boot, /useEffect\)\(\(\) => startInstaller\(\), \[\]\)/, 'Boot starts the installer on its first render');
  assert.ok(boot.indexOf('startInstaller()') < boot.indexOf('Entrance,'), 'before the startup notice is involved');
  assert.match(update, /if \(installerStarted\) return;\s*installerStarted = true;/, 'once per launch');
  assert.match(update, /function startUpdateChecks\(\) \{\s*startInstaller\(\);/, 'the update checks rely on it, not repeat it');
});

// ---- 0.3.0 beta 1: what a release is (release-sets.js releaseType; 1.0: no firmware verdict on it) ----
const { releaseType, withReleaseTypes } = await load('app/state/release-sets.js');
const { createReleaseCache } = await load('app/state/release-cache.js');
const firmwareModule = await load('app/state/firmware.js');

test('release types: images, folder dumps, backports and FPKGs are told apart; FFPKG is never mistaken for FPKG; no firmware verdict (1.0)', () => {
  const type = (release, platform = 'ps5') => { const t = releaseType(release, platform); assert.equal('compatible1360' in t, false, '1.0: every kind runs'); return [t.dumpType, t.imageFormat]; };
  assert.deepEqual(type({ format: 'exfat', filename: 'Game.exfat' }), ['image', 'exfat']);
  assert.deepEqual(type({ format: 'ffpkg', filename: 'Game.ffpkg' }), ['image', 'ffpkg']);
  assert.deepEqual(type({ format: 'ffpfsc', filename: 'Game.ffpfsc' }), ['image', 'ffpfs']);
  assert.deepEqual(type({ format: 'pkg', filename: 'PPSA01234-game.pkg' }), ['fpkg', null]);
  assert.deepEqual(type({ format: 'pkg', filename: 'CUSA01234-game.pkg' }, 'ps4'), ['fpkg', null]);
  assert.deepEqual(type({ format: 'rar', label: 'USA Folder Dump - Direct', filename: 'Game.rar' }), ['folder', null]);
  assert.deepEqual(type({ format: 'rar', label: 'USA Base - Direct', url: 'https://h.example/Game_ShadowMount.rar', filename: 'x.rar' }), ['folder', null]);
  assert.deepEqual(type({ format: 'zip', filename: 'Game.exfat.zip' }), ['image', 'exfat'], 'an archive of an image');
  assert.deepEqual(type({ format: 'rar', label: 'USA FFPKG - Direct', filename: 'Game.rar' }), ['image', 'ffpkg'], 'FFPKG is an image');
  assert.deepEqual(type({ format: 'rar', filename: 'Game.ffpkg.rar' }), ['image', 'ffpkg']);
  assert.deepEqual(type({ format: 'rar', label: 'USA Base FPKG - Direct', filename: 'Game.rar' }), ['fpkg', null]);
  assert.deepEqual(type({ format: 'rar', filename: 'Game.pkg.rar' }), ['fpkg', null]);
  assert.deepEqual(type({ format: 'zip', label: 'USA Backport (v01.10) - Direct', filename: 'Game-Backport.zip' }, 'ps4'), ['backport', null]);
  assert.equal(releaseType({ format: 'zip', label: 'USA Backport (v01.10)' }, 'ps4').platform, 'ps4');
  assert.deepEqual(type({ format: 'rar', filename: 'Game.rar' }), ['unknown', null], 'nothing says: nothing claimed');
  assert.deepEqual(type({ format: 'binary', filename: 'download' }), ['unknown', null]);
  assert.deepEqual(type({ format: 'archive-set', label: 'USA Base · 3 parts', parts: [{ number: 1, sources: [{ filename: 'Game.ShadowMount.part1.rar' }] }] }), ['folder', null], "a set, by its parts' names");
  assert.deepEqual(type({ format: 'exfat', filename: 'Game%20exFAT.exfat' }), ['image', 'exfat']);
});

test('firmware: the 11.60 fake-package rule is gone (1.0: fake packages run with kstuff)', () => {
  assert.equal('ps5FakePackagesLaunch' in firmwareModule, false);
});

test('ranking: a PS5 FPKG is no longer pushed behind a folder dump: the faster host comes first (1.0)', () => {
  const fpkg = { id: 'f', provider: 'archive.org', url: 'https://archive.org/download/x/PPSA01234-game.pkg', format: 'pkg', filename: 'PPSA01234-game.pkg', label: 'USA Base (v01.00) - Direct' };
  const dump = { id: 'd', provider: 'mirror.example', url: 'https://mirror.example/Game.rar', format: 'rar', filename: 'Game.rar', label: 'USA Folder Dump (v01.00) - Direct' };
  assert.equal(preferredRelease(withReleaseTypes([fpkg, dump], 'ps5')), 0);
  assert.equal(preferredRelease(withReleaseTypes([dump, fpkg], 'ps5')), 1);
  const image = { id: 'i', provider: 'mirror.example', url: 'https://mirror.example/Game.exfat', format: 'exfat', filename: 'Game.exfat', label: 'USA (v01.00)' };
  assert.equal(preferredRelease(withReleaseTypes([fpkg, image], 'ps5')), 1, 'a disk image still comes before a package or archive');
});

test('release cache: every release carries its type, the platform from the title ID', () => {
  const files = {
    'data/releases/PPSA01234.json': [{ id: 'a', provider: 'h', url: 'https://h.example/PPSA01234.pkg', format: 'pkg', filename: 'PPSA01234.pkg', label: 'Base' }],
    'data/releases/CUSA01234.json': [{ id: 'b', provider: 'h', url: 'https://h.example/CUSA01234.pkg', format: 'pkg', filename: 'CUSA01234.pkg', label: 'Base' }],
  };
  const cache = createReleaseCache((file) => JSON.stringify(files[file]));
  const [ps5] = cache('data/releases/PPSA01234.json');
  const [ps4] = cache('data/releases/CUSA01234.json');
  assert.deepEqual([ps5.dumpType, ps5.platform], ['fpkg', 'ps5']);
  assert.deepEqual([ps4.dumpType, ps4.platform], ['fpkg', 'ps4']);
});

test('release types: words joined by underscores count (Game_ShadowMount, Folder_Dump, exFAT_v1)', () => {
  const type = (release) => releaseType(release, 'ps5').dumpType;
  assert.equal(type({ format: 'rar', filename: 'Game_Folder_Dump.rar' }), 'folder');
  assert.equal(type({ format: 'zip', filename: 'Game_exFAT_v1.zip' }), 'image');
  assert.equal(type({ format: 'rar', filename: 'Game_FPKG_v1.rar' }), 'fpkg');
  assert.equal(type({ format: 'rar', filename: 'Game_FFPKG_v1.rar' }), 'image');
  assert.equal(type({ format: 'rar', filename: 'Packages.rar' }), 'unknown', '"pkg" inside a word is not a package');
  assert.equal(type({ format: 'rar', label: 'Exfatigue Edition', filename: 'Game.rar' }), 'unknown', '"exfat" inside a word is not an image');
});

// ---- files of no stated format (from Overdrive 1.0.6): routed by their name, a web page refused ----
const unknownHeaders = (title = '') => ({ streams: false, inspect: () => ({ kind: null, title }) });
const binary = (url) => ({ id: 'bin', provider: 'host', url, filename: 'PPSA01234-game.binary', format: 'binary', sizeBytes: null });

test('a ".binary" whose headers say nothing goes by its link\'s name: an .ffpfsc lands in homebrew for ShadowMount+', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs, { 'PPSA01234-game.binary': 5e9 }), archives: unknownHeaders() });
  const id = queue.enqueue(game, binary('https://example.com/files/Game%20Name.ffpfsc'), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'downloaded');
  assert.equal(job.artifact.nextAction, 'shadowmount');
  assert.match(job.artifact.destination, /^\/data\/homebrew\/PPSA01234-game\.ffpfsc$/);
});

test('a small ".binary" nothing names is the host\'s web page: it fails as "not a game file"', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs, { 'PPSA01234-game.binary': 30_000 }), archives: unknownHeaders() });
  const job = await settle(queue, queue.enqueue(game, binary('https://example.com/d/abc'), '/data'));
  assert.equal(job.state, 'failed');
  assert.match(job.error, /^Not a game file/);
});

test('a PKG whose header names another game is flagged, not refused', async () => {
  const fs = memoryFs();
  const archives = { streams: false, inspect: () => ({ kind: 'pkg', title: 'CUSA99999' }) };
  const queue = queueWith({ fs, downloads: engine(fs, { 'PPSA01234-game.binary': 5e9 }), archives });
  const job = await settle(queue, queue.enqueue(game, binary('https://example.com/d/abc'), '/data'));
  assert.equal(job.titleMismatch, 'CUSA99999');
  assert.notEqual(job.state, 'failed');
});

test('launch: a finished ".binary" an earlier build left is routed once its name tells what it is', () => {
  const fs = memoryFs();
  const release = binary('https://example.com/files/Game.exfat');
  const artifact = DownloadFormats.artifact(release, '/data');
  fs.file(artifact.destination, 5e9);
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs: [{
    id: 'PPSA01234/bin', gameId: 'PPSA01234', titleId: 'PPSA01234', title: 'Test Game', release, root: '/data', artifact,
    downloadDestination: artifact.destination, state: 'file-downloaded', error: '', message: '', written: 5e9, total: 5e9 }] }));
  const queue = queueWith({ fs, downloads: engine(fs), archives: unknownHeaders() });
  const [job] = queue.snapshot();
  assert.equal(job.state, 'downloaded');
  assert.equal(job.artifact.destination, '/data/homebrew/PPSA01234-game.exfat');
  assert.ok(fs.exists('/data/homebrew/PPSA01234-game.exfat') && !fs.exists(artifact.destination));
});

test('sets: a numbered "backport files" download is its own file, never a part of a set', async () => {
  const { releaseSets, isPatchOnly } = await load('app/state/release-sets.js');
  const patch = (n) => ({ id: `p${n}`, record: 'r', provider: 'host', label: `USA BackPort Files part ${n}`, url: `https://example.com/Game_Backport_Files.part${n}.rar` });
  assert.ok(isPatchOnly(patch(1)));
  assert.deepEqual(releaseSets([patch(1), patch(2)]).map(({ id, parts }) => [id, Boolean(parts)]), [['p1', false], ['p2', false]]);
  const full = (n) => ({ ...patch(n), id: `f${n}`, label: `USA Base part ${n}`, url: `https://example.com/Game.part${n}.rar` });
  assert.equal(releaseSets([full(1), full(2)]).length, 1, 'a real set still joins');
});

// ---- browser capture (from Overdrive 1.0.6): the file link read out of the console's browser ----
const { BrowserRequired } = await load('app/state/download-sources.js');
const PAGE = 'https://1fichier.com/?abc123def456';
// A fake BrowserCapture: each capture() answers the next link in `links` (armed at once), and records its options.
function capturer(links) {
  const asked = [];
  return {
    asked,
    capture(options) {
      asked.push(options);
      const url = links.shift();
      return { subscribe: (fn) => (fn({ state: 'capturing' }), () => {}), done: url ? Promise.resolve({ url }) : new Promise(() => {}), cancel() {} };
    },
  };
}
// The one-byte range probe each captured link gets: 206 and its length, or a page.
const probe = (sizes) => ({ async request(url, options = {}) {
  const size = sizes[url];
  if (options.headers?.Range && size) return { status: 206, ok: true, url, headers: { 'content-range': `bytes 0-0/${size}`, 'content-length': '1', 'content-type': 'application/octet-stream' }, text: async () => 'x' };
  return { status: 200, ok: true, url, headers: { 'content-type': 'text/html' }, text: async () => '<html></html>', json: async () => ({}) };
} });
function captureQueue({ fs, downloads, http, browserCapture, opened, outcomes = [] }) {
  return createDownloadQueue({
    fs, downloads, http, formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: { openURL: (url) => (opened.push(url), true) }, browserCapture, onCapture: (source, ok) => outcomes.push([source.id, ok]),
    // A host page needs the browser; a link the gamer typed in is the file (as download-sources.js has it).
    sources: { resolve: async (release, { directURL } = {}) => {
      if (directURL) return { url: directURL, rejectHtml: true };
      throw new BrowserRequired(release.browserUrl || release.url);
    } }, archives: null, packages: null, wait: async () => {},
  });
}
const hosted = { id: 'h', provider: '1fichier.com', url: PAGE, browserUrl: PAGE, requiresBrowser: true, format: 'exfat', filename: 'Game.exfat', sizeBytes: 5e9 };
async function until(queue, id, check) {
  for (let i = 0; i < 300; i++) {
    const job = queue.snapshot().find((item) => item.id === id);
    if (job && check(job)) return job;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`never: ${JSON.stringify(queue.snapshot().find((item) => item.id === id))}`);
}

// 0.5.0 Pre Release 3: a download in parts opens the browser for its next part by itself, after a countdown.
function partsQueue({ fs, browserCapture, notices, autoContinue = () => true }) {
  return createDownloadQueue({
    fs, downloads: engine(fs), http: probe({}), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show: (title) => notices.push(title) }, power: { keepAwake() {} }, linking: { openURL: () => true }, browserCapture,
    sources: { resolve: async (release) => {
      if (release.requiresBrowser) throw new BrowserRequired(release.browserUrl);
      return { url: release.url };
    } }, archives: null, packages: null, wait: async () => {}, autoContinue, autoOpenMs: 20,
  });
}
const browserParts = { id: 'set', provider: 'host', filename: 'Game', parts: [
  { number: 1, sources: [{ url: 'https://example.com/Game.part1.rar', sizeBytes: 100 }] },
  { number: 2, sources: [{ url: PAGE, browserUrl: PAGE, requiresBrowser: true, sizeBytes: 100 }] },
] };

test('parts: after a part finishes, the next part that needs the browser opens it by itself after a countdown', async () => {
  const fs = memoryFs();
  const notices = [];
  const browserCapture = capturer([]);
  const queue = partsQueue({ fs, browserCapture, notices });
  const id = queue.enqueue(game, browserParts, '/data');
  const waiting = await until(queue, id, (job) => job.state === 'awaiting-browser');
  assert.ok(waiting.autoOpenAt > 0, 'it counts down');
  assert.equal(waiting.partIndex, 1);
  assert.equal(notices.length, 1, 'and says so');
  await new Promise((resolve) => setTimeout(resolve, 60));
  await until(queue, id, (job) => !job.autoOpenAt);
  assert.equal(browserCapture.asked.length, 1, 'the capture for part 2 started without a press');
});

test('parts: a captured file named for another part is refused, and the capture scans on to this part', async () => {
  const fs = memoryFs();
  const notices = [];
  const WRONG = 'https://cdn.example.bhs.io.cloud.ovh.net/f/PPSA01234.Game.part1.rar', RIGHT = 'https://cdn.example.bhs.io.cloud.ovh.net/f/PPSA01234.Game.part2.rar';
  const browserCapture = capturer([WRONG, RIGHT]);
  const downloads = engine(fs);
  const queue = createDownloadQueue({
    fs, downloads, http: probe({ [WRONG]: 100, [RIGHT]: 100 }), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show: (title) => notices.push(title) }, power: { keepAwake() {} }, linking: { openURL: () => true }, browserCapture,
    sources: { resolve: async (release, { directURL } = {}) => {
      if (directURL) return { url: directURL };
      if (release.requiresBrowser) throw new BrowserRequired(release.browserUrl);
      return { url: release.url };
    } }, archives: null, packages: null, wait: async () => {}, autoContinue: () => true, autoOpenMs: 5,
  });
  const id = queue.enqueue(game, browserParts, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  for (let i = 0; i < 40 && !downloads.requests.some((request) => request.url === RIGHT); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  const urls = downloads.requests.map((request) => request.url);
  assert.ok(urls.includes(RIGHT), urls.join(' '));
  assert.ok(!urls.includes(WRONG), 'part 1 was not downloaded again as part 2');
});

test('1.0.1: a host the DNS cannot find says the DNS is the problem, not the connection', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  const dns = explainError('Downloads.enqueue /data/downloads/packages/1WsobI.pkg: Could not resolve hostname (Could not resolve host: rootz-files.example.r2.cloudflarestorage.com)', false);
  assert.equal(dns.title, en['errors.dnsBlocked']);
  assert.equal(dns.action, en['errors.action.checkDns']);
  assert.equal(explainError('Downloads.enqueue /x: Could not connect to server', false).title, en['errors.noConnection'], 'a connection that fails is still that');
});

test('errors: a set volume that is a copy of another part is named, to download that part again', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  const copied = explainError('Incomplete RAR archive or missing volume. Volume 4 of 10 is a copy of part 3.', true);
  assert.equal(copied.title, 'Part 4 is a copy of part 3');
  assert.equal(copied.action, en['errors.action.retryPart']);
  const { INCOMPLETE_PART } = await load('app/downloads/errors.js');
  assert.equal(INCOMPLETE_PART.exec('Incomplete RAR archive or missing volume. Volume 4 of 10 is a copy of part 3.')[1], '4', 'the queue deletes volume 4');
});

// 0.5.4: a 7z keeps its file list at its end, so before it downloads the memory its unpacking needs is read off the
// server: not found out after the whole file (a tester's 128 GB).
const TOO_BIG = 'This archive needs more memory to extract than the console app can use.';
// The engine's check on ranges, for a 1000-byte 7z: its start header, then its list at 900. Another file's first
// bytes end it.
function sevenZipEnd(refusal) {
  return {
    asked: [],
    inspectRanges(ranges) {
      this.asked.push(ranges.map((range) => [range.offset, range.bytes.length]));
      if (!ranges.length) return { kind: '', refusal: '', size: null, need: { offset: 0, length: 32 } };
      if (!ranges[0].bytes.startsWith('7z')) return { kind: '', refusal: '', size: null, need: null };
      if (ranges.length === 1) return { kind: '7z', refusal: '', size: 1000, need: { offset: 900, length: 100 } };
      return { kind: '7z', refusal, size: 1000, need: null };
    },
  };
}
// A file host answering ranges (206, with the file's size in Content-Range) or, with `whole`, the whole file
// (200) as some do. A .7z link serves a 7z's bytes, any other a ZIP's. With `redirectPage`, example.com sends each
// request on to cdn.example.com with a page of that many bytes, as VikingFile does. Every body counts against
// maxBytes, as in the engine.
function rangeServer({ whole = false, size = 1000, redirectPage = 0 } = {}) {
  return {
    calls: [],
    async request(url, options) {
      const range = /bytes=(\d+)-(\d+)/.exec(options.headers?.Range ?? '');
      if (!range) return { ok: false, status: 404, headers: {}, json: async () => ({}) };
      this.calls.push({ url, range: options.headers.Range, binary: options.binary });
      const fits = (bytes) => { if (bytes > options.maxBytes) throw new Error('Http.request: response exceeds maxBytes'); };
      if (redirectPage && url.startsWith('https://example.com/')) {
        fits(redirectPage);
        return { ok: false, status: 302, headers: { location: url.replace('https://example.com/', 'https://cdn.example.com/') }, bytes: async () => '<'.padEnd(redirectPage, 'x') };
      }
      const length = Number(range[2]) - Number(range[1]) + 1;
      fits(whole ? size : length);
      const fill = (/\.7z$/.test(url) ? '7z' : 'PK').padEnd(whole ? size : length, 'x');
      return { ok: true, status: whole ? 200 : 206, headers: whole ? {} : { 'content-range': `bytes ${range[1]}-${range[2]}/${size}` }, bytes: async () => fill };
    },
  };
}
const archived = (fs, refusal) => {
  const end = sevenZipEnd(refusal);
  return { ...extractor(fs, { 'Game.exfat': 900 }), asked: end.asked, inspectRanges: end.inspectRanges };
};

test('7z: one that needs more memory than the console has is refused before it downloads, from its end', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const http = rangeServer();
  const queue = queueWith({ fs, downloads, archives: archived(fs, TOO_BIG), http });
  const id = queue.enqueue(game, image('Game.7z'), '/data');
  const job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.equal(job.error, TOO_BIG);
  assert.equal(downloads.requests.length, 0, 'not a byte downloaded');
  assert.deepEqual(http.calls.map((call) => [call.url, call.range, call.binary]),
    [['https://example.com/Game.7z', 'bytes=0-0', true], ['https://example.com/Game.7z', 'bytes=0-31', true], ['https://example.com/Game.7z', 'bytes=900-999', true]], 'the server\'s size (1.0), then the 7z\'s two ends');
  const { explainError, finalError } = await load('app/downloads/errors.js');
  assert.equal(explainError(job.error).title, en['errors.archiveTooLarge']);
  assert.ok(finalError(job.error), 'the card and the game page offer another source, not Retry');
});

test('a set its host lists short of the last volume goes to the shared list; a 7z refused for memory does not, it says what this console had free (0.5.6)', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: archived(fs, TOO_BIG), http: rangeServer() });
  await settle(queue, queue.enqueue(game, image('Big.7z'), '/data'));
  const short = { id: 'set', provider: 'host', filename: 'Game', parts: [1, 2].map((number) => ({ number, sources: [{ url: `https://example.com/Game.part${number}.rar`, sizeBytes: 100 }] })) };
  const missing = { ...extractor(fs, {}), extract: (options) => task(() => { throw new Error(`Archives.extract ${options.destination}: Incomplete RAR archive or missing volume.`); }) };
  const other = { ...game, id: 'PPSA05678', titleId: 'PPSA05678' };
  const sets = queueWith({ fs, downloads: engine(fs), archives: missing });
  const failed = await settle(sets, sets.enqueue(other, short, '/data'));
  stop();
  assert.equal(failed.state, 'failed');
  assert.deepEqual(heard, [['https://example.com/Game.part2.rar', false]]);
});

test('1.0.2 cycle 2: a set that needs a password tries the list, and what it says about its volumes after that never goes to the shared list', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  const tried = [];
  // rar-extract 1.0.2: password missing or wrong first; the right one opens the headers, and the set is short.
  const locked = { ...extractor(fs, {}), extract: (options) => task(() => {
    tried.push(options.password);
    if (options.password === undefined) throw new Error(`Archives.extract ${options.destination}: RAR archive password is missing.`);
    if (options.password !== '(DLPSGAME.COM)') throw new Error(`Archives.extract ${options.destination}: Incorrect RAR archive password.`);
    throw new Error(`Archives.extract ${options.destination}: Incomplete RAR archive or missing volume.`);
  }) };
  const short = { id: 'set', provider: 'host', filename: 'Game', parts: [1, 2].map((number) => ({ number, sources: [{ url: `https://example.com/Game.part${number}.rar`, sizeBytes: 100 }] })) };
  const other = { ...game, id: 'PPSA05679', titleId: 'PPSA05679' };
  const sets = queueWith({ fs, downloads: engine(fs), archives: locked });
  const failed = await settle(sets, sets.enqueue(other, short, '/data'));
  stop();
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /Incomplete RAR archive or missing volume\.$/);
  assert.equal(tried[0], undefined, 'first without a password');
  assert.equal(tried.at(-1), '(DLPSGAME.COM)', 'the list went on to the one that opens it');
  assert.ok(tried.includes('05679') && tried.includes('DLPSGAME.COM'), tried.join(', '));
  assert.deepEqual(heard, [], 'nothing reported for the set');
});

test('1.0.2 cycle 2: a server whose file is a stand-in for its listing moves to the next copy before a byte, and the link goes to the shared list', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const { explainError } = await load('app/downloads/errors.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  const downloads = engine(fs, { 'Second.exfat': 1000 });
  // Mortal Kombat 1 on 1.0.1: 29,400,008 bytes on the server, 151.9 GB listed.
  const http = { calls: [], async request(url, options) {
    this.calls.push(url);
    const size = url.endsWith('Game.exfat') ? 29400008 : 151945205514;
    return { ok: true, status: 206, headers: { 'content-range': `bytes 0-0/${size}` }, bytes: async () => 'x' };
  } };
  const queue = queueWith({ fs, downloads, http, archives: extractor(fs, {}) });
  const other = { ...game, id: 'PPSA05680', titleId: 'PPSA05680' };
  const job = await settle(queue, queue.enqueue(other, image('Game.exfat', 151945205514), '/data', [image('Second.exfat', 151945205514)]));
  stop();
  assert.equal(job.release.id, 'Second.exfat', 'the next copy');
  assert.deepEqual(downloads.requests.map((request) => request.url), ['https://example.com/Second.exfat'], 'not a byte of the stand-in');
  assert.deepEqual(heard.filter(([, ok]) => !ok), [['https://example.com/Game.exfat', false]]);
  // Plain words when no copy is left, and for the engine's refusal of a size far from the listing.
  assert.equal(explainError('Not a game file: the host sent something else. Choose another source.').title, en['errors.notGameFile']);
  assert.equal(explainError('Downloads.enqueue /data/downloads/images/x.exfat: expectedBytes does not match the server file size').title, en['errors.sizeMismatch']);
  assert.equal(explainError('Downloads.enqueue /data/downloads/images/x.exfat: expectedBytes does not match the server file size').action, en['errors.action.otherSource']);
});

test('12-30: a game file of a few hundred bytes (Resident Evil Requiem\'s param.zip) goes to the shared list too', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  // A zip's own bytes (NUL in its header), as Resident Evil Requiem's param.zip.
  const downloads = { requests: [], enqueue(options) {
    this.requests.push(options);
    return task(() => {
      fs.file(options.destination, 0, 'PK\u0003\u0004\u0014\u0000\u0000\u0000\u0008\u0000param.sfo');
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      const size = fs.stat(options.destination).size;
      return { written: size, total: size };
    });
  } };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  const other = { ...game, id: 'PPSA05681', titleId: 'PPSA05681' };
  const job = await settle(queue, queue.enqueue(other, { id: 'r-param', provider: 'host', url: 'https://example.com/param.zip', filename: 'param.zip' }, '/data'));
  stop();
  assert.match(job.error, /^Not a game file/);
  assert.deepEqual(heard.filter(([, ok]) => !ok), [['https://example.com/param.zip', false]]);
});

test('12-30 QA: an add-on listed with the whole game\'s size downloads at the server\'s size; nothing is refused or shared', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  // Mortal Kombat 1's: a 29.4 MB DLC rar listed at 151.9 GB, its label naming only the host.
  const fs = memoryFs();
  const downloads = engine(fs);
  const url = 'https://www.mediafire.com/file/abc123/All_30DLCs_Psykzhack.rar/file';
  const queue = queueWith({ fs, downloads, http: sizedServer({ [url]: { size: 29400008 } }), archives: extractor(fs, { 'x.pkg': 10 }) });
  const other = { ...game, id: 'PPSA05682', titleId: 'PPSA05682' };
  const job = await settle(queue, queue.enqueue(other, { id: 'mk1', provider: 'host', url, filename: 'All_30DLCs_Psykzhack.rar', sizeBytes: 151.9e9, label: 'Mediafire' }, '/data'));
  assert.equal(job.role, 'dlc');
  assert.equal(downloads.requests[0].expectedBytes, 29400008);
  assert.doesNotMatch(job.error || '', /Not a game file/);
  // A "DLC Pack" package listed at 50 GB, 5 MB on the server: installed.
  const fs2 = memoryFs();
  const url2 = 'https://example.com/PPSA05683-DLC.pkg';
  const queue2 = queueWith({ fs: fs2, downloads: engine(fs2), http: sizedServer({ [url2]: { size: 5e6 } }), packages: installer() });
  const other2 = { ...game, id: 'PPSA05683', titleId: 'PPSA05683' };
  const job2 = await settle(queue2, queue2.enqueue(other2, { id: 'dlc', provider: 'host', url: url2, filename: 'PPSA05683-DLC.pkg', sizeBytes: 50e9, label: 'USA DLC Pack - Mediafire' }, '/data'));
  stop();
  assert.equal(job2.state, 'installed', job2.error);
  assert.deepEqual(heard.filter(([, ok]) => !ok), []);
});

test('12-30 QA: a short text answer in place of the game is refused but never shared', async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  const downloads = { requests: [], enqueue(options) {
    this.requests.push(options);
    return task(() => {
      fs.file(options.destination, 0, '{"error":"busy, try again later"}\n');
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      const size = fs.stat(options.destination).size;
      return { written: size, total: size };
    });
  } };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  const other = { ...game, id: 'PPSA05684', titleId: 'PPSA05684' };
  const job = await settle(queue, queue.enqueue(other, { id: 'r-json', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  stop();
  assert.match(job.error, /^Not a game file/);
  assert.deepEqual(heard.filter(([, ok]) => !ok), []);
});

test('7z: a host that redirects with a page of its own (VikingFile: a 302 and 2 KB of HTML) still has its end read', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const http = rangeServer({ redirectPage: 2110 });
  const queue = queueWith({ fs, downloads, archives: archived(fs, TOO_BIG), http });
  const job = await settle(queue, queue.enqueue(game, image('Game.7z'), '/data'));
  assert.equal(job.error, TOO_BIG);
  assert.equal(downloads.requests.length, 0, 'not a byte downloaded');
  // the server's size through the redirect (1.0), then the 7z's two ends, each through it again
  assert.deepEqual(http.calls.map((call) => call.url), ['https://example.com/Game.7z', 'https://cdn.example.com/Game.7z', 'https://example.com/Game.7z', 'https://cdn.example.com/Game.7z', 'https://example.com/Game.7z', 'https://cdn.example.com/Game.7z']);
});

test('7z: refused before a byte, it fails over to the next source', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads, archives: archived(fs, TOO_BIG), http: rangeServer() });
  const id = queue.enqueue(game, image('Game.7z'), '/data', [image('Game.zip')]);
  const job = await settle(queue, id);
  assert.equal(job.release.id, 'Game.zip');
  assert.deepEqual(downloads.requests.map((request) => request.url), ['https://example.com/Game.zip']);
  assert.notEqual(job.state, 'failed', job.error);
});

test('7z: one whose end fits downloads; another format, a server without ranges or a longer file are left to the extraction', async () => {
  // (1.0: one call more each, the server's size read once before anything; the listing's is kept in all four)
  for (const [name, server, calls] of [['Game.7z', {}, 3], ['Game.zip', {}, 2], ['Game.7z', { whole: true }, 2], ['Game.7z', { size: 2000 }, 2]]) {
    const fs = memoryFs();
    const downloads = engine(fs);
    const http = rangeServer(server);
    const queue = queueWith({ fs, downloads, archives: archived(fs, ''), http });
    const id = queue.enqueue(game, image(name), '/data');
    const job = await settle(queue, id);
    const label = `${name} ${JSON.stringify(server)}`;
    assert.equal(downloads.requests.length, 1, label);
    assert.equal(http.calls.length, calls, label);
    assert.notEqual(job.state, 'failed', `${label}: ${job.error}`);
    assert.equal(job.endChecked, 'https://example.com/' + name, `${label}: checked once for its link`);
  }
});

test('errors: only refusals a retry meets again point to another source in place of Retry', async () => {
  const { finalError } = await load('app/downloads/errors.js');
  assert.ok(finalError(TOO_BIG));
  assert.ok(finalError('download.zip / x: Missing archive password'));
  assert.ok(finalError('Incomplete RAR archive or missing volume.', true));
  for (const error of ['Incomplete RAR archive or missing volume.', 'HTTP 404', 'Not enough memory to extract.', 'Not enough space on the selected drive. Free space and retry.', 'transfer interrupted', ''])
    assert.ok(!finalError(error), error);
});

test('extracting: the size shown is what the engine says the files unpack to, never the archive', async () => {
  const fs = memoryFs();
  const base = extractor(fs, { 'Game.exfat': 1500 });
  // Progress before the engine knows the files' size, then once it does.
  const archives = {
    ...base,
    extract(options) {
      const inner = base.extract(options);
      return { ...inner, subscribe(listener) {
        listener({ state: 'running', written: 100, total: null });
        listener({ state: 'running', written: 600, total: 1500 });
        return () => {};
      } };
    },
  };
  const seen = [];
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  queue.subscribe((jobs) => {
    const job = jobs.find((item) => item.state === 'extracting');
    if (job) seen.push([job.written, job.total]);
  });
  const id = queue.enqueue(game, image('Game.zip'), '/data');
  await settle(queue, id);
  // Once it ends, the download's own 1000 of 1000 comes back (100%) until the state moves on.
  assert.deepEqual(seen.find(([written, total]) => total !== null && total !== 1500 && written < total), undefined, 'never the archive size (1000) as its total');
  assert.ok(seen.some(([written, total]) => written === 100 && total === null), JSON.stringify(seen));
  assert.ok(seen.some(([written, total]) => written === 600 && total === 1500), JSON.stringify(seen));
});

test('parts: "Wait" stops the countdown, and with the setting off nothing opens by itself', async () => {
  for (const [autoContinue, wait] of [[() => true, true], [() => false, false]]) {
    const fs = memoryFs();
    const notices = [];
    const browserCapture = capturer([]);
    const queue = partsQueue({ fs, browserCapture, notices, autoContinue });
    const id = queue.enqueue(game, browserParts, '/data');
    await until(queue, id, (job) => job.state === 'awaiting-browser');
    if (wait) queue.waitForPart(id);
    await new Promise((resolve) => setTimeout(resolve, 60));
    const job = queue.snapshot().find((item) => item.id === id);
    assert.equal(job.autoOpenAt, undefined);
    assert.equal(browserCapture.asked.length, 0);
    assert.equal(job.state, 'awaiting-browser', 'it waits for the player');
  }
});

test('capture: a host only the browser passes; the file link naming the title id is caught, checked and downloaded', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  const FILE = 'https://storage.example.bhs.io.cloud.ovh.net/PPSA01234-Game.exfat?sig=abc';
  const browserCapture = capturer([FILE]);
  const outcomes = [];
  const queue = captureQueue({ fs, downloads, http: probe({ [FILE]: 5e9 }), browserCapture, opened, outcomes });
  const id = queue.enqueue(game, hosted, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  queue.openBrowser(id);
  const job = await until(queue, id, (item) => item.state === 'downloaded');
  assert.deepEqual(opened, [PAGE], 'the page opened once the capture was armed');
  assert.equal(browserCapture.asked[0].prefix, 'https://');
  assert.equal(browserCapture.asked[0].suffix, '/PPSA01234', 'any https file link naming the title id');
  assert.equal(downloads.requests[0].url, FILE);
  assert.equal(downloads.requests[0].expectedBytes, 5e9, 'the length the probe gave');
  assert.equal(job.captureState, undefined, 'the capture is over');
  assert.deepEqual(outcomes, [['h', true]], 'the host learns it works');
});

// 1.0.2: a host page TorBox takes goes through it, no browser.
function debridQueue({ fs, downloads, opened, prefer = true, debridFails = false }) {
  return createDownloadQueue({
    fs, downloads, http: probe({}), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: { openURL: (url) => (opened.push(url), true) }, browserCapture: null,
    sources: { resolve: async (release, { directURL } = {}) => {
      if (directURL) return { url: directURL, rejectHtml: true };
      if (release.debrid) {
        if (debridFails) throw new Error('TorBox had a server error');
        return { url: 'https://store.torbox.app/dl/Game.exfat', rejectHtml: true };
      }
      throw new BrowserRequired(release.browserUrl || release.url);
    } }, archives: null, packages: null, wait: async () => {},
    preferDebrid: (release) => prefer && !release.debrid ? { ...release, id: `${release.id}~torbox`, debrid: { service: 'torbox' } } : null,
  });
}

test('1.0.2: with TorBox set up, a host page it takes goes through TorBox on its own; the game page still finds the download', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  const queue = debridQueue({ fs, downloads, opened });
  const id = queue.enqueue(game, hosted, '/data');
  const job = await until(queue, id, (item) => item.state === 'downloaded');
  assert.deepEqual(opened, [], 'no page opened');
  assert.equal(downloads.requests[0].url, 'https://store.torbox.app/dl/Game.exfat');
  assert.equal(job.release.debrid.service, 'torbox');
  assert.equal(job.requestedId, hosted.id, 'still found under the source the player picked');
});

test('1.0.2: one waiting for its page from before TorBox goes through TorBox when "Open the page" is pressed', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  let prefer = false;
  const queue = createDownloadQueue({
    fs, downloads, http: probe({}), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: { openURL: (url) => (opened.push(url), true) }, browserCapture: null,
    sources: { resolve: async (release) => {
      if (release.debrid) return { url: 'https://store.torbox.app/dl/Game.exfat', rejectHtml: true };
      throw new BrowserRequired(release.browserUrl || release.url);
    } }, archives: null, packages: null, wait: async () => {},
    preferDebrid: (release) => prefer ? { ...release, id: `${release.id}~torbox`, debrid: { service: 'torbox' } } : null,
  });
  const id = queue.enqueue(game, hosted, '/data');
  await until(queue, id, (item) => item.state === 'awaiting-browser');
  prefer = true;
  queue.openBrowser(id);
  await until(queue, id, (item) => item.state === 'downloaded');
  assert.deepEqual(opened, [], 'the page was never opened');
});

test('1.0.2: TorBox failing falls back to the host\'s page, and is not tried again for that download', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  const queue = debridQueue({ fs, downloads, opened, debridFails: true });
  const id = queue.enqueue(game, hosted, '/data');
  const job = await until(queue, id, (item) => ['failed', 'awaiting-browser'].includes(item.state));
  assert.equal(job.state, 'awaiting-browser', 'back to the host page');
  assert.equal(job.debridTried, true);
  assert.equal(job.release.debrid, undefined, 'its own source again');
  assert.equal(job.browserUrl, PAGE);
});

test('capture: a file that names no game waits for the gamer; refused, the capture scans on to the next link', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  const UNNAMED = 'https://abc.r2.cloudflarestorage.com/f/x9.rar', NAMED = 'https://abc.r2.cloudflarestorage.com/f/PPSA01234.exfat';
  const browserCapture = capturer([UNNAMED, NAMED]);
  const queue = captureQueue({ fs, downloads, http: probe({ [UNNAMED]: 7e9, [NAMED]: 6e9 }), browserCapture, opened });
  const id = queue.enqueue(game, { ...hosted, sizeBytes: null }, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  queue.openBrowser(id);
  const asking = await until(queue, id, (job) => job.captureState === 'confirm');
  assert.deepEqual(asking.captureFile, { name: 'x9.rar', bytes: 7e9, host: 'abc.r2.cloudflarestorage.com' });
  queue.confirmCapturedFile(id, false);
  await until(queue, id, (job) => job.state === 'downloaded');
  assert.deepEqual(browserCapture.asked[1].rejected, [UNNAMED], 'the refused link is scanned past');
  assert.equal(browserCapture.asked[1].resume, true);
  assert.equal(downloads.requests[0].url, NAMED);
});

test("capture: Vikingfile by its file's exact name; a failed capture leaves the link to be typed in", async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const opened = [];
  const VPAGE = 'https://vikingfile.com/f/abcdefghij';
  const FILE = 'https://vikingfile.com/d/abcdefghij/Game%20Name.exfat';
  const http = { async request(url, options = {}) {
    if (url === VPAGE) return { status: 200, ok: true, url, headers: {}, text: async () => '<div id="filename">Game Name.exfat</div><div id="size">4.66 GB</div>' };
    if (url === FILE && options.headers?.Range) return { status: 206, ok: true, url, headers: { 'content-range': 'bytes 0-0/5000000000', 'content-length': '1', 'content-type': 'application/octet-stream', etag: '"v1"' }, text: async () => 'x' };
    return { status: 404, ok: false, url, headers: {}, text: async () => '' };
  } };
  const viking = { ...hosted, id: 'v', provider: 'VikingFile', url: VPAGE, browserUrl: VPAGE };
  const browserCapture = capturer([FILE]);
  const queue = captureQueue({ fs, downloads, http, browserCapture, opened });
  const id = queue.enqueue(game, viking, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  queue.openBrowser(id);
  await until(queue, id, (job) => job.state === 'downloaded');
  assert.deepEqual(browserCapture.asked[0], { prefix: 'https://vikingfile.com/d/', suffix: '/Game Name.exfat', timeoutSeconds: 180 });
  // The same source again, its capture catching nothing that checks out: it waits for the link, typed in.
  const fs2 = memoryFs();
  const outcomes2 = [];
  const queue2 = captureQueue({ fs: fs2, downloads: engine(fs2), http, browserCapture: capturer(['https://vikingfile.com/d/abcdefghij/Other.exfat']), opened: [], outcomes: outcomes2 });
  const id2 = queue2.enqueue(game, viking, '/data');
  await until(queue2, id2, (job) => job.state === 'awaiting-browser');
  queue2.openBrowser(id2);
  const failed = await until(queue2, id2, (job) => job.captureState === 'failed');
  assert.equal(failed.state, 'awaiting-browser');
  assert.match(failed.captureError, /does not match the selected file/);
  assert.deepEqual(outcomes2, [['v', false]], 'and that it failed');
  queue2.continueWithURL(id2, FILE);
  await until(queue2, id2, (job) => job.state === 'downloaded');
});

// 1.0.1: Akirabox answered HTTP 416 partway through links that passed every check (12-27). The same link goes again
// on one connection, then the page is asked for a fresh link once, then it is a failure like any other.
function refusingEngine(fs, refusals) {
  const inner = engine(fs);
  return {
    requests: inner.requests,
    enqueue(options) {
      if (refusals-- > 0) {
        inner.requests.push(options);
        return task(() => { throw new Error(`Downloads.enqueue ${options.destination}: server answered HTTP 416`); });
      }
      return inner.enqueue(options);
    },
  };
}
test('capture: an HTTP 416 steps down to 16, 4 and 1 connections, then a fresh link, and finishes', async () => {
  const fs = memoryFs();
  const FILE = 'https://cdn.example.bhs.io.cloud.ovh.net/f/PPSA01234-Game.exfat', FRESH = 'https://cdn.example.bhs.io.cloud.ovh.net/f2/PPSA01234-Game.exfat';
  const downloads = refusingEngine(fs, 4);
  const browserCapture = capturer([FILE, FRESH]);
  const queue = captureQueue({ fs, downloads, http: probe({ [FILE]: 5e9, [FRESH]: 5e9 }), browserCapture, opened: [] });
  const id = queue.enqueue(game, hosted, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  queue.openBrowser(id);
  const again = await until(queue, id, (job) => job.state === 'awaiting-browser' && browserCapture.asked.length === 1 && downloads.requests.length === 4);
  assert.deepEqual(downloads.requests.map((request) => [request.url, request.connections]), [[FILE, 64], [FILE, 16], [FILE, 4], [FILE, 1]], 'the same link, on fewer connections each time');
  assert.ok(again.rangeLimit === 1 && again.rangeRecaptured);
  queue.openBrowser(id);
  await until(queue, id, (job) => job.state === 'downloaded');
  assert.deepEqual(downloads.requests.at(-1).url, FRESH);
  assert.equal(downloads.requests.at(-1).connections, 1, 'still one connection');
  // A third 416 in a row is a failure, not a loop.
  const fs2 = memoryFs();
  const downloads2 = refusingEngine(fs2, 9);
  const capture2 = capturer([FILE, FRESH, FILE, FRESH]);
  const queue2 = captureQueue({ fs: fs2, downloads: downloads2, http: probe({ [FILE]: 5e9, [FRESH]: 5e9 }), browserCapture: capture2, opened: [] });
  const id2 = queue2.enqueue(game, hosted, '/data');
  await until(queue2, id2, (job) => job.state === 'awaiting-browser');
  queue2.openBrowser(id2);
  await until(queue2, id2, (job) => job.state === 'awaiting-browser' && downloads2.requests.length === 4);
  queue2.openBrowser(id2);
  const failed = await until(queue2, id2, (job) => job.state === 'failed');
  assert.equal(downloads2.requests.length, 5);
  assert.match(failed.error, /HTTP 416/);
});

test("capture: without the runtime's capture (the desktop preview), the browser opens as before", async () => {
  const fs = memoryFs();
  const opened = [];
  const queue = captureQueue({ fs, downloads: engine(fs), http: probe({}), browserCapture: null, opened });
  const id = queue.enqueue(game, hosted, '/data');
  await until(queue, id, (job) => job.state === 'awaiting-browser');
  queue.openBrowser(id);
  const job = queue.snapshot().find((item) => item.id === id);
  assert.deepEqual(opened, [PAGE]);
  assert.equal(job.captureState, undefined);
});

test('a download card names the file format, and says nothing of an unknown one once finished', async () => {
  const { formatOf } = await load('app/downloads/labels.js');
  assert.equal(formatOf({ state: 'downloading', fileName: 'Game.part03.rar' }), 'RAR');
  assert.equal(formatOf({ state: 'downloading', inspected: 'exfat' }), 'EXFAT');
  assert.notEqual(formatOf({ state: 'downloading', artifact: { format: 'binary' } }), '', 'still to be checked');
  assert.equal(formatOf({ state: 'installed', artifact: { format: 'binary' } }), '');
  assert.equal(formatOf({ state: 'failed' }), '');
});

// ---- the Format filter (0.5.0 Pre Release 3): state/formats.js, data/formats.js ----
test('formats: data/formats.js is current with the bundled releases (run tools/catalog/formats.mjs)', async () => {
  const { buildFormats, formatsModule } = await load('tools/catalog/formats.mjs');
  const shipped = readFileSync(path.join(repo, 'app/data/formats.js'), 'utf8');
  assert.equal(shipped, formatsModule(buildFormats()));
});

test('formats: a game\'s kinds of download, in KINDS order; no "13.60 ready" any more (1.0)', async () => {
  const formats = await load('app/state/formats.js');
  const kinds = formats.gameFormats([
    { id: 'a', format: 'pkg', label: 'EUR Base', url: 'https://example.com/a.pkg' },
    { id: 'b', format: 'binary', label: 'USA BackPort 4.03 - Vikingfile', url: 'https://example.com/b' },
    { id: 'c', format: 'ffpfsc', label: 'Release', url: 'https://example.com/c.ffpfsc' },
  ], 'ps5');
  assert.deepEqual(kinds, ['ffpfs', 'backport', 'fpkg']);
  assert.equal('ready1360' in formats, false);
  assert.deepEqual(formats.gameFormats([{ id: 'd', format: 'binary', label: 'Folder Dump - Gofile', url: 'https://example.com/d.rar' }], 'ps5'), ['folder']);
});

// A slower until, for flows that wait on timers (the capture-ahead countdown).
async function untilTimed(queue, id, check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const job = queue.snapshot().find((item) => item.id === id);
    if (job && check(job)) return job;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('never: ' + JSON.stringify(queue.snapshot().find((item) => item.id === id)));
}

// 0.5.0 Pre Release 4: while one part downloads, the next part's link is captured ahead, so the set never stops.
test('parts: the next part\'s link is captured while the part before downloads, and the set goes straight on', async () => {
  const fs = memoryFs();
  const notices = [];
  const RIGHT = 'https://cdn.example.bhs.io.cloud.ovh.net/f/PPSA01234.Game.part2.rar';
  const browserCapture = capturer([RIGHT]);
  let release1;
  const gate = new Promise((resolve) => { release1 = resolve; });
  const requests = [];
  const downloads = { requests, enqueue(options) {
    requests.push(options);
    const finish = () => {
      fs.remove(`${options.destination}.part`);
      fs.file(options.destination, options.expectedBytes ?? 100);
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      return { written: options.expectedBytes ?? 100, total: options.expectedBytes ?? 100 };
    };
    // Part 1 holds until the test lets it end; any other part ends at once.
    const done = /part-1\.bin$/.test(options.destination) ? gate.then(finish) : new Promise((resolve) => setImmediate(() => resolve(finish())));
    return { subscribe: () => () => {}, done, cancel() {} };
  } };
  const states = new Set();
  const queue = createDownloadQueue({
    fs, downloads, http: probe({ [RIGHT]: 100 }), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show: (title) => notices.push(title) }, power: { keepAwake() {} }, linking: { openURL: () => true }, browserCapture,
    sources: { resolve: async (release) => {
      if (release.requiresBrowser) throw new BrowserRequired(release.browserUrl);
      return { url: release.url };
    } }, archives: null, packages: null, wait: async () => {}, autoContinue: () => true, autoOpenMs: 5,
  });
  queue.subscribe((jobs) => jobs.forEach((job) => states.add(job.state)));
  const id = queue.enqueue(game, browserParts, '/data');
  const counting = await untilTimed(queue, id, (job) => Boolean(job.aheadAt));
  assert.equal(counting.aheadPart, 1, 'part 2 counts down while part 1 downloads');
  for (let i = 0; i < 100 && queue.snapshot().find((job) => job.id === id).aheadState !== 'ready'; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(queue.snapshot().find((job) => job.id === id).aheadState, 'ready', 'its link was captured ahead');
  assert.equal(browserCapture.asked.length, 1);
  release1();
  await untilTimed(queue, id, (job) => !['queued', 'resolving', 'connecting', 'downloading'].includes(job.state));
  assert.ok(requests.some((request) => request.url === RIGHT), 'part 2 downloaded from the captured link');
  assert.ok(!states.has('awaiting-browser'), 'the set never stopped for the browser');
});

// 0.5.2: a set sent through TorBox (state/debrid.js marks each part's link `debrid`) is fetched by TorBox part by part.
// Its links still name a host the browser passes and the catalog's requiresBrowser, and the capture ahead opened the
// console's browser for part 2 while part 1 downloaded (then downloaded the captured link instead of TorBox's).
test('parts sent through TorBox never open the browser: no capture ahead, every part from the service', async () => {
  const fs = memoryFs();
  const browserCapture = capturer(['https://cdn.example.bhs.io.cloud.ovh.net/f/PPSA01234.Game.part2.rar']);
  let release1;
  const gate = new Promise((resolve) => { release1 = resolve; });
  const requests = [];
  const downloads = { requests, enqueue(options) {
    requests.push(options);
    const finish = () => {
      fs.remove(`${options.destination}.part`);
      fs.file(options.destination, 100);
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      return { written: 100, total: 100 };
    };
    const done = /part-1\.bin$/.test(options.destination) ? gate.then(finish) : new Promise((resolve) => setImmediate(() => resolve(finish())));
    return { subscribe: () => () => {}, done, cancel() {} };
  } };
  const resolved = [];
  const queue = createDownloadQueue({
    fs, downloads, http: probe({}), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: { openURL: () => true }, browserCapture,
    sources: { resolve: async (source) => {
      if (source.debrid) {
        resolved.push(source.url);
        return { url: `https://torbox.example/dl/${resolved.length}` };
      }
      if (source.requiresBrowser) throw new BrowserRequired(source.browserUrl);
      return { url: source.url };
    } }, archives: null, packages: null, wait: async () => {}, autoContinue: () => true, autoOpenMs: 5,
  });
  const viking = (n) => ({ url: `https://vikingfile.com/f/part${n}`, browserUrl: `https://vikingfile.com/f/part${n}`, requiresBrowser: true, sizeBytes: 100, debrid: { service: 'torbox' } });
  const throughTorBox = { id: 'set~torbox', provider: 'vikingfile', filename: 'Game', debrid: { service: 'torbox' }, parts: [{ number: 1, sources: [viking(1)] }, { number: 2, sources: [viking(2)] }] };
  const states = new Set();
  queue.subscribe((jobs) => jobs.forEach((job) => states.add(job.state)));
  const id = queue.enqueue(game, throughTorBox, '/data');
  await untilTimed(queue, id, (job) => job.state === 'downloading' || requests.length === 1);
  await new Promise((resolve) => setTimeout(resolve, 60));
  const during = queue.snapshot().find((job) => job.id === id);
  assert.equal(during.aheadAt, undefined, 'no countdown to a browser for part 2');
  assert.equal(during.aheadState, undefined);
  release1();
  await untilTimed(queue, id, (job) => !['queued', 'resolving', 'connecting', 'downloading'].includes(job.state));
  assert.equal(browserCapture.asked.length, 0, 'the browser never opened');
  assert.deepEqual(resolved, ['https://vikingfile.com/f/part1', 'https://vikingfile.com/f/part2'], 'TorBox was asked for each part');
  assert.deepEqual(requests.map((request) => request.url), ['https://torbox.example/dl/1', 'https://torbox.example/dl/2'], "and each part came from TorBox's link");
  assert.ok(!states.has('awaiting-browser'));
});

test('parts: "Wait" stops a capture ahead before its browser opens', async () => {
  const fs = memoryFs();
  const browserCapture = capturer([]);
  let release1;
  const gate = new Promise((resolve) => { release1 = resolve; });
  const downloads = { requests: [], enqueue(options) {
    const finish = () => { fs.file(options.destination, 100); fs.file(`${options.destination}.complete`, 0, 'receipt'); return { written: 100, total: 100 }; };
    return { subscribe: () => () => {}, done: /part-1\.bin$/.test(options.destination) ? gate.then(finish) : Promise.resolve(finish()), cancel() {} };
  } };
  const queue = createDownloadQueue({
    fs, downloads, http: probe({}), formats: DownloadFormats, dataDir: '/data/app', platform: 'desktop',
    notifications: { show() {} }, power: { keepAwake() {} }, linking: { openURL: () => true }, browserCapture,
    sources: { resolve: async (release) => { if (release.requiresBrowser) throw new BrowserRequired(release.browserUrl); return { url: release.url }; } },
    archives: null, packages: null, wait: async () => {}, autoContinue: () => true, autoOpenMs: 40,
  });
  const id = queue.enqueue(game, browserParts, '/data');
  await untilTimed(queue, id, (job) => Boolean(job.aheadAt));
  queue.waitForPart(id);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(browserCapture.asked.length, 0, 'no browser opened');
  assert.equal(queue.snapshot().find((job) => job.id === id).aheadState, undefined);
  release1();
  await untilTimed(queue, id, (job) => job.state === 'awaiting-browser');
});

// ---- 0.5.0 Pre Release 4: the companion's QR code, the screen saver, What's new ----
test('qr: the companion address encodes as the code zbar read back (version 2, finders in place)', async () => {
  const { qrMatrix } = await load('app/ui/qr.js');
  const { createHash } = await import('node:crypto');
  const m = qrMatrix('http://192.168.1.13:34177');
  assert.deepEqual([m.size, m.version], [25, 2]);
  for (const [x, y] of [[0, 0], [24, 0], [0, 24]]) {
    const cx = x ? x - 3 : 3, cy = y ? y - 3 : 3;
    assert.ok(m.dark(x, y) && m.dark(cx, cy) && !m.dark(cx - 2, cy - 2), `finder at ${x},${y}`);
  }
  const rows = Array.from({ length: m.size }, (_, y) => Array.from({ length: m.size }, (_, x) => m.dark(x, y) ? '1' : '0').join(''));
  // The matrix scanned with zbarimg when this encoder was written (13 texts, versions 1 to 10, all read back).
  assert.equal(createHash('sha256').update(rows.join('\n')).digest('hex'), '83888caee8255ac7272432e21a3c585e70a23d88259aaa8f64141622f41b3762');
  assert.equal(qrMatrix('x'.repeat(210)).version, 10);
  assert.throws(() => qrMatrix('x'.repeat(300)));
});

test('screen saver: its slides are full-screen links to popular games\' own store art, and the clock needs no Date', async () => {
  const { slides } = await load('app/data/screensaver.js');
  assert.ok(slides.length >= 40, `${slides.length} slides`);
  for (const slide of slides) {
    assert.match(slide.url, /^https:\/\/(shared\.akamai\.steamstatic\.com|image\.api\.playstation\.com)\//, slide.url);
    assert.ok(slide.title && slide.id);
  }
  const source = readFileSync(path.join(repo, 'app/ui/ScreenSaver.jsx'), 'utf8');
  assert.match(readFileSync(path.join(repo, 'app/state/screen-saver.js'), 'utf8'), /var IDLE_MS = 10 \* 60 \* 1e3;/, 'ten minutes');
  assert.doesNotMatch(source, /new Date\b/);
  // 0.5.2: a slide that fails turns the rest of the showing to one slide at a time, as while a game extracts.
  assert.match(source, /const skip = \(at\) => \{\s*setShort\(true\);/);
  assert.match(source, /const tight = short \|\| extracting\(\);/);
  assert.match(source, /previous = tight \? null :/, 'no slide under the next when tight');
  assert.match(source, /if \(tight\) return;\s*const next = slides/, 'no prefetch when tight');
});

test('right-to-left: the bar\'s mark and tabs move to the right, and Homebrew\'s English text stays left to right', () => {
  const bar = readFileSync(path.join(repo, 'app/ui/Bar.jsx'), 'utf8');
  assert.match(bar, /rtl \? \{ right: 236 \} : \{ left: 236 \}/);
  const page = readFileSync(path.join(repo, 'app/homebrew/HomebrewApp.jsx'), 'utf8');
  assert.match(page, /rtl \? LATIN_IN_RTL : null\], children: p \}/, 'README and release notes');
  assert.match(page, /children: latin\(rtl, app\.name\)/);
  const hero = readFileSync(path.join(repo, 'app/homebrew/AppHero.jsx'), 'utf8');
  assert.match(hero, /rtl \? LATIN_IN_RTL : null\], children: app\.description/);
});

test('what\'s new: shown until seen once for 1.0.2; a player who saw none of the panels since 0.5.2 still learns the stats are on and where they turn off', async () => {
  const { WHATS_NEW } = await load('app/state/whats-new.js');
  assert.equal(WHATS_NEW, '1.0.2');
  assert.match(en['whatsNew.title'], /1\.0\.2/);
  const source = readFileSync(path.join(repo, 'app/ui/WhatsNew.jsx'), 'utf8');
  const items = /var ITEMS = (\[[^\]]+\]);/.exec(source), saw = /var SAW_ONLINE = (\[[^\]]+\]);/.exec(source);
  assert.deepEqual(JSON.parse(items[1]), ['whatsNew.look', 'whatsNew.everything', 'whatsNew.steady', 'whatsNew.installed']);
  assert.deepEqual(JSON.parse(saw[1]), ['0.5.2', '0.5.3', '0.5.4', '0.5.5', '0.5.6']);
  for (const key of [...JSON.parse(items[1]), 'whatsNew.online']) assert.ok(en[key] && en[`${key}Detail`], key);
  for (const key of ['whatsNew.done', 'whatsNew.openHomebrew', 'saver.wake', 'settings.screenSaver', 'downloads.aheadReady']) assert.ok(en[key], key);
  assert.match(source, /itemsFor = \(seen\) => SAW_ONLINE\.includes\(seen\) \? ITEMS : \[\.\.\.ITEMS\.slice\(0, 3\), "whatsNew\.online"\]/);
  assert.match(source, /useState\(\(\) => itemsFor\(lastWhatsNewSeen\(\)\)\)/);
  assert.match(en['whatsNew.onlineDetail'], /anonymous stats/);
  assert.match(en['whatsNew.onlineDetail'], /Settings → About/);
});

// ---- the ✕ on a finished download card (0.5.0 Pre Release 4): it clears the card, it never deletes the game ----
test('a finished card\'s ✕ only clears it from Downloads; the game stays in the library; an unfinished one cancels', async () => {
  const { clearAction } = await load('app/downloads/labels.js');
  for (const state of ['installed', 'downloaded', 'attention', 'extracted', 'file-downloaded']) assert.equal(clearAction(state), 'clear', state);
  for (const state of ['downloading', 'paused', 'failed', 'queued']) assert.equal(clearAction(state), 'cancel', state);
  const job = { id: 'g/1', gameId: 'g', title: 'G', state: 'installed', cleared: true, root: '/data', artifact: { nextAction: 'shadowmount', destination: '/data/homebrew/G.ffpfsc' } };
  const entries = shelfEntries({ jobs: [job], files: [], gameOf: () => undefined });
  assert.equal(entries.length, 1, 'a cleared job is still a game in the library');
});

// 0.5.2: the 33rd download used to drop every finished job from the queue, and the library lost what it knew of
// those games (Make Room, deleting a game with its backport). Now they only leave Downloads, as ✕ does.
const libraryJob = (n, extra = {}) => {
  const title = `PPSA${10000 + n}`;
  return { id: `${title}/r${n}`, gameId: title, titleId: title, title: `Game ${n}`, role: 'game', state: 'installed', root: '/data',
    release: { id: `r${n}`, filename: `Game${n}.exfat`, url: `https://example.com/Game${n}.exfat`, sizeBytes: 1000 },
    artifact: { destination: `/data/homebrew/Game${n}.exfat`, nextAction: 'shadowmount', images: [`/data/homebrew/Game${n}.exfat`] },
    total: 1000, written: 1000, error: '', opened: true, ...extra };
};
function savedQueue(fs, jobs, { gone = [] } = {}) {
  for (const job of jobs) if (!gone.includes(job.id)) fs.file(job.artifact.destination, 1000);
  fs.file('/data/app/JobeesLair/downloads.json', 0, JSON.stringify({ version: 1, jobs }));
}

test('a 33rd download takes the finished ones out of Downloads, and the library keeps every one of them', async () => {
  const fs = memoryFs();
  savedQueue(fs, Array.from({ length: 32 }, (_, n) => libraryJob(n + 1)));
  const queue = queueWith({ fs, downloads: engine(fs) });
  assert.equal(queue.snapshot().filter((job) => job.state === 'installed').length, 32);
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  await settle(queue, id);
  const jobs = queue.snapshot();
  assert.equal(jobs.length, 33, 'nothing is dropped');
  assert.ok(jobs.filter((job) => job.id !== id).every((job) => job.cleared), 'the finished ones left Downloads');
  assert.ok(!jobs.find((job) => job.id === id).cleared);
  assert.equal(shelfEntries({ jobs, files: [], gameOf: () => undefined }).length, 33, 'every game keeps its tile');
  assert.equal(JSON.parse(fs.readFile('/data/app/JobeesLair/downloads.json')).jobs.length, 33, 'and the queue keeps them saved');
});

test('Downloads still holds 32 at most: unfinished ones, and finished ones still waiting on the gamer, stay', async () => {
  const fs = memoryFs();
  const waiting = Array.from({ length: 32 }, (_, n) => libraryJob(n + 1, n < 30 ? { state: 'paused', error: 'Interrupted. Resume to continue.' } : { state: 'installer-required' }));
  savedQueue(fs, waiting);
  const queue = queueWith({ fs, downloads: engine(fs) });
  assert.throws(() => queue.enqueue(game, image('Game.exfat'), '/data'), /Queue has 32 unfinished downloads/);
  assert.equal(queue.snapshot().length, 32);
  assert.ok(queue.snapshot().every((job) => !job.cleared), 'nothing waiting on the gamer is hidden');
});

test('past 160 jobs one is let go, one whose files are gone first; one refused for space changes nothing', async () => {
  const fs = memoryFs();
  const kept = Array.from({ length: 160 }, (_, n) => libraryJob(n + 1, { cleared: true }));
  savedQueue(fs, kept, { gone: [kept[40].id] });
  const queue = queueWith({ fs, downloads: engine(fs) });
  fs.diskUsage = () => ({ total: 1e12, free: 10 });
  assert.throws(() => queue.enqueue(game, image('Game.exfat', 5e9), '/data'), /space|room|free/i);
  assert.equal(queue.snapshot().length, 160, 'a download refused for space lets nothing go');
  fs.diskUsage = () => ({ total: 1e12, free: 1e12 });
  const id = queue.enqueue(game, image('Game.exfat'), '/data');
  await settle(queue, id);
  const ids = queue.snapshot().map((job) => job.id);
  assert.equal(ids.length, 160);
  assert.ok(!ids.includes(kept[40].id), 'the one whose files were gone');
  assert.ok(ids.includes(kept[0].id), 'the oldest stays while a dead one can go');
});

// ---- Homebrew apps in the library (0.5.0 Pre Release 4): their name and picture, not a file name ----
test('library: a homebrew app shows as itself (name, art), and Jobee\'sLair\'s own image is not listed', () => {
  const hb = { id: 'swordpdf/ps5sx2', name: 'PS5SX2', category: 'emulators', icon: 'https://example.com/i.png', files: [] };
  const files = [
    { kind: 'images', path: '/data/homebrew/PPSA99203', name: 'PPSA99203', titleId: 'PPSA99203', isDirectory: true, size: 40e6, root: '/data', installed: true },
    { kind: 'images', path: '/data/homebrew/JobeesLair.exfat', name: 'JobeesLair.exfat', titleId: null, size: 470e6, root: '/data' },
    { kind: 'images', path: '/data/homebrew/Other.exfat', name: 'Other.exfat', titleId: null, size: 1e6, root: '/data' },
  ];
  const homebrewOf = (file) => file.name === 'JobeesLair.exfat' ? { id: 'jobeeslair', name: 'Jobee\'sLair', self: true } : file.name === 'PPSA99203' ? hb : null;
  const entries = shelfEntries({ jobs: [], files, gameOf: () => undefined, homebrewOf });
  assert.deepEqual(entries.map((e) => e.game.title).sort(), ['Other.exfat', 'PS5SX2']);
  assert.equal(entries.find((e) => e.game.title === 'PS5SX2').game.homebrewApp, hb);
});

test('Clear finished tidies every finished card away at once, and only those', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads });
  const a = queue.enqueue(game, image('A.exfat'), '/data');
  const b = queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('B.exfat'), '/data');
  await settle(queue, a);
  await settle(queue, b);
  assert.equal(queue.clearFinished(), 2);
  assert.deepEqual(queue.snapshot().map((job) => job.cleared), [true, true], 'both finished jobs are cleared');
  assert.equal(queue.clearFinished(), 0, 'nothing left to clear');
});

test('Cancel all stops the running download and forgets the queued one; nothing is left on the drive', async () => {
  const fs = memoryFs();
  let started = 0;
  const running = { enqueue: (options) => {
    let fail;
    const done = new Promise((_, reject) => { fail = reject; });
    fs.writeFile(`${options.destination}.part`, 'x'.repeat(10));
    started += 1;
    return { subscribe: (fn) => (fn({ state: 'downloading', written: 10, total: 1000 }), () => {}), done, cancel: () => fail(Object.assign(new Error('cancelled'), { name: 'AbortError' })) };
  } };
  const queue = queueWith({ fs, downloads: running });
  queue.enqueue(game, image('A.exfat'), '/data');
  queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('B.exfat'), '/data');
  for (let i = 0; i < 20 && !started; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started, 1, 'one download runs, the other waits');
  assert.deepEqual(queue.snapshot().map((job) => BUSY.includes(job.state) || job.state === 'queued'), [true, true]);
  assert.equal(await queue.cancelAll(), 2);
  for (let i = 0; i < 50 && queue.snapshot().length; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(queue.snapshot(), [], 'both gone from the queue');
  assert.deepEqual(leftovers(fs), []);
});

// 0.5.2: cards and tiles redraw when a job's shape changes (downloads/shape.js). A Fix it, or a launch after one, is a
// change: the tile's line goes from "It did not start last time" to "Start it to try the fix" and back.
test('a job\'s shape changes with Fix it and with each launch, never with progress', async () => {
  const { shapeOf } = await load('app/downloads/shape.js');
  const job = { id: 'g/1', state: 'installed', error: '', total: 10, root: '/data', launch: { outcome: 'wontStart', verdict: 'crashed', mark: '[01:00:00] a' } };
  const fixed = { ...job, fixIt: { round: 1, mark: '[01:00:00] a', fakelib: 'off', opened: 3 } };
  const relaunched = { ...fixed, launch: { ...job.launch, mark: '[01:05:00] b' } };
  assert.notEqual(shapeOf(fixed), shapeOf(job), 'Fix it');
  assert.notEqual(shapeOf(relaunched), shapeOf(fixed), 'a new launch');
  assert.notEqual(shapeOf({ ...relaunched, fixIt: { ...fixed.fixIt, round: 2, fakelib: 'restored' } }), shapeOf(relaunched), 'the second round');
  assert.equal(shapeOf({ ...job, written: 5, received: 7, bytesPerSecond: 9, connections: 4 }), shapeOf(job), 'progress alone redraws nothing');
});

// The console's installer (Packages.install). `refusals` names, per package file, the errors its next installs fail with.
// `status`: what the console said once it took the package ("completed": every byte in; "playable": still copying).
function installer(refusals = {}, status) {
  return {
    installed: [],
    install({ path }) {
      this.installed.push(path);
      const why = refusals[path.slice(path.lastIndexOf('/') + 1)]?.shift();
      return task(() => {
        if (why) throw new Error(why);
        return status ? { status } : {};
      });
    },
  };
}

test("a PKG downloads to downloads/packages and goes to the console's installer; refused, it waits on Install, which tries again", async () => {
  const fs = memoryFs();
  const packages = installer({ 'PPSA01234-Game.pkg': ['The package could not be installed (0x80990085).'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  assert.equal(queue.installs, true);
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  let job = await settle(queue, id);
  assert.deepEqual(packages.installed, ['/data/downloads/packages/PPSA01234-Game.pkg']);
  assert.equal(job.state, 'installer-required');
  assert.match(job.error, /0x80990085/);
  assert.equal(job.message, en['downloads.installFailed']);
  queue.install(id);
  job = await settle(queue, id);
  assert.equal(job.state, 'installed', job.error);
  // 1.0.2: the console never said it had every byte, so the package stays, and its card offers to delete it.
  assert.equal(job.leftovers, 1000);
  assert.match(job.message, LEFTOVERS_KEPT);
  assert.equal(packages.installed.length, 2);
  assert.ok(fs.exists('/data/downloads/packages/PPSA01234-Game.pkg'), 'the package stays where it downloaded');
});

test('1.0.1: a game download a few KB long is the host\'s page, even unlisted: refused, never unpacked', async () => {
  const fs = memoryFs();
  const archives = extractor(fs, { 'game.exfat': 1000 });
  let extracted = 0; const real = archives.extract; archives.extract = (o) => (extracted++, real(o));
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.rar': 989 }), archives });
  const job = await settle(queue, queue.enqueue(game, { id: 'r', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  assert.notEqual(job.state, 'installed');
  assert.match(job.error, /^Not a game file/);
  assert.equal(extracted, 0, 'nothing was unpacked');
});

test('1.0.1: an unpack cut off earlier is cleared once and unpacked again, not refused for good', async () => {
  const fs = memoryFs();
  const archives = extractor(fs, { 'game.exfat': 1000 });
  let calls = 0; const real = archives.extract;
  archives.extract = (o) => (++calls === 1 ? task(() => { throw new Error(`Archives.extract ${o.destination}: Existing extraction has no matching, valid completion receipt; files preserved.`); }) : real(o));
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.rar': 5e6 }), archives });
  const job = await settle(queue, queue.enqueue(game, { id: 'r', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  assert.equal(calls, 2, 'unpacked again after clearing');
  assert.notEqual(job.state, 'failed', job.error);
});

test('12-30: staging an unpack cut off by a crash left is cleared once a launch and unpacked again, not refused for good', async () => {
  const fs = memoryFs();
  const archives = extractor(fs, { 'game.exfat': 1000 });
  let calls = 0; const real = archives.extract; const stagingSeen = [];
  archives.extract = (o) => {
    ++calls;
    stagingSeen.push(fs.exists(`${o.destination}.extracting`));
    if (calls === 1) {
      fs.mkdir(`${o.destination}.extracting`, { recursive: true });
      fs.file(`${o.destination}.extracting/.ps5-react-stage`, 10, 'P5ST001:another\n');
    }
    return fs.exists(`${o.destination}.extracting`) ? task(() => { throw new Error(`Archives.extract ${o.destination}: Staging belongs to another extraction; files preserved.`); }) : real(o);
  };
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.rar': 5e6 }), archives });
  const job = await settle(queue, queue.enqueue(game, { id: 'r', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  assert.equal(calls, 2, 'unpacked again after clearing');
  assert.deepEqual(stagingSeen, [false, false], 'the staging was gone before the second try');
  assert.notEqual(job.state, 'failed', job.error);
  // Refused again in the same launch: it stops (no loop).
  const fs2 = memoryFs();
  const archives2 = extractor(fs2, {}); let calls2 = 0;
  archives2.extract = (o) => (++calls2, task(() => { throw new Error(`Archives.extract ${o.destination}: Staging belongs to another extraction; files preserved.`); }));
  const queue2 = queueWith({ fs: fs2, downloads: engine(fs2, { 'Game.rar': 5e6 }), archives: archives2 });
  const failed = await settle(queue2, queue2.enqueue(game, { id: 'r', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  assert.equal(calls2, 2, 'once cleared, then it fails');
  assert.equal(failed.state, 'failed');
});

test('1.0.1: an inner archive refused as an earlier unpack never clears the outer unpack that holds it', async () => {
  const fs = memoryFs();
  const archives = extractor(fs, { 'notes.nfo': 10, 'inner.7z': 5e6 });
  const seen = []; const real = archives.extract;
  archives.extract = (o) => { seen.push(o.destination);
    if (o.destination.endsWith('-inner')) return task(() => { throw new Error(`Archives.extract ${o.destination}: Existing extraction has no matching, valid completion receipt; files preserved.`); });
    return real(o); };
  const queue = queueWith({ fs, downloads: engine(fs, { 'Game.rar': 5e6 }), archives });
  await settle(queue, queue.enqueue(game, { id: 'r', provider: 'host', url: 'https://example.com/Game.rar', filename: 'Game.rar' }, '/data'));
  assert.equal(seen.length, 2, 'outer, then inner; the outer is never unpacked again');
  assert.ok(fs.exists(`${seen[0]}/inner.7z`), 'the inner archive is still there');
});

test('1.0.1: a package the console took in whole is deleted after its install; one only playable yet stays', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), packages: installer({}, 'completed') });
  const job = await settle(queue, queue.enqueue(game, image('PPSA01234-Game.pkg', 5e9), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.ok(!fs.exists('/data/downloads/packages/PPSA01234-Game.pkg'), 'the package is gone');
  assert.ok(!fs.exists('/data/downloads/packages/PPSA01234-Game.pkg.complete'));
  assert.equal(job.message, en['downloads.installedFreed'].replace('{size}', '5 GB'));
  // Still copying in the console's Downloads: its package must stay until the console has every byte.
  const fs2 = memoryFs();
  const queue2 = queueWith({ fs: fs2, downloads: engine(fs2), packages: installer({}, 'playable') });
  const job2 = await settle(queue2, queue2.enqueue(game, image('PPSA01234-Game.pkg'), '/data'));
  assert.equal(job2.state, 'installed');
  assert.ok(fs2.exists('/data/downloads/packages/PPSA01234-Game.pkg'), 'kept while the console copies it');
  assert.match(job2.message, LEFTOVERS_KEPT);
  assert.equal(job2.leftovers, 1000, '1.0.2: offered, never deleted by itself');
});

// 1.0.2: "installing GTA 6 takes up twice as much storage": a package delivered in an archive left its unpacked folder.
test('1.0.2: once the console has every byte, the job\'s unpacked folder, archive and package all go; never on a refusal', async () => {
  const fs = memoryFs();
  fs.file('/data/downloads/extracted/Other.zip/keep.pkg', 7);
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'PPSA01234-Game.pkg': 5e9, 'notes.nfo': 10 }), packages: installer({}, 'completed') });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 4e9), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip'), 'the unpacked folder is gone');
  assert.ok(!fs.exists('/data/downloads/archives/Game.zip') && !fs.exists(job.downloadDestination), 'the archive is gone');
  assert.ok(fs.exists('/data/downloads/extracted/Other.zip/keep.pkg'), 'nothing of another download');
  assert.equal(job.leftovers, undefined);
  assert.match(job.message, /^Installed\. It's on the home screen\. Its package was deleted to free/);

  // Refused: everything stays, and nothing is offered for deleting (the package is still to install).
  const fs2 = memoryFs();
  const queue2 = queueWith({ fs: fs2, downloads: engine(fs2), archives: extractor(fs2, { 'PPSA01234-Game.pkg': 5e9 }), packages: installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] }) });
  const id2 = queue2.enqueue(game, image('Game.zip', 4e9), '/data');
  const job2 = await settle(queue2, id2);
  assert.equal(job2.state, 'installer-required');
  assert.ok(fs2.exists('/data/downloads/extracted/Game.zip/PPSA01234-Game.pkg'));
  assert.equal(job2.leftovers, undefined);
  assert.deepEqual(await queue2.deleteLeftovers(id2), { note: null });
  assert.ok(fs2.exists('/data/downloads/extracted/Game.zip/PPSA01234-Game.pkg'), 'a press on a job not installed deletes nothing');
});

// 1.0.2 QA: what else came in the archive (a folder of files, a big file) is not deleted with the folder: the packages go.
test('1.0.2: an unpacked folder holding more than packages and small notes keeps the rest; its packages go', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'PPSA01234-Game.pkg': 5e9, 'Backport/fakelib/libSceAgc.sprx': 3e6, 'notes.nfo': 10 }), packages: installer({}, 'completed') });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 4e9), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip/PPSA01234-Game.pkg'), 'the package is gone');
  assert.ok(fs.exists('/data/downloads/extracted/Game.zip/Backport/fakelib/libSceAgc.sprx'), 'the folder of files that came with it stays');
});

test('1.0.2: a package only playable yet keeps its folder, and one press deletes what is left', async () => {
  const fs = memoryFs();
  const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'PPSA01234-Game.pkg': 5e9, 'notes.nfo': 10 }), packages: installer({}, 'playable') });
  const id = queue.enqueue(game, image('Game.zip', 4e9), '/data');
  let job = await settle(queue, id);
  assert.equal(job.state, 'installed', job.error);
  assert.ok(fs.exists('/data/downloads/extracted/Game.zip/PPSA01234-Game.pkg'), 'kept while the console copies it');
  // The folder, counted once with the package in it (and the notes, and the unpack's receipt).
  assert.ok(job.leftovers > 5e9 + 10 && job.leftovers < 5e9 + 1e3, String(job.leftovers));
  assert.match(job.message, LEFTOVERS_KEPT);
  // Its card's one button (downloads/JobHero.jsx primaryOf, which a test can't load: JSX).
  assert.match(readFileSync(path.join(repo, 'app/downloads/JobHero.jsx'), 'utf8'), /state === "installed" && job\.leftovers > 0\) return \{ action: "deleteLeftovers"/);
  const { findLeftovers } = await load('app/library/leftovers.js');
  const found = findLeftovers({ fs, roots: ['/data'], jobs: queue.snapshot() });
  assert.deepEqual(found.map((item) => [item.kind, item.bytes, item.action]), [['package', job.leftovers, { type: 'deleteLeftovers', jobId: id }]], 'Make Room offers it once');
  const { note } = await queue.deleteLeftovers(id);
  assert.match(note, /^Leftover files deleted\./);
  job = queue.snapshot()[0];
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip'));
  assert.equal(job.state, 'installed');
  assert.equal(job.leftovers, undefined);
  // Loaded again (an install by an earlier build), a package left is noted.
  fs.file('/data/downloads/packages/PPSA01234-Game.pkg', 3e9);
  const saved = JSON.parse(fs.readFile('/data/app/JobeesLair/downloads.json'));
  saved.jobs[0] = { ...saved.jobs[0], downloadDestination: '/data/downloads/packages/PPSA01234-Game.pkg', artifact: { ...saved.jobs[0].artifact, destination: '/data/downloads/packages/PPSA01234-Game.pkg' }, packages: undefined, output: undefined };
  fs.writeFile('/data/app/JobeesLair/downloads.json', JSON.stringify(saved));
  const again = queueWith({ fs, downloads: engine(fs), packages: installer() });
  assert.equal(again.snapshot()[0].leftovers, 3e9);
});

test('1.0.2: the console\'s own "no room" for an install is explained, with the code kept', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  for (const code of ['0x80b21104', '0x80A30002']) {
    const { title, action } = explainError(`Packages.install /data/downloads/packages/PPSA38500-1WsobI.pkg: The console refused the package. (${code})`);
    assert.equal(title, en['errors.installNoRoom']);
    assert.equal(action, en['errors.action.freeOrUsbInstall']);
  }
  assert.doesNotMatch(en['errors.action.freeOrUsbInstall'], /[\u2013\u2014]/);
});

test('1.0.1: a refused package whose game the player then installs another way counts as installed; one refused for a game already there does not', async () => {
  const fs = memoryFs();
  const packages = installer({ 'PPSA01234-Game.pkg': ['The console refused the package.'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  let job = await settle(queue, id);
  assert.equal(job.state, 'installer-required');
  await queue.syncInstalls();
  assert.equal(queue.snapshot()[0].state, 'installer-required', 'not installed yet: still waiting');
  fs.mkdir('/user/app/PPSA01234', { recursive: true });
  await queue.syncInstalls();
  job = queue.snapshot()[0];
  assert.equal(job.state, 'installed');
  assert.equal(job.error, '');
  // 1.0.2: installed another way, the console may still be reading this package: offered, never deleted by itself.
  assert.match(job.message, LEFTOVERS_KEPT);
  assert.ok(fs.exists('/data/downloads/packages/PPSA01234-Game.pkg'));

  // An update of a game the console has, refused: the game being there says nothing of the update.
  const fs2 = memoryFs();
  fs2.mkdir('/user/app/PPSA01234', { recursive: true });
  const queue2 = queueWith({ fs: fs2, downloads: engine(fs2), packages: installer({ 'PPSA01234-Game.pkg': ['The console refused the package.'] }) });
  await settle(queue2, queue2.enqueue(game, image('PPSA01234-Game.pkg'), '/data'));
  await queue2.syncInstalls();
  assert.equal(queue2.snapshot()[0].state, 'installer-required');
});

test('1.0.1: a package refused while the console is short of room says so, with what it needs; with room, the code alone', async () => {
  for (const [free, says] of [[1e9, true], [1e12, false]]) {
    const fs = memoryFs();
    fs.diskUsage = (root) => (root === '/user' ? { total: 1e12, free } : { total: 1e12, free: 1e12 });
    const queue = queueWith({ fs, downloads: engine(fs), packages: installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] }) });
    const job = await settle(queue, queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data'));
    assert.equal(job.state, 'installer-required');
    assert.equal(/^Not enough space to install: needs .+, .+ free$/.test(job.error), says, job.error);
    if (!says) assert.match(job.error, /0x80b21104/, 'with room, the console\'s own code');
  }
});

test('1.0.1: a package renamed or moved before Install says where it went, and the console is not asked', async () => {
  const fs = memoryFs();
  const packages = installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  await settle(queue, id);
  fs.rename('/data/downloads/packages/PPSA01234-Game.pkg', '/data/downloads/packages/Elsewhere.pkg');
  queue.install(id);
  const job = await settle(queue, id);
  assert.equal(job.state, 'installer-required');
  assert.match(job.error, /^The package was moved or renamed\.$/);
  assert.equal(packages.installed.length, 1, 'only the first try reached the console');
});

test('12-30: a package gone because the game was installed another way counts as installed, not "moved or renamed"', async () => {
  const fs = memoryFs();
  const packages = installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  await settle(queue, id);
  // The player installed it from the web file manager, then deleted the package.
  fs.mkdir('/user/app/PPSA01234', { recursive: true });
  fs.remove('/data/downloads/packages/PPSA01234-Game.pkg');
  queue.install(id);
  const job = await settle(queue, id);
  assert.equal(job.state, 'installed', job.error);
  assert.equal(job.error, '');
  assert.equal(packages.installed.length, 1, 'the console is not asked again');
});

test('12-30 QA: a package gone while its title was on the console before it was refused stays "moved or renamed"', async () => {
  const fs = memoryFs();
  fs.mkdir('/user/app/PPSA01234', { recursive: true });
  const packages = installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  assert.equal((await settle(queue, id)).appBefore, true);
  fs.remove('/data/downloads/packages/PPSA01234-Game.pkg');
  queue.install(id);
  const job = await settle(queue, id);
  assert.equal(job.state, 'installer-required');
  assert.match(job.error, /^The package was moved or renamed\.$/);
});

test('12-30 QA: a package of another title ID gone while the catalog\'s title is installed is not counted installed', async () => {
  const fs = memoryFs();
  const logged = [];
  const log = console.log; console.log = (...parts) => logged.push(parts.join(' '));
  try {
    const packages = installer({ 'PPSA01234-PPSA09999-Game.pkg': ['The console refused the package. (0x80b21104)'] });
    const queue = queueWith({ fs, downloads: engine(fs), packages });
    const id = queue.enqueue(game, { ...image('PPSA09999-Game.pkg'), label: 'EUR 9.xx Game - Viki' }, '/data');
    await settle(queue, id);
    fs.mkdir('/user/app/PPSA01234', { recursive: true });
    fs.remove('/data/downloads/packages/PPSA01234-PPSA09999-Game.pkg');
    queue.install(id);
    await settle(queue, id);
  } finally { console.log = log; }
  assert.ok(!logged.some((line) => /is gone and .* is on the console; counted installed/.test(line)), logged.join('\n'));
});

test('12-30 QA: a package on a drive that is gone is never counted installed', async () => {
  const fs = memoryFs();
  fs.mkdir('/mnt/usb0');
  const packages = installer({ 'PPSA01234-Game.pkg': ['The console refused the package. (0x80b21104)'] });
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const id = queue.enqueue(game, image('PPSA01234-Game.pkg'), '/mnt/usb0');
  await settle(queue, id);
  fs.mkdir('/user/app/PPSA01234', { recursive: true });
  fs.removeTree('/mnt/usb0');
  const logged = [];
  const log = console.log; console.log = (...parts) => logged.push(parts.join(' '));
  try {
    queue.install(id);
    await settle(queue, id);
  } finally { console.log = log; }
  assert.ok(!logged.some((line) => /counted installed/.test(line)), logged.join('\n'));
});

test('1.0.1: a package downloaded under a name without its title ID takes it in front before the console sees it', async () => {
  const fs = memoryFs();
  const packages = installer();
  const queue = queueWith({ fs, downloads: engine(fs), packages });
  const job = await settle(queue, queue.enqueue(game, image('1WsobI.pkg'), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.deepEqual(packages.installed, ['/data/downloads/packages/PPSA01234-1WsobI.pkg']);
  assert.ok(fs.exists('/data/downloads/packages/PPSA01234-1WsobI.pkg') && !fs.exists('/data/downloads/packages/1WsobI.pkg'));
  assert.equal(job.downloadDestination || job.artifact.destination, '/data/downloads/packages/PPSA01234-1WsobI.pkg', 'the download follows the file');
});

test('1.0.1: an update or DLC refused for a game the console has, or an install cut off by closing the app, never counts as installed', async () => {
  const fs = memoryFs();
  fs.mkdir('/user/app/PPSA01234', { recursive: true });
  const first = queueWith({ fs, downloads: engine(fs), packages: { install: () => ({ subscribe: () => () => {}, done: new Promise(() => {}), cancel() {} }) } });
  const id = first.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  for (let i = 0; i < 200 && first.snapshot()[0].state !== 'installing'; i++) await new Promise((resolve) => setImmediate(resolve));
  const next = queueWith({ fs, downloads: engine(fs), packages: installer() });
  await next.syncInstalls();
  assert.equal(next.snapshot()[0].state, 'installer-required', 'cut off mid-install: its folder proves nothing');
  const fs2 = memoryFs();
  const queue = queueWith({ fs: fs2, downloads: engine(fs2), packages: installer({ 'PPSA01234-Patch.pkg': ['The console refused the package.'] }) });
  const patch = { ...image('PPSA01234-Patch.pkg'), category: 'update' };
  await settle(queue, queue.enqueue(game, patch, '/data'));
  fs2.mkdir('/user/app/PPSA01234', { recursive: true });
  await queue.syncInstalls();
  assert.equal(queue.snapshot()[0].state, 'installer-required', 'an update: the game being there says nothing of it');
  void id;
  // 1.0.2: as the catalog lists them: the category is "game" for every file, and only the label says it is DLC.
  const fs3 = memoryFs();
  const dlcQueue = queueWith({ fs: fs3, downloads: engine(fs3), packages: installer({ 'PPSA01234-Extra.pkg': ['The console refused the package.'] }) });
  await settle(dlcQueue, dlcQueue.enqueue(game, { ...image('PPSA01234-Extra.pkg'), category: 'game', label: 'EUR 4.51 DLC (@someone) - Direct' }, '/data'));
  fs3.mkdir('/user/app/PPSA01234', { recursive: true });
  await dlcQueue.syncInstalls();
  assert.deepEqual([dlcQueue.snapshot()[0].role, dlcQueue.snapshot()[0].state], ['dlc', 'installer-required'], 'DLC: the same');
});

test('1.0.1: the install messages are told in the player\'s words, with the sizes; a game\'s name never picks the advice', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  const room = explainError('Not enough space to install: needs 202 GB, 31 GB free');
  assert.equal(room.title, en['errors.installNoSpace'].replace('{need}', '202 GB').replace('{free}', '31 GB'));
  assert.equal(room.action, en['errors.action.freeThenInstall']);
  const moved = explainError('The package was moved or renamed.');
  assert.deepEqual([moved.title, moved.action], [en['errors.packageMoved'], en['errors.action.installFromFiles']]);
});

test("an archive of packages installs the game's first and its backport's last; a backport the console refuses does not fail the game", async () => {
  const fs = memoryFs();
  const packages = installer({ 'Game-backport-4.xx.pkg': ['The console refused the package.'] });
  const archives = extractor(fs, { 'Backport/Game-backport-4.xx.pkg': 50, 'Game.pkg': 900 });
  const queue = queueWith({ fs, downloads: engine(fs), archives, packages });
  // A PS4 game's (0.5.5: a PS5 game's package from an archive waits on Install above 11.60, below).
  const ps4Game = { ...game, id: 'CUSA01234', titleId: 'CUSA01234' };
  const job = await settle(queue, queue.enqueue(ps4Game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.deepEqual(packages.installed.map((path) => path.slice(path.lastIndexOf('/') + 1)), ['Game.pkg', 'Game-backport-4.xx.pkg']);
  assert.ok(!fs.exists('/data/downloads/archives/Game.zip'), 'the archive goes once it is unpacked');
});

test('a PS5 package from a source that never said so installs by itself on any firmware (1.0; 0.5.5 held it above 11.60)', async () => {
  for (const firmware of ['13.60', '14.40', '11.00']) {
    const fs = memoryFs();
    const packages = installer();
    const queue = queueWith({ fs, downloads: engine(fs), archives: extractor(fs, { 'Game.pkg': 900 }), packages, firmware: () => firmware });
    const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
    assert.equal(job.state, 'installed', `${firmware}: ${job.error}`);
    assert.deepEqual(packages.installed.map((path) => path.slice(path.lastIndexOf('/') + 1)), ['Game.pkg']);
  }
});

test('an install cut off by closing the app waits on Install at the next launch, and Install finishes it', async () => {
  const fs = memoryFs();
  const stuck = { install: () => ({ subscribe: () => () => {}, done: new Promise(() => {}), cancel() {} }) };
  const first = queueWith({ fs, downloads: engine(fs), packages: stuck });
  const id = first.enqueue(game, image('PPSA01234-Game.pkg'), '/data');
  for (let i = 0; i < 200 && first.snapshot()[0].state !== 'installing'; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(first.snapshot()[0].state, 'installing');
  // The app closes during the install; the next launch reads the queue it left.
  const packages = installer();
  const next = queueWith({ fs, downloads: engine(fs), packages });
  assert.equal(next.snapshot()[0].state, 'installer-required');
  next.install(id);
  const job = await settle(next, id);
  assert.equal(job.state, 'installed', job.error);
  assert.deepEqual(packages.installed, ['/data/downloads/packages/PPSA01234-Game.pkg']);
});

// 0.5.4: a Text node keeps 255 bytes (ps5-react docs/TEXT.md); a longer paragraph goes in pieces (ui/LongText.jsx).
test('long text: split into pieces the engine keeps whole, at sentences, then clauses, then words, losing nothing', async () => {
  const { splitBytes, byteLength } = await load('app/i18n/fit.js');
  assert.deepEqual(splitBytes('Short.'), ['Short.']);
  const english = 'First sentence is here, with a clause. Second one, version 0.5.4, stays whole! Third? '.repeat(4).trim();
  const pieces = splitBytes(english, 100);
  assert.ok(pieces.every((piece) => byteLength(piece) <= 100), pieces.join(' | '));
  assert.ok(pieces.every((piece) => /[.!?]$/.test(piece)), 'whole sentences where they fit');
  assert.ok(!pieces.some((piece) => /0\.$|^5\./.test(piece)), "a number's dot is no sentence end");
  assert.equal(pieces.join(' '), english);
  const word = 'x'.repeat(300);
  assert.deepEqual(splitBytes(word).map(byteLength), [255, 45], 'one long word: by characters');
  const dir = path.join(repo, 'app/i18n/locales');
  let checked = 0;
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) for (const [key, text] of Object.entries(JSON.parse(readFileSync(path.join(dir, file), 'utf8')))) {
    const code = file.slice(0, -5);
    if (byteLength(text) <= 255) continue;
    const parts = splitBytes(text);
    assert.ok(parts.every((part) => byteLength(part) <= 255), `${code} ${key}`);
    assert.equal(parts.join('').replace(/\s+/g, ''), text.replace(/\s+/g, ''), `${code} ${key}: nothing lost`);
    assert.ok(parts.every((part) => !/^\p{M}/u.test(part)), `${code} ${key}: no piece starts with a mark`);
    checked++;
  }
  assert.ok(checked > 100, `${checked} long messages`);
});

// 0.5.4: no PS4 game has a logo, so the carousel took none and the app stopped reading its first slide.
test('the Discover carousel takes games with a banner alone when too few have a logo', async () => {
  const { SLIDES, pickFeatured } = await load('app/browse/featured.js');
  const game = (id, logo) => ({ id, title: id, developer: id, genres: [], art: { hero: `https://example.com/${id}.jpg`, ...logo ? { logo: `https://example.com/${id}.png` } : {} } });
  const banners = Array.from({ length: 8 }, (_, i) => game(`CUSA0000${i}`, false));
  assert.equal(pickFeatured(banners).length, SLIDES);
  const logos = Array.from({ length: SLIDES }, (_, i) => game(`PPSA0000${i}`, true));
  assert.ok(pickFeatured([...banners, ...logos]).every((picked) => picked.art.logo), 'enough logos: only those');
  assert.deepEqual(pickFeatured(banners.map((picked) => ({ ...picked, art: {} }))), []);
});

test('games the maker pins to the carousel come first, in order; one without a banner is skipped (1.0)', async () => {
  const { SLIDES, pickFeatured } = await load('app/browse/featured.js');
  const game = (id, hero = true) => ({ id, title: id, developer: id, genres: [], art: hero ? { hero: `https://example.com/${id}.jpg` } : {} });
  const list = [...Array.from({ length: 8 }, (_, i) => game(`PPSA0000${i}`)), game('PPSA38500'), game('PPSA09999', false)];
  const picked = pickFeatured(list, Math.random, ['PPSA38500', 'PPSA09999', 'PPSA00003']);
  assert.equal(picked.length, SLIDES);
  assert.deepEqual(picked.slice(0, 2).map((g) => g.id), ['PPSA38500', 'PPSA00003']);
  assert.ok(!picked.some((g) => g.id === 'PPSA09999'), 'no banner, no slide');
});

// ---- 0.5.5 ----

test('an archive holding another archive set is unpacked again, from its first volume, and the game placed (0.5.5)', async () => {
  const fs = memoryFs();
  const outer = extractor(fs, { 'Game-GRP/game.nfo': 1, 'Game-GRP/game.rar': 400, 'Game-GRP/game.r00': 400 });
  const inner = extractor(fs, { 'Game.exfat': 900 });
  const asked = [];
  const archives = { streams: false, inspect: outer.inspect, extract(options) { asked.push(options.sources[0]); return (asked.length === 1 ? outer : inner).extract(options); } };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.deepEqual(asked.slice(1), ['/data/downloads/extracted/Game.zip/Game-GRP/game.rar'], 'the inner set from its first volume');
  assert.deepEqual(job.artifact.images, ['/data/homebrew/Game.exfat']);
  assert.ok(!fs.exists('/data/downloads/extracted/Game.zip'), 'the first unpack is deleted');
  assert.ok(!fs.exists('/data/downloads/archives/Game.zip'), 'and so is the download');
});

test('an unpack that gave an image is never unpacked again, even with an archive beside it (0.5.5)', async () => {
  const fs = memoryFs();
  const asked = [];
  const base = extractor(fs, { 'Game.exfat': 900, 'extras/bonus.rar': 10 });
  const archives = { ...base, extract(options) { asked.push(options.sources[0]); return base.extract(options); } };
  const queue = queueWith({ fs, downloads: engine(fs), archives });
  const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), '/data'));
  assert.equal(job.state, 'downloaded', job.error);
  assert.equal(asked.length, 1);
});

test('a busy server (HTTP 429 or 5xx) gets two more tries by itself, minutes apart; a gone link gets none (0.5.5, issue #2)', async () => {
  const fs = memoryFs();
  let answer = 'HTTP 503';
  const downloads = { enqueue: () => task(() => { throw new Error(`Downloads.enqueue /data/downloads/images/Game.exfat: server answered ${answer}`); }) };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  const id = queue.enqueue(game, image('Game.exfat', 500), '/data');
  let job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  const soon = Date.now() + 3 * 6e4;
  assert.ok(Math.abs(job.retryAt - soon) < 5e3, 'tried again in three minutes');
  queue.resume(id);
  job = await settle(queue, id);
  assert.ok(job.retryAt > Date.now() + 9 * 6e4, 'then in ten');
  queue.resume(id);
  job = await settle(queue, id);
  assert.equal(job.retryAt, undefined, 'then it waits on the player');
  answer = 'HTTP 404';
  const gone = queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('Other.exfat', 500), '/data');
  job = await settle(queue, gone);
  assert.equal(job.state, 'failed');
  assert.equal(job.retryAt, undefined, 'a gone link is not tried again');
});

test('1.0.2 cycle 2: a short network drop is tried again by itself at 30 s, 2 min and 10 min, then stops in plain words', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  const fs = memoryFs();
  let answer = 'Timeout was reached';
  const downloads = { enqueue: () => task(() => { throw new Error(`Downloads.enqueue /data/downloads/images/Game.exfat: ${answer}`); }) };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  const id = queue.enqueue(game, image('Game.exfat', 500), '/data');
  let job = await settle(queue, id);
  const near = (at, ms) => Math.abs(at - (Date.now() + ms)) < 5e3;
  assert.equal(job.state, 'failed');
  assert.ok(near(job.retryAt, 30e3), 'in 30 s');
  for (const [next, ms] of [['SSL connect error', 2 * 6e4], ['Resolving timed out after 10000 milliseconds', 10 * 6e4]]) {
    answer = next;
    queue.resume(id);
    job = await settle(queue, id);
    assert.ok(near(job.retryAt, ms), `${next}: in ${ms / 1e3} s`);
  }
  answer = 'Connection reset by peer';
  queue.resume(id);
  job = await settle(queue, id);
  assert.equal(job.retryAt, undefined, 'three tries, then it waits on the player');
  assert.match(job.error, /^The connection kept dropping \(4 times\): Connection reset by peer$/);
  assert.equal(explainError(job.error).title, en['errors.connectionDrops']);
  assert.equal(explainError(job.error).action, en['errors.action.checkThenResume']);
  // A DNS block is not a drop: said as such, no try by itself.
  answer = 'Could not resolve host: example.com';
  const blocked = await settle(queue, queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('Other.exfat', 500), '/data'));
  assert.equal(blocked.retryAt, undefined);
  // Waiting for its try, Pause holds it for the player.
  answer = 'Operation too slow. Less than 1 bytes/sec transferred the last 60 seconds';
  const slow = queue.enqueue({ ...game, id: 'PPSA05679', titleId: 'PPSA05679' }, image('Third.exfat', 500), '/data');
  job = await settle(queue, slow);
  assert.ok(job.retryAt);
  queue.pause(slow);
  job = queue.snapshot().find((item) => item.id === slow);
  assert.equal(job.state, 'paused');
  assert.equal(job.retryAt, undefined);
});

// Cycle 2: an engine whose download reports progress `ticks` times before it lands, and can be cancelled meanwhile.
function tickingEngine(fs, ticks = 30) {
  return {
    requests: [],
    enqueue(options) {
      this.requests.push(options);
      let listener = () => {};
      let cancelled = null;
      const done = new Promise((resolve, reject) => {
        let n = 0;
        const step = () => {
          if (cancelled) return reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
          if (n++ < ticks) { listener({ state: 'downloading', written: n * 10, total: 1000 }); return setImmediate(step); }
          fs.file(options.destination, options.expectedBytes ?? 1000);
          fs.file(`${options.destination}.complete`, 0, 'receipt');
          resolve({ written: 1000, total: 1000 });
        };
        setImmediate(step);
      });
      done.catch(() => {});
      return { done, cancel() { cancelled = true; }, subscribe(fn) { listener = fn; return () => { listener = () => {}; }; } };
    },
  };
}

test('1.0.2 cycle 2: a queue save that fails never stops a download; the last saved queue stays, saved again once it can be', async () => {
  const fs = memoryFs();
  const write = fs.writeFile.bind(fs);
  let full = false;
  const tried = [];
  fs.writeFile = (p, text, options) => {
    if (p.endsWith('downloads.json.tmp')) tried.push(options?.sync);
    if (full && p.endsWith('downloads.json.tmp')) { write(p, String(text).slice(0, 10)); throw new Error('fs.writeFile ' + p + ': No space left on device'); }
    return write(p, text, options);
  };
  const queue = queueWith({ fs, downloads: tickingEngine(fs, 45), archives: extractor(fs, {}) });
  const id = queue.enqueue(game, image('Game.exfat', 1000), '/data');
  const saved = fs.readFile('/data/app/JobeesLair/downloads.json');
  full = true;
  let job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  assert.doesNotMatch(job.error || '', /Queue save failed/);
  assert.ok(!fs.exists('/data/app/JobeesLair/downloads.json.tmp'), 'a half-written queue file is taken away');
  assert.equal(fs.readFile('/data/app/JobeesLair/downloads.json'), saved, 'the last saved queue is kept');
  assert.ok(tried.every((sync) => sync === true), 'every save is synced before its rename');
  full = false;
  queue.pause(id);
  job = queue.snapshot().find((item) => item.id === id);
  assert.match(fs.readFile('/data/app/JobeesLair/downloads.json'), /"state":"downloaded"/, 'saved again at the next change');
  // A new download is refused while its queue can't be saved.
  full = true;
  assert.throws(() => queue.enqueue({ ...game, id: 'PPSA05681', titleId: 'PPSA05681' }, image('Other.exfat', 1000), '/data'), /No space left/);
});

test('1.0.2 cycle 2: a download writing to the console pauses below 512 MiB free, with words saying why; a USB one goes on', async () => {
  for (const [root, paused] of [['/data', true], ['/mnt/usb0', false]]) {
    const fs = memoryFs();
    let free = 1e12;
    fs.diskUsage = (path) => ({ total: 1e12, free: path.startsWith('/data') ? free : 1e12 });
    fs.mkdir(root, { recursive: true });
    const queue = queueWith({ fs, downloads: tickingEngine(fs, 45), archives: extractor(fs, {}) });
    const id = queue.enqueue(game, image('Game.exfat', 1000), root);
    free = 300 * 1024 ** 2;
    const job = await settle(queue, id);
    if (paused) {
      assert.equal(job.state, 'paused');
      const { formatBytes } = await load('app/state/size.js');
      assert.equal(job.message, en['downloads.reservePaused'].replace('{free}', formatBytes(300 * 1024 ** 2)));
      assert.equal(job.error, '');
    } else {
      assert.equal(job.state, 'downloaded', job.error);
    }
  }
});

test('1.0.2 pre.5: an unpack to the console pauses below 512 MiB free too; one to a USB drive goes on', async () => {
  for (const [root, paused] of [['/data', true], ['/mnt/usb0', false]]) {
    const fs = memoryFs();
    let free = 1e12;
    fs.diskUsage = (path) => ({ total: 1e12, free: path.startsWith('/data') ? free : 1e12 });
    fs.mkdir(root, { recursive: true });
    const base = extractor(fs, { 'Game.exfat': 900 });
    const archives = { ...base, extract(options) {
      let cancelled = false;
      let listener = () => {};
      const done = new Promise((resolve, reject) => {
        let n = 0;
        const step = () => {
          if (cancelled) return reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
          if (n++ < 5) { free = 300 * 1024 ** 2; listener({ state: 'running', written: n * 100, total: 900 }); return setImmediate(step); }
          base.extract(options).done.then(resolve, reject);
        };
        setImmediate(step);
      });
      done.catch(() => {});
      return { done, cancel() { cancelled = true; }, subscribe(fn) { listener = fn; return () => { listener = () => {}; }; } };
    } };
    const queue = queueWith({ fs, downloads: engine(fs), archives });
    const job = await settle(queue, queue.enqueue(game, image('Game.zip', 500), root));
    if (paused) {
      assert.equal(job.state, 'paused', job.error);
      const { formatBytes } = await load('app/state/size.js');
      assert.equal(job.message, en['downloads.reservePaused'].replace('{free}', formatBytes(300 * 1024 ** 2)));
    } else {
      assert.equal(job.state, 'downloaded', job.error);
    }
  }
});

test('a new download starts on the drive the last one went to while it has room, else the first that has (0.5.5, issue #2)', async () => {
  const { startingDrive } = await load('app/state/last-drive.js');
  const roots = ['/data', '/mnt/ext0', '/mnt/usb0'];
  const room = new Set(['/data', '/mnt/ext0']);
  const fits = (root) => room.has(root);
  assert.equal(startingDrive(roots, fits, '/mnt/ext0'), 1, 'the last one used');
  assert.equal(startingDrive(roots, fits, '/mnt/usb0'), 0, 'full: the first with room');
  assert.equal(startingDrive(roots, fits, '/mnt/gone'), 0, 'unplugged: the first with room');
  assert.equal(startingDrive(roots, fits, null), 0, 'never chosen: as before');
  assert.equal(startingDrive(roots, () => false, '/mnt/ext0'), 0, 'none has room: the first');
});

test("a download tells the shared list its catalog link was gone, or worked; never a debrid service's (0.5.5)", async () => {
  const { onOutcome } = await load('app/state/link-health.js');
  const heard = [];
  const stop = onOutcome((link, ok) => heard.push([link, ok]));
  const fs = memoryFs();
  let answer = null;
  const downloads = { enqueue: (options) => (answer ? task(() => { throw new Error(`Downloads.enqueue ${options.destination}: server answered ${answer}`); }) : engine(fs).enqueue(options)) };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  await settle(queue, queue.enqueue(game, image('Good.exfat', 500), '/data'));
  answer = 'HTTP 404';
  await settle(queue, queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('Gone.exfat', 500), '/data'));
  await settle(queue, queue.enqueue({ ...game, id: 'PPSA09999', titleId: 'PPSA09999' }, { ...image('Debrid.exfat', 500), debrid: 'torbox' }, '/data'));
  stop();
  assert.deepEqual(heard, [['https://example.com/Good.exfat', true], ['https://example.com/Gone.exfat', false]]);
});

// ---- 1.0.2 (Experimental, overnight A2): the download service's marks and install while downloading ----------------

test('1.0.2: a .pkg download is marked "then install" (the download service installs it as it lands); other files are not', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const queue = queueWith({ fs, downloads, packages: installer({}, 'completed') });
  await settle(queue, queue.enqueue(game, image('PPSA01234-Game.pkg'), '/data'));
  assert.equal(downloads.requests[0].thenInstall, true);
  assert.equal(downloads.requests[0].thenName, 'Test Game');
  const fs2 = memoryFs();
  const downloads2 = engine(fs2);
  const queue2 = queueWith({ fs: fs2, downloads: downloads2 });
  await settle(queue2, queue2.enqueue(game, image('Game.exfat'), '/data'));
  assert.equal(downloads2.requests[0].thenInstall, undefined);
  // No installer (desktop, PS4): nothing to install, no mark.
  const fs3 = memoryFs();
  const downloads3 = engine(fs3);
  const queue3 = queueWith({ fs: fs3, downloads: downloads3 });
  await settle(queue3, queue3.enqueue(game, image('PPSA01234-Game.pkg'), '/data'));
  assert.equal(downloads3.requests[0].thenInstall, undefined);
});

function streamer({ fail = false, askLink = false } = {}) {
  const packages = installer({}, 'completed');
  packages.streams = [];
  packages.relinks = [];
  packages.installStream = (options) => {
    packages.streams.push(options);
    let listener = () => {};
    const done = new Promise((resolve, reject) => setImmediate(() => {
      if (askLink) listener({ state: 'installing', written: 10, total: 100, needsLink: true });
      setImmediate(() => (fail ? reject(new Error('Packages.install x: The console refused the package. (0x80b21164)')) : resolve({ status: 'completed', served: 100 })));
    }));
    done.catch(() => {});
    return { id: 7, done, cancel() {}, subscribe(fn) { listener = fn; fn({ state: 'queued', written: 0, total: null }); return () => { listener = () => {}; }; } };
  };
  packages.relink = (id, url) => { packages.relinks.push([id, url]); return true; };
  return packages;
}

test('1.0.2: install while downloading: chosen for a .pkg, the console installs from its link; nothing downloads', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const packages = streamer({ askLink: true });
  const queue = queueWith({ fs, downloads, packages, streamInstall: () => true });
  const release = { ...image('PPSA01234-Game.pkg', 5e9), headers: undefined };
  queue.wantStream(`${game.id}/${release.id}`);
  const job = await settle(queue, queue.enqueue(game, release, '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.equal(downloads.requests.length, 0, 'nothing went to the drive');
  assert.equal(packages.installed.length, 0, 'no package install from a file');
  assert.equal(packages.streams.length, 1);
  assert.equal(packages.streams[0].url, 'https://example.com/PPSA01234-Game.pkg');
  assert.equal(packages.streams[0].key, '/data/downloads/packages/PPSA01234-Game.pkg');
  assert.equal(packages.streams[0].name, 'Test Game');
  assert.equal(packages.relinks.length, 1, 'its link asked for again once');
  assert.equal(packages.relinks[0][0], 7);
  assert.equal(job.streamInstall, undefined);
});

test('1.0.2: install while downloading that fails downloads the package the usual way and installs it', async () => {
  const fs = memoryFs();
  const downloads = engine(fs);
  const packages = streamer({ fail: true });
  const queue = queueWith({ fs, downloads, packages, streamInstall: () => true });
  const release = image('PPSA01234-Game.pkg', 5e9);
  queue.wantStream(`${game.id}/${release.id}`);
  const job = await settle(queue, queue.enqueue(game, release, '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.equal(packages.streams.length, 1);
  assert.equal(downloads.requests.length, 1, 'downloaded after all');
  assert.deepEqual(packages.installed, ['/data/downloads/packages/PPSA01234-Game.pkg']);
});

test('1.0.2: install while downloading is not used unless chosen, offered (Settings) and a package', async () => {
  for (const [streamInstall, want, file] of [[() => true, false, 'PPSA01234-Game.pkg'], [() => false, true, 'PPSA01234-Game.pkg'], [() => true, true, 'Game.exfat']]) {
    const fs = memoryFs();
    const downloads = engine(fs);
    const packages = streamer();
    const queue = queueWith({ fs, downloads, packages, streamInstall });
    const release = image(file);
    if (want) queue.wantStream(`${game.id}/${release.id}`);
    await settle(queue, queue.enqueue(game, release, '/data'));
    assert.equal(packages.streams.length, 0, `${file} ${want}`);
    assert.equal(downloads.requests.length, 1);
  }
});

test('1.0.2 cycle 2: install while downloading for this download only: the setting off, the drive too small, nothing written', async () => {
  const fs = memoryFs();
  fs.diskUsage = () => ({ total: 1e12, free: 3e9 });
  const downloads = engine(fs);
  const packages = streamer();
  const queue = queueWith({ fs, downloads, packages, streamInstall: () => false });
  assert.equal(queue.canStream, true);
  const release = image('PPSA01234-Game.pkg', 5e9);
  // As picked: the drive can't hold it.
  assert.throws(() => queue.enqueue(game, release, '/data'), /Not enough space/);
  queue.wantStream(`${game.id}/${release.id}`, true, { once: true });
  const job = await settle(queue, queue.enqueue(game, release, '/data'));
  assert.equal(job.state, 'installed', job.error);
  assert.equal(packages.streams.length, 1);
  assert.equal(downloads.requests.length, 0);
  // Its fall-back download still asks the drive: the stream refused, it says there is no room, not a disk error later.
  const fs2 = memoryFs();
  fs2.diskUsage = () => ({ total: 1e12, free: 3e9 });
  const downloads2 = engine(fs2);
  const failing = streamer({ fail: true });
  const queue2 = queueWith({ fs: fs2, downloads: downloads2, packages: failing, streamInstall: () => false });
  queue2.wantStream(`${game.id}/${release.id}`, true, { once: true });
  const failed = await settle(queue2, queue2.enqueue(game, release, '/data'));
  assert.equal(failed.state, 'failed');
  assert.match(failed.error, /^Not enough space on \/data: needs 5 GB, 3 GB free$/);
  assert.equal(downloads2.requests.length, 0);
  // Pre Release 5 (QA C2 #1): Retry tries installing as it downloads again, not the download that can't fit.
  queue2.resume(failed.id);
  const again = await settle(queue2, failed.id);
  assert.equal(failing.streams.length, 2, 'streamed again on Retry');
  assert.equal(again.state, 'failed');
});

test('1.0.2 pre.5: a file from TorBox My files gets a new link on Retry, and when picked again after it failed', async () => {
  const { releaseOf } = await load('app/state/torbox-files.js');
  const fs = memoryFs();
  const asked = [];
  let dead = true;
  const downloads = { enqueue: (options) => {
    asked.push(options.url);
    return task(() => {
      if (dead) throw new Error(`Downloads.enqueue ${options.destination}: HTTP 410`);
      fs.file(options.destination, 5000);
      fs.file(`${options.destination}.complete`, 0, 'receipt');
      return { written: 5000, total: 5000 };
    });
  } };
  const links = [];
  const relinkPersonal = async (file) => { links.push(file); return `https://store-1.weur.tb-cdn.st/dl/FRESH${links.length}`; };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}), relinkPersonal });
  const file = { kind: 'torrent', id: 11, fileId: 3, name: 'Party.exfat', size: 5000, item: 'Party' };
  const tgame = { id: 'TORBOX', titleId: 'TORBOX', title: 'Party' };
  const id = queue.enqueue(tgame, releaseOf(file, 'https://store-1.weur.tb-cdn.st/dl/OLD'), '/data');
  let job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.deepEqual(job.release.torboxFile, { kind: 'torrent', id: 11, fileId: 3 });
  // Retry: TorBox is asked for the file again, and that link is the one downloaded.
  queue.resume(id);
  job = await settle(queue, id);
  assert.deepEqual(links, [{ kind: 'torrent', id: 11, fileId: 3 }]);
  assert.equal(asked.at(-1), 'https://store-1.weur.tb-cdn.st/dl/FRESH1');
  // Picked again in My files (its link just asked for): that link, with no second ask.
  assert.equal(queue.enqueue(tgame, releaseOf(file, 'https://store-1.weur.tb-cdn.st/dl/PICKED'), '/data'), id);
  job = await settle(queue, id);
  assert.equal(links.length, 1);
  assert.equal(asked.at(-1), 'https://store-1.weur.tb-cdn.st/dl/PICKED');
  // A live link: it finishes.
  dead = false;
  queue.resume(id);
  job = await settle(queue, id);
  assert.equal(job.state, 'downloaded', job.error);
  assert.equal(asked.at(-1), 'https://store-1.weur.tb-cdn.st/dl/FRESH2');
});

// 1.0.2 Pre Release 4 (QA #1): a partial goes on with the range size its checkpoint was saved with.
// The engine's .resume header: "P5RDL001", total and range size as little-endian 64-bit numbers.
function resumeHeader(total, rangeBytes) {
  const u64 = (value) => { let out = ''; for (let i = 0; i < 8; i++) { out += String.fromCharCode(value % 256); value = Math.floor(value / 256); } return out; };
  return `P5RDL001${u64(total)}${u64(rangeBytes)}${'\0'.repeat(4 + 65)}`;
}
function checkpointFs() {
  const fs = memoryFs();
  fs.readBytes = (p, offset, length) => fs.readFile(p).slice(offset, offset + length);
  return fs;
}
const MiB = 1024 ** 2;
const TB = (name) => `https://nexus-1.neur.tb-cdn.st/dl/${name}`;

test('1.0.2 pre.4: a single file kept from before goes on with its checkpoint\'s range size; a new one gets its host\'s', async () => {
  for (const [url, kept, want] of [
    [TB('Game.exfat'), 16 * MiB, 16 * MiB], // begun on TorBox before this build: stays 16 MiB, not 128
    [TB('Game.exfat'), null, 128 * MiB], // nothing kept: TorBox's size
    ['https://example.com/Game.exfat', 16 * MiB, 16 * MiB],
    ['https://example.com/Game.exfat', null, 16 * MiB],
  ]) {
    const fs = checkpointFs();
    if (kept) {
      fs.file('/data/downloads/images/Game.exfat.part', 400);
      fs.file('/data/downloads/images/Game.exfat.resume', 0, resumeHeader(1000, kept));
    }
    const downloads = engine(fs);
    const queue = queueWith({ fs, downloads });
    const job = await settle(queue, queue.enqueue(game, { ...image('Game.exfat'), url }, '/data'));
    assert.equal(job.state, 'downloaded', job.error);
    assert.equal(downloads.requests[0].rangeBytes, want, `${url} kept ${kept}`);
  }
});

test('1.0.2 pre.4: a part begun by Pre Release 3 (engine default 32 MiB) keeps its progress, on TorBox too', async () => {
  const set = (url) => ({ id: 'set', provider: 'host', filename: 'Game', parts: [1, 2].map((number) => ({ number, sources: [{ url: url(number), sizeBytes: 100 }] })) });
  for (const [url, kept, readable, want] of [
    [(n) => TB(`Game.part${n}.rar`), 32 * MiB, true, [32 * MiB, 128 * MiB]], // part 1 switched onto tb-cdn with bytes kept
    [(n) => `https://example.com/Game.part${n}.rar`, 32 * MiB, true, [32 * MiB, 32 * MiB]],
    [(n) => TB(`Game.part${n}.rar`), 32 * MiB, false, [32 * MiB, 128 * MiB]], // no checkpoint read: the size pre.3 parts had
    [(n) => TB(`Game.part${n}.rar`), 8 * MiB, true, [8 * MiB, 128 * MiB]], // whatever the checkpoint says
  ]) {
    const fs = readable ? checkpointFs() : memoryFs();
    fs.file('/data/downloads/sets/Game/part-1.bin.part', 40);
    fs.file('/data/downloads/sets/Game/part-1.bin.resume', 0, resumeHeader(100, kept));
    const downloads = engine(fs);
    const queue = queueWith({ fs, downloads, archives: extractor(fs, { 'Game.exfat': 150 }) });
    const job = await settle(queue, queue.enqueue(game, set(url), '/data'));
    assert.equal(job.state, 'downloaded', job.error);
    assert.deepEqual(downloads.requests.map((request) => request.rangeBytes), want, `kept ${kept} readable ${readable}`);
  }
});

test('1.0.2 pre.4: the work count for "When downloads finish" holds queued and active jobs and a retry waiting, not one failed for good', async () => {
  const fs = memoryFs();
  let answer = 'HTTP 503';
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const downloads = {
    enqueue: (options) => options.destination.endsWith('Slow.exfat')
      ? { subscribe: () => () => {}, done: held.then(() => { fs.file(options.destination, 500); return { written: 500, total: 500 }; }), cancel() {} }
      : task(() => { throw new Error(`Downloads.enqueue ${options.destination}: server answered ${answer}`); }),
  };
  const queue = queueWith({ fs, downloads, archives: extractor(fs, {}) });
  assert.equal(queue.workCount(), 0);
  const id = queue.enqueue(game, image('Game.exfat', 500), '/data');
  assert.ok(queue.workCount() >= 1, 'queued');
  let job = await settle(queue, id);
  assert.equal(job.state, 'failed');
  assert.ok(job.retryAt, 'a busy server: it tries again by itself');
  assert.equal(queue.workCount(), 1, 'the retry waiting is work still coming');
  // Another download running beside it counts too.
  const slow = queue.enqueue({ ...game, id: 'PPSA05678', titleId: 'PPSA05678' }, image('Slow.exfat', 500), '/data');
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(queue.workCount(), 2, 'running + retry waiting');
  release();
  await settle(queue, slow);
  assert.equal(queue.workCount(), 1);
  // Tries used up: it waits on the player, which is not work coming by itself.
  queue.resume(id); await settle(queue, id);
  queue.resume(id); job = await settle(queue, id);
  assert.equal(job.retryAt, undefined);
  assert.equal(queue.workCount(), 0);
});

test('1.0.2 pre.4: a .ffpkg with small fragments is placed when the player set a sector override for it in ShadowMount', async () => {
  const superblockBytes = (fsize) => {
    const bytes = new Uint8Array(2048);
    const put = (at, value) => { for (let i = 0; i < 4; i++) bytes[at + i] = (value >>> (8 * i)) & 255; };
    put(48, 65536); put(52, fsize); put(1372, 0x19540119);
    return String.fromCharCode(...bytes);
  };
  for (const [profile, want] of [[null, 'failed'], ['[image:Game.ffpkg]\nsector_size = 512\n', 'downloaded'], ['[image:Other.ffpkg]\nsector_size = 512\n', 'failed']]) {
    const fs = memoryFs();
    fs.readBytes = (p, offset) => (offset === 65536 && p.endsWith('.ffpkg') ? superblockBytes(1024) : '');
    if (profile) fs.file('/data/shadowmount/profiles.ini', 0, profile);
    const before = profile && fs.readFile('/data/shadowmount/profiles.ini');
    const queue = queueWith({ fs, downloads: engine(fs) });
    const job = await settle(queue, queue.enqueue(game, image('Game.ffpkg'), '/data'));
    assert.equal(job.state, want, `${profile} ${job.error}`);
    if (want === 'failed') assert.equal(job.error, en['downloads.ufsSmallBlocks']);
    if (profile) assert.equal(fs.readFile('/data/shadowmount/profiles.ini'), before, 'profiles.ini is never written');
  }
});

test('12-30 QA: a download stopped without a reason reads in the player\'s words, with Retry', async () => {
  const { explainError } = await load('app/downloads/errors.js');
  const explained = explainError('The download stopped without saying why. Retry it.');
  assert.equal(explained.title, en['errors.stoppedNoReason']);
  assert.equal(explained.action, en['errors.action.retryOrOtherSource']);
});
