// #17: a feed refresh holds fewer copies of the feed at once. These check that what it gives is unchanged: the same
// checked feed, the same cache file byte for byte, the same hash, index, status and errors as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const format = await load('app/state/feed-format.js');
const { encodeJlx, readJlx } = await load('app/state/jlx.js');
const URL_ = 'https://example.com/feed.json';

// A feed with what changes how text is held and written: Latin-1 (é), wider (™, 漢字) and surrogate pairs (🎮), ratings,
// mirrors, several releases a game, a magnet, and entries the check drops.
function richFeed(count, { ratings = true } = {}) {
  return {
    version: 1, name: 'Rich feed ™', mirrors: ['https://mirror.example.com/feed.json', 'https://other.example.org/f.json'],
    ...ratings ? { ratings: { PPSA10000: [4.5, 120], PPSA10001: [3.25, 7], BAD: [9, 1] } } : {},
    games: Array.from({ length: count }, (_, i) => i % 97 === 5 ? { id: 'nope', title: '' } : ({
      id: `PPSA${String(10000 + i).padStart(5, '0')}`,
      title: i % 3 ? `Sample Game ${i}` : `Jeu ${i} — édition 漢字 🎮™`,
      developer: 'Dév', releaseDate: '2024-01-02', genres: ['Action', 'Aventure é'], about: ['Paragraph é.', 'Line 🎮 two.'],
      art: { cover: `https://img.example.com/${i}.jpg`, tint: '#a0b1c2' }, shots: [`https://img.example.com/${i}-1.jpg`],
      releases: [
        { url: `https://example.com/files/${i}/game.exfat`, label: 'Base', sizeBytes: 40e9 },
        { url: `https://cdn.example.net/${i}/Game%20${i}.part1.rar`, label: 'Split part 1', volume: 'part 1', archivePassword: 'pw' },
        ...i % 4 ? [] : [{ url: `magnet:?xt=urn:btih:${'a'.repeat(40)}&dn=Game+${i}`, label: 'Torrent ™' }],
      ],
    })),
  };
}
const clone = (value) => structuredClone(value);
const pieces = (feed, options) => format.feedDocumentPieces(feed, options);

test('#17 the cache text in pieces joins to exactly the text made whole', () => {
  const cases = [richFeed(0), richFeed(1), richFeed(300), richFeed(40, { ratings: false }),
    { version: 1, name: 'n', games: [{ id: 'PPSA00001', title: 't', releases: [{ url: 'https://a.example/x.pkg' }] }] }];
  for (const document of cases) {
    const feed = format.parseFeed(document, URL_);
    const made = pieces(feed);
    assert.equal(made.join(''), JSON.stringify(format.feedDocument(feed)));
    assert.equal(made.length, feed.games.length + 2, 'a head, a piece a game, a tail');
  }
});

test('#17 with release, the pieces are the same and each game is let go once its piece is made', () => {
  const feed = format.parseFeed(richFeed(120), URL_);
  const whole = JSON.stringify(format.feedDocument(feed));
  const count = feed.games.length;
  assert.equal(pieces(feed, { release: true }).join(''), whole);
  assert.equal(feed.games.length, count);
  assert.ok(feed.games.every((item) => item === undefined));
});

test('#17 the key of the pieces is the key of their joined text, paced or not', async () => {
  const feed = format.parseFeed(richFeed(400), URL_);
  const made = pieces(feed);
  const whole = made.join('');
  assert.equal(await format.stableKeyOfPiecesAsync(made, async () => {}), format.stableKey(whole));
  // Any split, across the 4 KiB slices, with empty pieces and lone halves of a surrogate pair.
  const cuts = [[], [''], ['', whole, ''], [whole.slice(0, 4096), whole.slice(4096)], [whole.slice(0, 4095), '', whole.slice(4095, 9000), whole.slice(9000)]];
  for (let n = 0; n < 20; n++) {
    const split = [];
    for (let at = 0; at < whole.length; ) {
      const next = Math.min(whole.length, at + 1 + Math.floor(Math.random() * 9000));
      split.push(whole.slice(at, next));
      at = next;
    }
    cuts.push(split);
  }
  for (const split of cuts) assert.equal(await format.stableKeyOfPiecesAsync(split, async () => {}), format.stableKey(split.join('')));
  // Paced: frames in between, the same key.
  const realNow = Date.now;
  let clock = 0, pauses = 0;
  Date.now = () => clock++;
  try {
    assert.equal(await format.stableKeyOfPiecesAsync(made, async () => { pauses++; }), format.stableKey(whole));
  } finally {
    Date.now = realNow;
  }
  assert.ok(pauses > 0);
  // The one-string key is the one it always was (cache names and release ids depend on it).
  for (const value of ['', 'https://example.com/feed.json', 'é漢字🎮', whole]) {
    let first = 2166136261, second = 5381;
    for (let index = 0; index < value.length; index++) {
      first = Math.imul(first ^ value.charCodeAt(index), 16777619);
      second = Math.imul(second, 33) ^ value.charCodeAt(index);
    }
    assert.equal(format.stableKey(value), `${(first >>> 0).toString(16)}${(second >>> 0).toString(16)}`);
  }
});

