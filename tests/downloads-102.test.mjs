// 1.0.2 download work (overnight A1): connections and ranges per host, Retry-After, link expiry, the TorBox link kept for
// retries, AllDebrid's cap, host aliases, and the Rootz / MediaFire / Pixeldrain resolvers. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const policy = await load('app/state/link-policy.js');
const { createSourceResolver, sourceKind, fromBase64, HostRefused } = await load('app/state/download-sources.js');
const { createTorBox } = await load('app/services/torbox.js');
const { createAllDebrid } = await load('app/services/alldebrid.js');
const { hostKey } = await load('app/state/capture-hosts.js');

const MiB = 1024 ** 2;

test('connections: TorBox 8, AllDebrid 16 or its max_chunks, others 64, the player cap over all', () => {
  const { connectionsFor, rangeBytesFor } = policy;
  assert.equal(connectionsFor('https://nexus-1.neur.tb-cdn.st/dl/x'), 8);
  assert.equal(connectionsFor('https://a.debrid.it/dl/x', { debridService: 'alldebrid' }), 16);
  assert.equal(connectionsFor('https://a.debrid.it/dl/x', { debridService: 'alldebrid', maxConnections: 6 }), 6);
  assert.equal(connectionsFor('https://a.debrid.it/dl/x', { debridService: 'alldebrid', maxConnections: 40 }), 16, 'never above 16');
  assert.equal(connectionsFor('https://cdn.example.com/x.rar'), 64);
  assert.equal(connectionsFor('https://cdn.example.com/x.rar', {}, 8), 8, 'Settings: 8');
  assert.equal(connectionsFor('https://nexus-1.neur.tb-cdn.st/dl/x', {}, 32), 8, 'a cap above the host number changes nothing');
  assert.equal(rangeBytesFor('https://nexus-1.neur.tb-cdn.st/dl/x'), 128 * MiB);
  assert.equal(rangeBytesFor('https://cdn.example.com/x.rar'), 16 * MiB);
});

test('Retry-After: named waits are honoured (5 s to 5 min for debrid, 1 h for others), else 3 then 10 min', () => {
  const { retryAfterSeconds, retryWaitMs } = policy;
  assert.equal(retryAfterSeconds(new Error('Downloads.enqueue /x: server answered HTTP 429; retry after 120 s')), 120);
  assert.equal(retryAfterSeconds({ message: 'TorBox asked to slow down.', retryAfter: 45 }), 45);
  assert.equal(retryAfterSeconds('server answered HTTP 503'), null);
  assert.equal(retryWaitMs(0, null), 3 * 6e4);
  assert.equal(retryWaitMs(1, null), 10 * 6e4);
  assert.equal(retryWaitMs(2, null), null);
  assert.equal(retryWaitMs(0, 120, true), 120e3);
  assert.equal(retryWaitMs(0, 900, true), 300e3, 'debrid: at most five minutes');
  assert.equal(retryWaitMs(0, 900, false), 900e3);
  assert.equal(retryWaitMs(0, 9999, false), 3600e3);
  assert.equal(retryWaitMs(0, 1, false), 5e3, 'at least five seconds');
  assert.equal(retryWaitMs(3, 60), 60e3);
  assert.equal(retryWaitMs(4, 60), null, 'four tries when the server names a time');
});

test('link expiry from the address: X-Amz, X-Goog and Unix Expires', () => {
  const { linkExpiresAt, linkExpired } = policy;
  // 2026-12-29T01:02:03Z
  const signed = Date.UTC(2026, 11, 29, 1, 2, 3);
  assert.equal(linkExpiresAt('https://b.r2.cloudflarestorage.com/f?X-Amz-Algorithm=AWS4&X-Amz-Date=20261229T010203Z&X-Amz-Expires=3600&X-Amz-Signature=ab'), signed + 3600e3);
  assert.equal(linkExpiresAt('https://storage.googleapis.com/f?x-goog-date=20261229T010203Z&x-goog-expires=600'), signed + 600e3);
  assert.equal(linkExpiresAt('https://cdn.example.com/f.rar?Expires=1798500000&Signature=x'), 1798500000e3);
  assert.equal(linkExpiresAt('https://cdn.example.com/f.rar?e=12'), null, 'not a time');
  assert.equal(linkExpiresAt('https://cdn.example.com/f.rar'), null);
  assert.equal(linkExpired('https://cdn.example.com/f?Expires=1798500000', 1798500000e3 - 30e3), true, 'under a minute left counts as run out');
  assert.equal(linkExpired('https://cdn.example.com/f?Expires=1798500000', 1798500000e3 - 120e3), false);
  assert.equal(linkExpired('https://cdn.example.com/f.rar'), false, 'a link that says nothing never counts as run out');
  for (const [y, m, d] of [[2000, 2, 29], [1970, 1, 1], [2100, 3, 1], [2026, 12, 31]]) {
    const stamp = `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}T000000Z`;
    assert.equal(linkExpiresAt(`https://x.example/f?X-Amz-Date=${stamp}&X-Amz-Expires=1`), Date.UTC(y, m - 1, d) + 1e3, stamp);
  }
});

