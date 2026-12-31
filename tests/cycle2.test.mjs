// 1.0.2 cycle 2 (PS5): room before a package downloads, network drops retried, real firmware, stand-ins, queue save
// safety, Sony pictures once blocked, title ID search. Queue-level tests are in app.test.mjs ("1.0.2 cycle 2"). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const GB = 1e9;

test('room for a package: the download and the console install copy at once, and the ways that fit', async () => {
  const { pkgRoom, INSTALL_MARGIN } = await load('app/state/pkg-room.js');
  const { MARGIN2 } = await load('app/state/space.js');
  const roots = ['/data', '/mnt/usb0', '/mnt/ext0'];
  const drives = (data, usb = null, ext = null) => (root) => ({ '/data': data, '/mnt/usb0': usb, '/mnt/ext0': ext })[root] ?? null;
  // Fits on the console: download + copy.
  assert.equal(pkgRoom({ size: 100 * GB, target: '/data', roots, freeOf: drives(300 * GB), canStream: true }), null);
  // GTA VI on 1.0.1: 214.3 GB wanted, ~88 GB free... here 107 GB package, 150 GB free on the console, a USB with room.
  const plan = pkgRoom({ size: 107 * GB, target: '/data', roots, freeOf: drives(150 * GB, 500 * GB, 10 * GB), canStream: true });
  assert.deepEqual(plan.short, { root: '/data', need: 107 * GB + MARGIN2 + 107 * GB + INSTALL_MARGIN, free: 150 * GB });
  assert.deepEqual(plan.drives, [{ root: '/mnt/usb0', need: 107 * GB + INSTALL_MARGIN }], 'the USB holds it; the M.2 has no room');
  assert.deepEqual(plan.stream, { need: 107 * GB + INSTALL_MARGIN });
  assert.deepEqual(plan.room, { root: '/data', need: plan.short.need });
  // No stream in the engine: not offered.
  assert.equal(pkgRoom({ size: 107 * GB, target: '/data', roots, freeOf: drives(150 * GB, 500 * GB), canStream: false }).stream, null);
  // Not even the copy fits on the console: no drive or stream helps, only Make Room (the exact numbers on the sheet).
  const none = pkgRoom({ size: 107 * GB, target: '/data', roots, freeOf: drives(50 * GB, 500 * GB), canStream: true });
  assert.deepEqual([none.drives, none.stream], [[], null]);
  // Picked the USB: it has room, the console is short of the copy.
  const usb = pkgRoom({ size: 107 * GB, target: '/mnt/usb0', roots, freeOf: drives(60 * GB, 500 * GB), canStream: true });
  assert.deepEqual(usb.short, { root: '/data', need: 107 * GB + INSTALL_MARGIN, free: 60 * GB });
  // Picked the USB, which is short; the console has the copy's room: the M.2 or the stream.
  const usbShort = pkgRoom({ size: 107 * GB, target: '/mnt/usb0', roots, freeOf: drives(120 * GB, 50 * GB, 200 * GB), canStream: true });
  assert.deepEqual(usbShort.short, { root: '/mnt/usb0', need: 107 * GB + MARGIN2, free: 50 * GB });
  assert.deepEqual(usbShort.drives.map((drive) => drive.root), ['/mnt/ext0']);
  assert.ok(usbShort.stream);
  // Nothing known: no ask.
  assert.equal(pkgRoom({ size: 0, target: '/data', roots, freeOf: drives(1) }), null);
  assert.equal(pkgRoom({ size: GB, target: '/data', roots, freeOf: drives(null) }), null);
});

