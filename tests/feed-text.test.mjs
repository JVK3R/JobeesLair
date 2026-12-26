// 1.0: a feed read from its text a game at a time (state/feed-format.js parseFeedText/parseFeedTextAsync) gives exactly
// what parsing it whole gives, and never runs long without giving the screen a frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { _documentTextSteps, _feedTextSteps, feedDocumentText, feedDocumentTextAsync, parseFeed, parseFeedText, parseFeedTextAsync } from '../app/state/feed-format.js';
import { readJlx, readJlxAsync, encodeJlx } from '../app/state/jlx.js';

const URL_ = 'https://example.com/feed.json';
const same = (text) => assert.deepEqual(parseFeedText(text, URL_), parseFeed(JSON.parse(text), URL_));
const game = (id, extra = {}) => ({ id, title: `Game ${id}`, releases: [{ url: `https://h.example/${id}.exfat`, label: 'USA' }], ...extra });

test('feed text: the same feed as parsing it whole, for tricky texts', () => {
  same(JSON.stringify({ version: 1, name: 'x', games: [game('PPSA00001'), game('PPSA00002')] }));
  // braces, brackets, quotes and backslashes inside strings; a "games" key deeper down; whitespace around the colon
  same(JSON.stringify({ version: 1, name: 'a "games": [ { } ] \\ name', meta: { games: [1, 2, 3] }, games: [
    game('PPSA00003', { title: 'Brace } bracket ] quote " backslash \\ end', about: ['{"games":[]}', 'a\\"b'] }),
    game('PPSA00004', { genres: ['[x]', '{y}'] }),
  ] }, null, 2).replace('"games": [', '"games"  :  ['));
  // games first, other keys after it
  same('{"games":[' + JSON.stringify(game('PPSA00005')) + '],"version":1,"name":"late"}');
  // an empty list, a malformed game among good ones, non-object entries
  same(JSON.stringify({ version: 1, name: 'e', games: [] }));
  same(JSON.stringify({ version: 1, name: 'm', games: [game('PPSA00006'), { id: 'bad' }, 'text', 7, null, game('PPSA00007')] }));
  // unicode escapes and characters past ASCII
  same(JSON.stringify({ version: 1, name: 'ü', games: [game('PPSA00008', { title: 'Pokémon \u2603 \\u00e9' })] }));
});

test('feed text: no top-level games list is parsed whole (a Pegasus catalog), and not JSON is a SyntaxError', () => {
  const pegasus = JSON.stringify({ name: 'P', packages: [{ titleId: 'PPSA00009', title: 'Peg', downloadLinks: [{ name: 'Dump - VikingFile', url: 'https://vikingfile.com/f/abc' }] }] });
  same(pegasus);
  assert.throws(() => parseFeedText('{"version":1,"games":[', URL_), SyntaxError);
  assert.throws(() => parseFeedText('not json', URL_), SyntaxError);
  assert.throws(() => parseFeedText(JSON.stringify({ version: 2, games: [] }), URL_), /Not a catalog feed/);
});

const LIVE = join(homedir(), '.jobeeslair', 'JobeesLair-Lists', 'ps5', 'live.jlx');
test('feed text: the real live catalog reads the same, and no step runs long', { skip: !existsSync(LIVE) && 'no lists clone here' }, async () => {
  const raw = readFileSync(LIVE, 'utf8');
  const text = readJlx(raw);
  assert.deepEqual(parseFeedText(text, URL_), parseFeed(JSON.parse(text), URL_));
  // the longest run between frames, for decoding, reading and writing the cache (Node runs many times faster than the
  // console: the test is that the work is cut into many short steps, not one long one)
  let longest = 0, last = performance.now(), frames = 0;
  const pause = async () => { const now = performance.now(); longest = Math.max(longest, now - last); frames++; await null; last = performance.now(); };
  const decoded = await readJlxAsync(raw, pause);
  assert.equal(decoded, text);
  const feed = await parseFeedTextAsync(decoded, URL_, pause);
  const cache = await feedDocumentTextAsync(feed, pause);
  assert.equal(cache, feedDocumentText(feed));
  console.log(`live catalog: ${text.length} characters, ${feed.games.length} games, ${frames} pauses, longest step ${longest.toFixed(2)} ms (Node)`);
  assert.ok(longest < 15, `longest run without a frame ${longest.toFixed(1)} ms`);
  // and no single step (what the console must finish before it may give a frame) is long
  const steps = (gen) => { let max = 0; for (;;) { const s = performance.now(); const r = gen.next(); max = Math.max(max, performance.now() - s); if (r.done) return max; } };
  const parseStep = steps(_feedTextSteps(text, URL_, 4)), writeStep = steps(_documentTextSteps(feed));
  console.log(`longest single step: reading ${parseStep.toFixed(2)} ms, writing ${writeStep.toFixed(2)} ms (Node)`);
  assert.ok(parseStep < 5 && writeStep < 5);
});

test('jlx: decoding with pauses gives the same text', async () => {
  const text = JSON.stringify({ version: 1, games: Array.from({ length: 300 }, (_, i) => game(`PPSA${String(i).padStart(5, '0')}`)) });
  let pauses = 0;
  assert.equal(await readJlxAsync(encodeJlx(text), async () => { pauses++; }), text);
  assert.equal(await readJlxAsync(text, async () => { pauses++; }), text, 'plain text passes through');
});