test('host aliases: VikingFile\'s vik1ngf1le.online and Buzzheavier\'s bzzhr.co / bzzhr.to', () => {
  assert.equal(sourceKind({ url: 'https://vik1ngf1le.online/f/Ab01234567' }), 'vikingfile');
  assert.equal(sourceKind({ url: 'https://bzzhr.co/abcdef' }), 'buzzheavier');
  assert.equal(sourceKind({ url: 'https://bzzhr.to/abcdef' }), 'buzzheavier');
  assert.equal(sourceKind({ url: 'https://pixeldrain.com/u/abcd1234' }), 'pixeldrain');
  assert.equal(hostKey({ url: 'https://vik1ngf1le.online/f/Ab01234567' }), 'vikingfile');
  assert.equal(hostKey({ url: 'https://bzzhr.to/abcdef' }), 'buzzheavier');
});

// A fake web: `routes` maps a URL (or its start) to { status, headers, body } or a function giving one.
function web(routes) {
  const calls = [];
  const http = {
    async request(url, options = {}) {
      calls.push({ url, ...options });
      const key = Object.keys(routes).find((route) => url === route || url.startsWith(route));
      const answer = key ? (typeof routes[key] === 'function' ? routes[key](url, options) : routes[key]) : { status: 404, body: '' };
      const status = answer.status ?? 200;
      const text = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? null);
      return { status, ok: status >= 200 && status < 300, url: answer.url || url, headers: answer.headers ?? {}, text: async () => text, json: async () => JSON.parse(text) };
    }
  };
  return { http, calls };
}

test('Rootz: one API request names the file and its size; the redirect stays as the fallback', async () => {
  const { http, calls } = web({
    'https://www.rootz.so/api/files/download-by-short/AbCd12': { body: { success: true, data: { fileName: 'Game.rar', url: 'https://cdn-files.alcyone.so/x/Game.rar?sig=1', size: 123456789 } } }
  });
  const resolved = await createSourceResolver({ http }).resolve({ url: 'https://rootz.so/d/AbCd12' });
  assert.deepEqual(resolved, { url: 'https://cdn-files.alcyone.so/x/Game.rar?sig=1', rejectHtml: true, expectedBytes: 123456789 });
  assert.equal(calls.length, 1);
  const fallback = web({
    'https://www.rootz.so/api/files/download-by-short/AbCd12': { status: 500, body: 'oops' },
    'https://www.rootz.so/api/files/proxy-download/AbCd12': { status: 302, headers: { location: 'https://cdn-files.alcyone.so/y/Game.rar' } },
    'https://cdn-files.alcyone.so/y/Game.rar': { status: 206, headers: { 'content-range': 'bytes 0-0/555' } }
  });
  const again = await createSourceResolver({ http: fallback.http }).resolve({ url: 'https://rootz.so/d/AbCd12' });
  assert.equal(again.url, 'https://cdn-files.alcyone.so/y/Game.rar');
  assert.equal(again.expectedBytes, 555);
  const gone = web({ 'https://www.rootz.so/api/files/download-by-short/AbCd12': { status: 404, body: '' } });
  await assert.rejects(createSourceResolver({ http: gone.http }).resolve({ url: 'https://rootz.so/d/AbCd12' }), /Source unavailable: HTTP 404/, 'the API and then the redirect both say gone');
});