test('the true firmware: the sweeper\'s number once its file is there, the engine\'s SDK reading until then and beside it', async () => {
  const { Platform, DeviceInfo } = await import('@ps5-react/core');
  const { deviceFacts, resetDeviceFacts, FIRMWARE_FILE } = await load('app/state/device.js');
  const { consoleFirmware } = await load('app/state/firmware.js');
  const was = [Platform.OS, DeviceInfo.get, globalThis.__stubFiles];
  try {
    Platform.OS = 'ps5';
    DeviceInfo.get = () => ({ language: 'en', firmware: '14.090.001', model: 'CFI-2016' });
    globalThis.__stubFiles = new Map();
    resetDeviceFacts();
    assert.match(FIRMWARE_FILE, /^\/data\/ps5-react\/PPSA\d{5}\/firmware\.txt$/);
    let facts = deviceFacts(1e6);
    assert.deepEqual([facts.firmware, facts.sdkFirmware], ['14.090.001', '14.090.001'], 'no file yet: the old reading');
    globalThis.__stubFiles.set(FIRMWARE_FILE, 'fw 0x1442\n');
    assert.equal(deviceFacts(1e6 + 500).firmware, '14.090.001', 'looked for again only every 2 s');
    facts = deviceFacts(1e6 + 2500);
    assert.deepEqual([facts.firmware, facts.sdkFirmware], ['14.42', '14.090.001']);
    assert.deepEqual(consoleFirmware(facts.firmware), [14, 42], 'what backport advice and the tips compare');
    // Not the desktop preview.
    Platform.OS = 'desktop';
    resetDeviceFacts();
    assert.equal(deviceFacts(1e7).firmware, '14.090.001');
  } finally {
    [Platform.OS, DeviceInfo.get, globalThis.__stubFiles] = was;
    resetDeviceFacts();
  }
});

test('players\' numbers on this firmware: by the true one, by the SDK family until players on it have said anything', async () => {
  const { compatOf } = await load('app/state/compat.js');
  const data = { titles: { PPSA01234: { s: 10, f: 2, fw: { '14.09': [8, 1], '14.42': [1, 1] } } } };
  assert.deepEqual(compatOf(data, 'PPSA01234', '14.42').here, { firmware: '14.42', started: 1, failed: 1 });
  assert.equal(compatOf(data, 'PPSA01234', '14.40').here, null);
  assert.deepEqual(compatOf(data, 'PPSA01234', '14.090.001').here, { firmware: '14.09', started: 8, failed: 1 });
});

test('Sony\'s pictures: after the first refusal from one of its hosts, none of its pictures is asked for this session', async () => {
  const { noteImageError, usablePicture, sonyRefused, isSony, resetPictures } = await load('app/state/picture-route.js');
  resetPictures();
  const shot = 'https://image.api.playstation.com/vulcan/ap/rnd/202605/0508/shot.jpg';
  const ours = 'https://art.jobees.org/ps5/PPSA34056/shot0';
  assert.ok(isSony(shot) && isSony('https://poseidon.dl.playstation.net/x.png') && isSony('https://gs2.ww.prod.dl.playstation.net/a') && !isSony(ours));
  assert.ok(!isSony('https://notplaystation.com/x.png') && !isSony('https://example.com/?u=https://image.api.playstation.com/x'));
  // Another host's failure, or Sony's 404, says nothing about a block.
  noteImageError(ours, 'Image.load x: Couldn\'t resolve host name');
  noteImageError(shot, 'Image.load x: HTTP 404');
  assert.equal(sonyRefused(), false);
  assert.ok(usablePicture(shot));
  noteImageError(shot, `Image.load ${shot}: Couldn't resolve host name (Could not resolve host: image.api.playstation.com)`);
  assert.equal(sonyRefused(), true);
  assert.equal(usablePicture(shot), false);
  assert.equal(usablePicture('https://store.playstation.com/x.png'), false, 'every Sony host');
  assert.equal(usablePicture(ours), true, 'our own copies still load');
  resetPictures();
});