test('#17 checking with release gives the same feed, and empties the games it read', async () => {
  const documents = [richFeed(300),
    // Over the 1500-game cap: the rest stay as they were.
    { version: 1, name: 'big', games: Array.from({ length: 1510 }, (_, i) => ({ id: `CUSA${String(i).padStart(5, '0')}`, title: `G${i}`, releases: [{ url: `https://e.example/${i}.pkg` }] })) },
    // Over the 6000-release cap: the check stops early, the rest count as skipped and stay.
    { version: 1, name: 'many', games: Array.from({ length: 200 }, (_, i) => ({ id: `CUSA${String(i).padStart(5, '0')}`, title: `G${i}`,
      releases: Array.from({ length: 64 }, (_, r) => ({ url: `https://e.example/${i}/${r}.pkg` })) })) },
    // Holes, duplicates and things that are not games.
    { version: 1, name: 'odd', games: [, null, 7, 'x', { id: 'PPSA00001', title: 'a', releases: [{ url: 'https://a.example/a.pkg' }] }, { id: 'PPSA00001', title: 'dup', releases: [{ url: 'https://a.example/b.pkg' }] }] },
  ];
  for (const document of documents) {
    const expected = format.parseFeed(clone(document), URL_);
    const once = clone(document);
    assert.deepEqual(format.parseFeed(once, URL_, { release: true }), expected);
    const paced = clone(document);
    assert.deepEqual(await format.parseFeedAsync(paced, URL_, async () => {}, { release: true }), expected);
    for (const left of [once, paced]) {
      const read = Math.min(document.games.length, format.MAX_GAMES);
      const untouched = left.games.findIndex((item, at) => item !== undefined);
      if (document.name === 'many') assert.ok(untouched > 0 && untouched < read, 'stopped at the release cap');
      else assert.ok(left.games.slice(0, read).every((item) => item === undefined));
      assert.equal(left.games.length, document.games.length);
    }
    // Without release the document is not touched.
    const kept = clone(document);
    format.parseFeed(kept, URL_);
    assert.deepEqual(kept, document);
  }
  // A Pegasus catalog reads the same either way; what is not a feed still throws.
  const pegasus = { name: 'P', packages: [{ titleId: 'PPSA01234', title: 'T', downloadLinks: [{ name: 'Base - Host', url: 'https://h.example/1' }] }] };
  assert.deepEqual(format.parseFeed(clone(pegasus), URL_, { release: true }), format.parseFeed(clone(pegasus), URL_));
  assert.throws(() => format.parseFeed({ version: 2 }, URL_, { release: true }), /Not a catalog feed/);
});

// ---- the refresh, end to end, against what it wrote before #17 ----
const core = await import('@ps5-react/core');
const feeds = await load('app/state/feeds.js');

// The cache file as the refresh wrote it before #17: the document's text made whole, hashed whole, written in one go.
function writtenBefore(document, cache) {
  const text = JSON.stringify(format.feedDocument(format.parseFeed(clone(document), feeds.LIVE_FEED)));
  return { hash: format.stableKey(text), file: `${JSON.stringify({ ...cache, hash: format.stableKey(text) }).slice(0, -1)},"document":${text}}` };
}

async function refreshWith(body, { failAppend = false } = {}) {
  const files = new Map(), log = [];
  const kept = { ...core.FileSystem }, keptRequest = core.Http.request, keptFiles = globalThis.__stubFiles;
  globalThis.__stubFiles = new Map();
  core.FileSystem.writeFile = (file, text) => { log.push(['write', file]); files.set(file, String(text)); };
  core.FileSystem.appendFile = (file, text) => {
    if (failAppend) throw new Error('fs.writeFile /data/x: No space left on device');
    log.push(['append', file]);
    files.set(file, (files.get(file) ?? '') + String(text));
  };
  core.FileSystem.rename = (from, to) => { files.set(to, files.get(from)); files.delete(from); };
  core.FileSystem.mkdir = () => {};
  core.FileSystem.exists = (file) => files.has(file);
  core.FileSystem.readFile = (file) => { if (!files.has(file)) throw new Error('no file'); return files.get(file); };
  core.Http.request = async () => ({ ok: true, status: 200, headers: {}, text: async () => body });
  try {
    await feeds.refreshFeeds();
    return { files, log, state: feeds.feedsSnapshot([feeds.LIVE_FEED])[0], index: feeds.feedIndexes() };
  } finally {
    Object.assign(core.FileSystem, kept);
    for (const name of ['appendFile', 'exists', 'readFile']) if (!(name in kept)) delete core.FileSystem[name];
    core.Http.request = keptRequest;
    globalThis.__stubFiles = keptFiles;
  }
}