test('MediaFire: a scrambled button is read, and get_info names the size', async () => {
  const file = 'https://download1234.mediafire.com/abc/q1w2e3r4t5y6u7i/Game.rar';
  const scrambled = Buffer.from(file).toString('base64');
  assert.equal(fromBase64(scrambled), file);
  assert.equal(fromBase64('not base64!'), null);
  const { http, calls } = web({
    'https://www.mediafire.com/file/q1w2e3r4t5y6u7i/Game.rar/file': { body: `<html><a class="input popsok" aria-label="Download file" href="javascript:void(0)" id="downloadButton" data-scrambled-url="${scrambled}">Download</a></html>`, headers: { 'content-type': 'text/html' } },
    [file]: { status: 200, headers: { 'content-type': 'application/x-rar' } },
    'https://www.mediafire.com/api/1.4/file/get_info.php?quick_key=q1w2e3r4t5y6u7i&response_format=json': { body: { response: { result: 'Success', file_info: { size: '987654321', hash: 'ab' } } } }
  });
  const resolved = await createSourceResolver({ http }).resolve({ url: 'https://www.mediafire.com/file/q1w2e3r4t5y6u7i/Game.rar/file' });
  assert.equal(resolved.url, file);
  assert.equal(resolved.expectedBytes, 987654321);
  assert.equal(calls[1].method, 'HEAD');
  const plain = web({
    'https://www.mediafire.com/file/q1w2e3r4t5y6u7i/Game.rar/file': { body: `<a id="downloadButton" href="${file}">Download</a>` },
    [file]: { status: 200 },
    'https://www.mediafire.com/api/1.4/': { status: 500, body: 'x' }
  });
  const second = await createSourceResolver({ http: plain.http }).resolve({ url: 'https://www.mediafire.com/file/q1w2e3r4t5y6u7i/Game.rar/file' });
  assert.equal(second.url, file);
  assert.equal(second.expectedBytes, undefined, 'no size when get_info does not answer');
});

test('Pixeldrain: info then the file; a captcha or used-up limit means another copy', async () => {
  const { http } = web({ 'https://pixeldrain.com/api/file/abcd1234/info': { body: { id: 'abcd1234', size: 4242, availability: '' } } });
  assert.deepEqual(await createSourceResolver({ http }).resolve({ url: 'https://pixeldrain.com/u/abcd1234' }), { url: 'https://pixeldrain.com/api/file/abcd1234?download', rejectHtml: true, expectedBytes: 4242 });
  for (const availability of ['file_rate_limited_captcha_required', 'ip_download_limited_limit_exceeded']) {
    const refused = web({ 'https://pixeldrain.com/api/file/abcd1234/info': { body: { size: 1, availability } } });
    await assert.rejects(createSourceResolver({ http: refused.http }).resolve({ url: 'https://pixeldrain.com/u/abcd1234' }), (error) => error instanceof HostRefused && /Choose another copy/.test(error.message));
  }
  const gone = web({ 'https://pixeldrain.com/api/file/abcd1234/info': { status: 404, body: { success: false } } });
  await assert.rejects(createSourceResolver({ http: gone.http }).resolve({ url: 'https://pixeldrain.com/u/abcd1234' }), /Source unavailable: HTTP 404/);
});

test('TorBox: a 429 with a short Retry-After is waited out once; a long one is handed on', async () => {
  const waits = [];
  let n = 0;
  const http = {
    async request() {
      n++;
      if (n === 1) return { status: 429, ok: false, headers: { 'retry-after': '20' }, json: async () => null };
      return { status: 200, ok: true, headers: {}, json: async () => ({ success: true, data: { plan: 2, premium_expires_at: null } }) };
    }
  };
  const api = createTorBox({ http, key: () => '0123abcd-4567-89ef-0123-456789abcdef', wait: async (ms) => { waits.push(ms); } });
  await api.me();
  assert.deepEqual(waits, [20e3]);
  const slow = { async request() { return { status: 429, ok: false, headers: { 'retry-after': '900' }, json: async () => null }; } };
  const second = createTorBox({ http: slow, key: () => '0123abcd-4567-89ef-0123-456789abcdef', wait: async () => assert.fail('no wait inside the call') });
  await assert.rejects(second.me(), (error) => error.code === 'RATE_LIMITED' && error.retryAfter === 300);
});

test('AllDebrid: the unlock answer\'s max_chunks comes back as maxChunks', async () => {
  const http = { async request() { return { status: 200, ok: true, json: async () => ({ status: 'success', data: { link: 'https://x.debrid.it/dl/abc/Game.rar', filename: 'Game.rar', filesize: 10, max_chunks: 6 } }) }; } };
  const api = createAllDebrid({ http, key: () => 'abc123' });
  const unlocked = await api.resolve('https://1fichier.com/?x');
  assert.equal(unlocked.maxChunks, 6);
});