test('search by title ID: a game is found by its own ID and its other editions\', and an exact one puts it first', async () => {
  const { createCatalogIndex, idFirst, idMatch, idQuery } = await load('app/state/catalog-index.js');
  const party = { id: 'PPSA20635', titleId: 'PPSA20635', title: 'Party Animals', developer: 'Recreate', publisher: 'Source', searchIds: ['PPSA20635', 'CUSA41234'] };
  const gta = { id: 'PPSA01234', titleId: 'PPSA01234', title: 'Grand Theft Auto V', developer: 'Rockstar', publisher: 'Rockstar' };
  const other = { id: 'PPSA20636', titleId: 'PPSA20636', title: 'Animal Party Deluxe', developer: 'x', publisher: 'y' };
  const games = [gta, other, party];
  const index = createCatalogIndex(games);
  const found = (query) => games.filter((_, i) => index.folded[i].includes(query.toLowerCase()) || idQuery(query) && idMatch(index.ids[i], idQuery(query)));
  assert.deepEqual([idQuery('s'), idQuery('2'), idQuery('206'), idQuery('2063'), idQuery('2077'), idQuery(' PPSA2 ')], [null, null, null, null, null, 'ppsa2'], 'names stay names');
  assert.deepEqual(found('PPSA20635'), [party]);
  assert.deepEqual(found('cusa41234'), [party], 'by its PS4 edition\'s ID');
  assert.deepEqual(found('ppsa01234'), [gta], 'a game without searchIds: its own');
  assert.deepEqual(found('ppsa2063'), [other, party], 'the start of an ID');
  assert.deepEqual(found('cusa4'), [party], 'the start of its PS4 edition\'s ID');
  assert.deepEqual(found('ppsa0635'), [], 'never the middle of one');
  assert.deepEqual(found('2063'), [], 'digits alone are a name');
  assert.deepEqual(idFirst([other, gta, party], 'ppsa20635 '), [party, other, gta]);
  assert.deepEqual(idFirst([other, party], 'CUSA41234'), [party, other]);
  assert.deepEqual(idFirst([other, party], 'party'), [other, party], 'not an ID: as sorted');
  // The real catalog: every game carries its IDs.
  const { getGame } = await load('app/state/catalog.js');
  const { games: catalog } = await load('app/data/catalog.js');
  const some = catalog.find((game) => game.titleId);
  assert.ok(some.searchIds.includes(some.titleId));
  assert.equal(getGame(some.id), some);
  const { filterGames, NO_FILTERS } = await load('app/state/catalog.js');
  assert.ok(filterGames({ filters: NO_FILTERS, query: some.titleId.toLowerCase(), wishlist: [] }).includes(some), 'the store search');
  const { searchGames } = await load('app/search/match.js');
  assert.equal(idFirst(searchGames(some.titleId), some.titleId)[0].searchIds.includes(some.titleId), true, 'the search page, first');
});