async function checkRefresh(document, body) {
  const { files, log, state, index } = await refreshWith(body);
  const caches = [...files].filter(([file]) => file.includes('/feeds/'));
  assert.equal(caches.length, 1, 'one cache file, renamed into place');
  assert.ok(!caches[0][0].endsWith('.tmp'));
  const [, file] = caches[0];
  const head = JSON.parse(file);
  const { document: _, ...cache } = head;
  const before = writtenBefore(document, cache);
  assert.equal(file, before.file, 'the cache file is the same, byte for byte');
  assert.equal(head.hash, before.hash);
  const feed = format.parseFeed(clone(document), feeds.LIVE_FEED);
  assert.equal(head.games, feed.games.length);
  assert.equal(head.skipped, feed.skipped);
  assert.deepEqual(head.mirrors, feed.mirrors);
  assert.equal(state.state, 'ok');
  assert.equal(state.games, feed.games.length);
  assert.deepEqual(index.at(-1), feed.games.map(({ game }) => [game.id, game.direct ? 1 : 0]), 'the live game index is the same');
  // Read back as a launch reads it: the same games as checking the feed itself.
  // (Its skipped count is 0: what the check dropped is not in the cache, as before.)
  assert.deepEqual({ ...format.parseFeed(head.document, feeds.LIVE_FEED), skipped: feed.skipped }, feed);
  return log;
}

test('#17 a refresh writes the cache file it wrote before, byte for byte, in batches', async () => {
  const small = richFeed(30);
  const log = await checkRefresh(small, JSON.stringify(small));
  assert.deepEqual(log.map(([kind]) => kind), ['write', 'append', 'append'], 'head, one batch, tail');
  // Over the 256 Ki-character batch: several appends, the same file. JLX1 and plain bodies alike.
  const big = richFeed(1400);
  const many = await checkRefresh(big, encodeJlx(big));
  assert.ok(many.filter(([kind]) => kind === 'append').length > 3);
  assert.ok(many.every(([, file]) => file.endsWith('.json.tmp')), 'everything goes to the .tmp file, renamed once whole');
});

test('#17 a cache file that cannot be written whole leaves no cache and says why, as before', async () => {
  const document = richFeed(20);
  const { files, state } = await refreshWith(JSON.stringify(document), { failAppend: true });
  assert.equal([...files.keys()].filter((file) => file.includes('/feeds/') && !file.endsWith('.tmp')).length, 0);
  assert.equal(state.state, 'failed');
  assert.match(state.error, /No space left on device/);
});

test('#17 a body that is not a feed fails as it did', async () => {
  for (const [body, message] of [['{not json', 'Not JSON.'], [encodeJlx('[]').slice(0, 9) + 'ÿ', 'Not JSON.'],
    [JSON.stringify({ version: 2 }), 'Not a catalog feed: expected version 1 with a games list.'],
    [JSON.stringify({ version: 1, games: [{ id: 'x' }] }), 'No usable games in this feed.']]) {
    const { state, files } = await refreshWith(body);
    assert.equal(state.state, 'failed');
    // The feed's mirrors (from the refreshes above) are tried too and fail alike.
    assert.match(state.error, new RegExp(`^${message.replace(/\./g, '\\.')}( \\(\\d mirrors? also failed\\))?$`));
    assert.equal([...files.keys()].filter((file) => file.includes('/feeds/')).length, 0);
  }
  // A response whose text cannot be read is "Not JSON." too.
  const keptRequest = core.Http.request;
  core.Http.request = async () => ({ ok: true, status: 200, headers: {}, text: async () => { throw new Error('reset'); } });
  try {
    await feeds.refreshFeeds();
    assert.match(feeds.feedsSnapshot([feeds.LIVE_FEED])[0].error, /^Not JSON\.( \(\d mirrors? also failed\))?$/);
  } finally {
    core.Http.request = keptRequest;
  }
});

// The live catalog as this repository last held it (before it moved to a repository of its own): real data,
// 1177 games, some with characters beyond Latin-1.
let live = null;
try {
  live = execFileSync('git', ['-C', repo, 'show', 'a12fcab:catalog/live.jlx'], { encoding: 'latin1', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
} catch {
}
test('#17 the real live catalog: the same cache file, hash and games as before', { skip: live ? false : 'no a12fcab in this clone' }, async () => {
  const document = JSON.parse(readJlx(live));
  await checkRefresh(document, live);
});