test('the resolver hands a debrid answer\'s service and cap to the queue, and forgets a refused link', async () => {
  const forgotten = [];
  const debrid = { resolve: async () => ({ url: 'https://x.debrid.it/dl/abc/Game.rar', maxConnections: 6 }), forget: (source) => forgotten.push(source) };
  const resolver = createSourceResolver({ http: {}, debrid });
  const source = { url: 'https://1fichier.com/?x', debrid: { service: 'alldebrid' } };
  assert.deepEqual(await resolver.resolve(source), { url: 'https://x.debrid.it/dl/abc/Game.rar', rejectHtml: true, debridService: 'alldebrid', maxConnections: 6 });
  resolver.forget(source);
  resolver.forget({ url: 'https://cdn.example.com/x.rar' });
  assert.deepEqual(forgotten, [source], 'only a debrid source');
});

// ---- the rest of the overnight 1.0.2 work: UFS check, passwords, link content, update guard, installed games, Get everything, best copy ----
import { readFileSync } from 'node:fs';
const en = JSON.parse(readFileSync(path.join(repo, 'app/i18n/locales/en.json'), 'utf8'));
(await load('app/i18n/core.js')).configure(() => en, en);
const ufs = await load('app/state/ufs-check.js');
const { passwordCandidates } = await load('app/state/archive-password.js');
const { contentVerdict } = await load('app/state/link-health.js');
const guard = await load('app/state/update-guard.js');
const installed = await load('app/state/installed-titles.js');
const { everythingPlan, skippedLine } = await load('app/game/everything.js');
const { bestReasons } = await load('app/game/best-copy.js');
const { explainError } = await load('app/downloads/errors.js');

// A UFS2 superblock's bytes (from 64 KiB on), one character per byte.
function superblock({ bsize = 65536, fsize = 65536, magic = 0x19540119 } = {}) {
  const bytes = new Uint8Array(2048);
  const put = (at, value) => { for (let i = 0; i < 4; i++) bytes[at + i] = (value >>> (8 * i)) & 255; };
  put(48, bsize); put(52, fsize); put(1372, magic);
  return String.fromCharCode(...bytes);
}

test('UFS: a .ffpkg with fragments under 4096 bytes is one ShadowMount cannot mount', async () => {
  assert.deepEqual(ufs.readSuperblock(superblock({ bsize: 32768, fsize: 4096 })), { bsize: 32768, fsize: 4096 });
  assert.equal(ufs.mountable(ufs.readSuperblock(superblock({ fsize: 512 }))), false);
  assert.equal(ufs.mountable(ufs.readSuperblock(superblock({ fsize: 4096 }))), true);
  assert.equal(ufs.readSuperblock(superblock({ magic: 0x011954 })), null, 'not UFS2');
  assert.equal(ufs.mountable(null), null, 'unknown says nothing');
  const fs = { readBytes: (p, offset, length) => (assert.equal(offset, 65536), assert.equal(length, 2048), superblock({ fsize: 1024 })) };
  assert.deepEqual(ufs.superblockOf(fs, '/data/homebrew/Game.ffpkg'), { bsize: 65536, fsize: 1024 });
  assert.equal(ufs.superblockOf(fs, '/data/homebrew/Game.exfat'), null, 'only .ffpkg');
  assert.equal(ufs.superblockOf({}, '/data/homebrew/Game.ffpkg'), null, 'an engine without readBytes');
  const http = { async request(url, options) { assert.equal(options.headers.Range, 'bytes=65536-67583'); return { status: 206, bytes: async () => superblock({ fsize: 512 }) }; } };
  assert.equal((await ufs.remoteSuperblock(http, 'https://cdn.example.com/Game.ffpkg')).fsize, 512);
  const whole = { async request() { return { status: 200, bytes: async () => '' }; } };
  assert.equal(await ufs.remoteSuperblock(whole, 'https://cdn.example.com/Game.ffpkg'), null, 'a server ignoring the range');
  const log = '[12:00] [IMG] retry limit reached (3/3), skipping image: /data/homebrew/PPSA01234.ffpkg\n[12:01] other line';
  assert.deepEqual(ufs.skippedImages(log, ['/data/homebrew/PPSA01234.ffpkg', '/data/homebrew/PPSA09999.ffpkg']), ['/data/homebrew/PPSA01234.ffpkg']);
  assert.deepEqual(ufs.skippedImages('', ['/x.ffpkg']), []);
  assert.match(en['downloads.ufsSmallBlocks'], /ShadowMount/, 'shown as it is (errors.js PLAIN)');
  assert.equal(explainError(en['downloads.ufsSmallBlocks']).title, en['downloads.ufsSmallBlocks']);
});