test('TorBox "My files": the account\'s finished files, newest first, and one downloaded as the player\'s own copy', async () => {
  const { createTorBox } = await load('app/services/torbox.js');
  const KEY = '0123abcd-4567-89ef-0123-456789abcdef';
  const ok = (data) => ({ status: 200, ok: true, json: async () => ({ success: true, error: null, detail: 'ok', data }) });
  const asked = [];
  const http = { async request(url) {
    asked.push(url);
    const { pathname } = new URL(url);
    if (pathname.endsWith('/torrents/mylist')) return ok([
      { id: 11, name: 'Old Game', created_at: '2026-12-01T00:00:00Z', download_finished: true, download_present: true, files: [{ id: 0, short_name: 'PPSA20635-Party.pkg', size: 5e9 }, { id: 1, short_name: 'readme.txt', size: 0 }] },
      { id: 12, name: 'Still going', created_at: '2026-12-28T00:00:00Z', download_finished: false, files: [{ id: 0, short_name: 'x.rar', size: 1e9 }] },
    ]);
    if (pathname.endsWith('/webdl/mylist')) return ok([{ id: 21, name: 'Big.7z', created_at: '2026-12-20T00:00:00Z', download_finished: true, download_present: true, files: [{ id: 5, name: 'dir/Big.7z', size: 9e9 }] }]);
    if (pathname.endsWith('/webdl/requestdl')) return ok('https://store-1.weur.tb-cdn.st/dl/abc');
    return { status: 404, ok: false, json: async () => ({ success: false, error: 'HTTP_404' }) };
  } };
  const client = createTorBox({ http, key: () => KEY });
  const files = await client.myFiles();
  assert.deepEqual(files, [
    { kind: 'webdl', id: 21, fileId: 5, name: 'Big.7z', size: 9e9, item: 'Big.7z' },
    { kind: 'torrent', id: 11, fileId: 0, name: 'PPSA20635-Party.pkg', size: 5e9, item: 'Old Game' },
  ]);
  assert.ok(asked.every((url) => !url.includes(KEY)), 'the key never in a URL');
  const { releaseOf, gameOf, startTorBoxFile } = await load('app/state/torbox-files.js');
  assert.equal(releaseOf(files[1], 'https://x/y').format, 'pkg');
  assert.equal(releaseOf(files[0], 'https://x/y').format, '7z');
  assert.equal(releaseOf({ ...files[0], name: 'share-code' }, 'https://x/y').format, 'binary', 'anything else is sniffed');
  const party = { id: 'PPSA20635', titleId: 'PPSA20635', title: 'Party Animals' };
  assert.equal(gameOf(files[1], (id) => (id === 'PPSA20635' ? party : null)), party, 'the catalog\'s game by the ID in its name');
  assert.deepEqual(gameOf(files[0], () => null), { id: 'TORBOX', titleId: 'TORBOX', title: 'Big.7z' });
  const queued = [];
  const queue = { enqueue: (game, release, root) => { queued.push({ game, release, root }); return `${game.id}/${release.id}`; } };
  const id = await startTorBoxFile(files[0], { client, queue, roots: ['/data', '/mnt/usb0'], free: (root) => (root === '/data' ? 1e9 : 1e12), find: () => null });
  assert.equal(id, 'TORBOX/torbox-webdl-21-5');
  assert.equal(queued[0].root, '/mnt/usb0', 'the first drive with room');
  assert.equal(queued[0].release.url, 'https://store-1.weur.tb-cdn.st/dl/abc');
  assert.equal(queued[0].release.personal, true, 'never reported for a catalog link');
});

test('TorBox "My files" asks in pages: a big account comes whole, and a TorBox that ignores the offset still ends', async () => {
  const { createTorBox } = await load('app/services/torbox.js');
  const KEY = '0123abcd-4567-89ef-0123-456789abcdef';
  const ok = (data) => ({ status: 200, ok: true, json: async () => ({ success: true, error: null, detail: 'ok', data }) });
  const item = (id) => ({ id, name: `Game ${id}`, created_at: new Date(Date.UTC(2026, 0, 1) + id * 1000).toISOString(), download_finished: true, download_present: true, files: [{ id: 0, short_name: `g${id}.rar`, size: 1e9 }] });
  const account = Array.from({ length: 250 }, (_, i) => item(i + 1));
  const run = async (ignoreOffset) => {
    const asked = [];
    const http = { async request(url, options) {
      const u = new URL(url);
      asked.push({ path: u.pathname, offset: Number(u.searchParams.get('offset')), limit: Number(u.searchParams.get('limit')), maxBytes: options.maxBytes });
      if (u.pathname.endsWith('/torrents/mylist')) {
        const offset = ignoreOffset ? 0 : Number(u.searchParams.get('offset'));
        return ok(account.slice(offset, offset + Number(u.searchParams.get('limit'))));
      }
      return ok([]);
    } };
    return { files: await createTorBox({ http, key: () => KEY }).myFiles(), asked };
  };
  const paged = await run(false);
  assert.equal(paged.files.length, 250, 'every item of the account');
  assert.equal(paged.files[0].id, 250, 'newest first');
  const torrents = paged.asked.filter((a) => a.path.endsWith('/torrents/mylist'));
  assert.deepEqual(torrents.map((a) => a.offset), [0, 100, 200]);
  assert.ok(paged.asked.every((a) => a.limit === 100 && a.maxBytes === 8 * 1024 * 1024));
  const stuck = await run(true);
  assert.equal(stuck.files.length, 100, 'the same page twice: it stops, no duplicates');
  assert.equal(stuck.asked.filter((a) => a.path.endsWith('/torrents/mylist')).length, 2);
});