test('UFS (pre.4): the player\'s sector override in ShadowMount\'s profiles.ini is honoured; the [SKIP] give-up line is read', () => {
  const profiles = [
    '[config]', 'version = 2', '',
    '[game:PPSA13197]', 'fakelib = emulators', 'sector_size = 512',
    '[image:Small Game.ffpkg]', 'mount_mode = ro', 'sector_size = 512 # set by the player',
    '[image:Odd.ffpkg]', 'sector_size = 3000',
    '[image:Big.ffpkg]', 'sector_size = "65536"',
  ].join('\n');
  const overrides = ufs.sectorOverrides(profiles);
  assert.deepEqual([...overrides], [['Small Game.ffpkg', 512], ['Big.ffpkg', 65536]], 'image sections only, powers of two only');
  const writes = [];
  const fs = { exists: (p) => p === ufs.PROFILES, readFile: (p) => (assert.equal(p, '/data/shadowmount/profiles.ini'), profiles), writeFile: (p) => writes.push(p) };
  assert.equal(ufs.sectorFor(fs, ['/data/downloads/images/Small Game.ffpkg']), 512, 'by file name, not path');
  assert.equal(ufs.sectorFor(fs, ['/data/downloads/sets/x/part-1.bin', '/data/homebrew/Big.ffpkg']), 65536, 'the name it is placed under');
  assert.equal(ufs.sectorFor(fs, ['/data/homebrew/Other.ffpkg']), 4096, 'none set: 4096');
  assert.equal(ufs.sectorFor({ exists: () => false, readFile: () => { throw new Error('ENOENT'); } }, ['/x/Small Game.ffpkg']), 4096, 'no profiles.ini');
  assert.deepEqual(writes, [], 'never written');
  const block = ufs.readSuperblock(superblock({ fsize: 1024 }));
  assert.equal(ufs.mountable(block, 512), true);
  assert.equal(ufs.mountable(ufs.readSuperblock(superblock({ fsize: 4096 })), 65536), false);
  const log = [
    '[12:00] [SKIP] mount/register retry limit reached (3/3): /data/homebrew/Game (USA).ffpkg (nmount failed)',
    '[12:01] [SKIP] mount/register retry limit reached (5/5): /mnt/usb0/homebrew/PPSA05678.ffpkg',
  ].join('\n');
  assert.deepEqual(ufs.skippedImages(log, ['/data/homebrew/Game (USA).ffpkg', '/mnt/usb0/homebrew/PPSA05678.ffpkg', '/data/homebrew/PPSA09999.ffpkg']),
    ['/data/homebrew/Game (USA).ffpkg', '/mnt/usb0/homebrew/PPSA05678.ffpkg']);
});

test('archive passwords: the catalog\'s first, then the title\'s number and ID, then the published list, none twice', () => {
  const list = passwordCandidates('hako', 'PPSA21218');
  assert.deepEqual(list.slice(0, 3), ['hako', '21218', 'PPSA21218']);
  assert.equal(list.filter((p) => p === 'hako').length, 1);
  assert.ok(list.includes('DLPSGAME.COM') && list.includes('pspkg.com') && list.includes('1f-alvro'));
  assert.ok(list.length > 60);
  const none = passwordCandidates(undefined, 'CUSA00001');
  assert.equal(none[0], undefined, 'no password first, when the catalog names none');
  assert.deepEqual(none.slice(1, 3), ['00001', 'CUSA00001']);
  assert.equal(passwordCandidates(undefined, null)[1], 'DLPSGAME.COM');
});

test('link content: a page or another file where the name says a game file is flagged', () => {
  const link = (url) => ({ kind: 'direct', url, host: new URL(url).hostname });
  const ok = { status: 206, headers: { 'content-range': 'bytes 0-1023/40000000000' } };
  const pad = (head) => head + '\0'.repeat(1024 - head.length);
  assert.equal(contentVerdict(link('https://c.example/Game.pkg'), ok, pad('\x7fFIH')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.pkg'), ok, pad('\x7fCNT')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.pkg'), ok, pad('Rar!\x1a\x07\x01\x00')), 'fake');
  assert.equal(contentVerdict(link('https://c.example/Game.exfat'), ok, pad('\xeb\x76\x90EXFAT   ')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.part1.rar'), ok, pad('Rar!\x1a\x07\x00')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.7z'), ok, pad('7z\xbc\xaf\x27\x1c')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.7z.002'), ok, pad('xx')), null, 'a later 7z volume has no header');
  assert.equal(contentVerdict(link('https://c.example/Game.zip'), ok, pad('PK\x03\x04')), null);
  assert.equal(contentVerdict(link('https://c.example/Game.rar'), ok, '<!DOCTYPE html><html>'), 'page');
  assert.equal(contentVerdict(link('https://c.example/Game.ffpkg'), ok, pad('anything')), null, '.ffpkg: its size only');
  assert.equal(contentVerdict(link('https://c.example/Game.ffpkg'), { status: 206, headers: { 'content-range': 'bytes 0-988/989' } }, pad('x')), 'fake', 'a 989-byte game file');
  assert.equal(contentVerdict(link('https://c.example/Game.pkg'), { status: 404 }, '<html>'), null, 'only a file answer is read');
  assert.equal(contentVerdict(link('https://c.example/Game.pkg'), ok, null), null, 'no bytes (HEAD): nothing said');
  // Pre Release 4: the later volumes of a set are not held to a first volume's header or size.
  const small = { status: 206, headers: { 'content-range': 'bytes 0-1023/30000' } };
  const part = (url, number) => ({ ...link(url), part: number });
  assert.equal(contentVerdict(part('https://c.example/Game.zip', 3), ok, pad('\x12\x34')), null, 'a spanned zip\'s last segment');
  assert.equal(contentVerdict(link('https://c.example/Game.z01'), ok, pad('PK\x07\x08')), null);
  assert.equal(contentVerdict(part('https://c.example/Game.r04', 6), small, pad('Rar!\x1a\x07\x00')), null, 'a small last .rNN volume');
  assert.equal(contentVerdict(link('https://c.example/Game.part7.rar'), small, pad('Rar!\x1a\x07\x00')), null, 'a small last .partN.rar volume');
  assert.equal(contentVerdict(link('https://c.example/Game.part01.rar'), small, pad('Rar!\x1a\x07\x00')), 'fake', 'the first volume still is');
  assert.equal(contentVerdict(part('https://c.example/Game.zip', 1), ok, pad('\x12\x34')), 'fake', 'part 1 still is');
  assert.equal(contentVerdict(part('https://c.example/Game.part2.rar', 2), ok, '<!DOCTYPE html><html>'), 'page', 'a page is a page');
});

test('update guard: found, asked once per file, deleted only when the player says so', () => {
  globalThis.__stubFiles = new Map();
  const removed = [];
  let entries = [{ name: 'PS5UPDATE.PUP', isDirectory: false, size: 1.2e9, modified: 1000 }, { name: 'other.txt', isDirectory: false, size: 1, modified: 1 }];
  const fs = { exists: (p) => p === '/update', readDir: () => entries, remove: (p) => removed.push(p) };
  assert.deepEqual(guard.findSystemUpdate(fs), [{ path: '/update/PS5UPDATE.PUP', size: 1.2e9, modified: 1000 }]);
  const asked = guard.updateToAsk(fs, {});
  assert.equal(asked.size, 1.2e9);
  assert.equal(removed.length, 0, 'finding it deletes nothing');
  assert.equal(guard.updateToAsk(fs, { updateGuard: { answered: '/update/PS5UPDATE.PUP|1200000000|1000' } }), null, 'answered for this file: not asked again');
  entries = [{ name: 'PS5UPDATE.PUP', isDirectory: false, size: 1.3e9, modified: 2000 }];
  assert.ok(guard.updateToAsk(fs, { updateGuard: { answered: '/update/PS5UPDATE.PUP|1200000000|1000' } }), 'a new download is asked about');
  assert.deepEqual(guard.deleteSystemUpdate(fs, guard.findSystemUpdate(fs)), []);
  assert.deepEqual(removed, ['/update/PS5UPDATE.PUP']);
  assert.equal(guard.findSystemUpdate({ exists: () => false, readDir: () => [] }).length, 0);
  assert.equal(guard.findSystemUpdate({ exists: () => true, readDir: () => { throw new Error('denied'); } }).length, 0, 'unreadable: none');
});

test('installed games: read from the console\'s appmeta, versions compared, same or older not downloaded again', () => {
  const files = { '/user/appmeta/PPSA01234/param.json': JSON.stringify({ contentVersion: '01.002.000', titleId: 'PPSA01234' }), '/user/appmeta/PPSA05555/param.json': '\uFEFF{"masterVersion":"01.00"}' };
  const fs = { exists: (p) => p === '/user/appmeta', readDir: () => [{ name: 'PPSA01234', isDirectory: true }, { name: 'PPSA05555', isDirectory: true }, { name: 'CUSA00001', isDirectory: true }, { name: 'PPSA07777', isDirectory: true }], readFile: (p) => { if (!(p in files)) throw new Error('none'); return files[p]; } };
  const map = installed.readInstalled(fs);
  assert.deepEqual([...map.keys()].sort(), ['PPSA01234', 'PPSA05555', 'PPSA07777']);
  assert.equal(map.get('PPSA01234').version, '01.002.000');
  assert.equal(map.get('PPSA05555').version, '01.00');
  assert.equal(map.get('PPSA07777').version, null, 'installed, version unknown');
  assert.equal(installed.readInstalled({ exists: () => false }), null);
  assert.equal(installed.compareVersions('v1.02', '01.002.000'), 0);
  assert.equal(installed.compareVersions('01.003', '01.002.000'), 1);
  assert.equal(installed.compareVersions('1.0', '01.002'), -1);
  assert.equal(installed.compareVersions(null, '1.0'), null);
  assert.equal(installed.shownVersion('01.002.000'), 'v1.2');
  assert.equal(installed.installVerdict({ version: '01.002.000' }, 'v1.02'), 'same');
  assert.equal(installed.installVerdict({ version: '01.002.000' }, 'v1.01'), 'same');
  assert.equal(installed.installVerdict({ version: '01.002.000' }, 'v1.10'), 'newer');
  assert.equal(installed.installVerdict({ version: null }, 'v1.10'), 'unknown');
  assert.equal(installed.installVerdict({ version: '01.000' }, null), 'unknown');
  assert.equal(installed.installVerdict(false, 'v1'), null, 'not installed');
  assert.equal(installed.installVerdict(null, 'v1'), null, 'not known');
  installed.setInstalledForTests(map);
  assert.equal(installed.installedTitle('ppsa01234').version, '01.002.000');
  assert.equal(installed.installedTitle('PPSA00000'), false);
});

test('Get everything: the newest update and one copy of each add-on, in that order', () => {
  const file = (id, label, extra = {}) => ({ id, provider: 'cdn.example.com', url: `https://cdn.example.com/${id}.pkg`, format: 'pkg', label, sizeBytes: 1e9, ...extra });
  const game = file('game', 'USA Base (v01.000)');
  const releases = [
    game,
    file('u1', 'USA Update (v01.002)', { category: 'update' }),
    file('u2', 'USA Update (v01.005)', { category: 'update' }),
    file('d1', 'USA DLC Season Pass', { category: 'dlc' }),
    file('d1b', 'USA DLC Season Pass', { category: 'dlc', provider: 'other.example.com', url: 'https://other.example.com/d1b.pkg' }),
    file('d2', 'USA DLC Costume Pack', { category: 'dlc' }),
    file('gone', 'USA DLC Old Pack', { category: 'dlc', unavailableReason: 'gone' })
  ];
  const plan = everythingPlan(releases, game).items.map(({ release }) => release.id);
  assert.equal(plan[0], 'u2', 'the newest update first');
  assert.equal(plan.length, 3, 'one update, one copy of each add-on that can be had');
  assert.ok(plan.includes('d2') && (plan.includes('d1') !== plan.includes('d1b')));
  assert.deepEqual(everythingPlan([game], game), { items: [], skipped: [] }, 'nothing more listed');
});

test('Get everything (pre.4): another region, another title ID or newer system software is left out, and said', () => {
  const file = (id, label, extra = {}) => ({ id, provider: 'cdn.example.com', url: `https://cdn.example.com/${id}.pkg`, format: 'pkg', label, sizeBytes: 1e9, ...extra });
  const game = file('game', 'USA 9.xx Base (v01.000)', { url: 'https://cdn.example.com/PPSA01234-game.pkg' });
  const releases = [
    game,
    file('u-new', 'USA 13.xx Update (v01.010)', { category: 'update' }),
    file('u-ok', 'USA 9.xx Update (v01.005)', { category: 'update' }),
    file('u-eu', 'EUR Update (v01.020)', { category: 'update' }),
    file('d-us', 'USA DLC Season Pass', { category: 'dlc' }),
    file('d-eu', 'EUR DLC Costume Pack', { category: 'dlc' }),
    file('d-other', 'USA DLC Map Pack', { category: 'dlc', url: 'https://cdn.example.com/PPSA09999-map.pkg' }),
  ];
  const { items, skipped } = everythingPlan(releases, game, { titleId: 'PPSA01234', firmware: '11.00' });
  assert.deepEqual(items.map(({ release }) => release.id), ['u-ok', 'd-us'], 'the newest update that fits, the add-on that fits');
  const why = Object.fromEntries(skipped.map(({ release, reason }) => [release.id, reason]));
  assert.deepEqual(why['u-eu'], ['region', { region: 'eu' }], 'the newest update is another region\'s');
  assert.deepEqual(why['d-eu'], ['region', { region: 'eu' }]);
  assert.deepEqual(why['d-other'], ['title', { title: 'PPSA09999' }]);
  // On a console new enough, with the region's update gone, the 13.xx one is taken.
  const newer = everythingPlan(releases.filter(({ id }) => id !== 'u-eu'), game, { firmware: '13.04' });
  assert.equal(newer.items[0].release.id, 'u-new');
  const older = everythingPlan(releases.filter(({ id }) => id !== 'u-eu'), game, { firmware: '11.00' });
  assert.deepEqual(older.skipped.find(({ release }) => release.id === 'u-new').reason, ['firmware', { firmware: '13.xx' }]);
  // Unknown firmware or region: nothing is left out for it.
  assert.equal(everythingPlan(releases.filter(({ id }) => id !== 'u-eu'), game).items[0].release.id, 'u-new');
  // The one line.
  const t2 = (key, values = {}) => en[key].replace(/\{count, plural, one \{# ([^}]*)\} other \{# ([^}]*)\}\}/, (_, one, other) => `${values.count} ${values.count === 1 ? one : other}`).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  assert.equal(skippedLine(t2, older.skipped), `${older.skipped.length} ${older.skipped.length === 1 ? 'file' : 'files'} left out: needs system software 13.xx or newer.`);
  assert.equal(skippedLine(t2, []), '');
});

test('best copy: only what is true of it, in one line', () => {
  const t2 = (key, values = {}) => en[key].replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  const copy = { id: 'a', provider: 'cdn.example.com', url: 'https://cdn.example.com/a.pkg', format: 'pkg', label: 'USA 9.xx Base', linkHealth: { status: 'active' } };
  const keys = (release, options) => bestReasons(release, options).map(([key]) => key);
  assert.deepEqual(keys(copy, { firmware: '13.04' }), ['best.firmware', 'best.linkWorks', 'best.oneFile']);
  assert.deepEqual(keys(copy, { firmware: '7.61' }), ['best.linkWorks', 'best.oneFile', 'best.direct'], 'a label asking for newer firmware is not praised');
  assert.deepEqual(keys({ ...copy, linkHealth: null, parts: [{ sources: [{ url: copy.url }] }, { sources: [{ url: copy.url }] }] }, { firmware: null, region: 'USA', most: 5 }), ['best.parts', 'best.direct', 'best.region']);
  assert.equal(bestReasons(null).length, 0);
  assert.equal(t2('best.firmware', { firmware: '13.04' }), 'Runs on 13.04');
});

test('install refusals the payload names are explained by their code', () => {
  for (const [code, key] of [['80b2116f', 'installBusy'], ['80b2100d', 'installBusy'], ['80b21121', 'installOnline'], ['80b21167', 'installContentId'], ['80b2116a', 'installNeedsBase'], ['80b21170', 'installVersion'], ['80a30003', 'installRefused']]) {
    assert.equal(explainError(`Packages.install /data/x.pkg: The console refused the package. (0x${code})`).title, en[`errors.${key}`], code);
  }
  assert.equal(explainError('Packages.install /data/x.pkg: The console has too little free space to install it. (0x80b21104)').title, en['errors.installNoRoom']);
  assert.equal(explainError("Pixeldrain won't hand this file to the app right now (it asks for a captcha or its free limit is used up). Choose another copy.").title, en['errors.hostRefused']);
});
