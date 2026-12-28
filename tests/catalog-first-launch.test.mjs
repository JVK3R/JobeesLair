// 1.0.1: a fresh install (no edits or details cached) loads the catalog from the copies the build carries
// (app/data/lists, tools/catalog/snapshot.mjs): the first launch has the Discover pins, the edits' games and the details'
// copied pictures, not only the second one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readJlx } from '../app/state/jlx.js';

const ROOT = new URL('..', import.meta.url);
const file = (name) => readFileSync(new URL(`app/data/lists/${name}`, ROOT), 'utf8');
const edits = JSON.parse(readJlx(file('edits.jlx')));
const meta = JSON.parse(readJlx(file('meta.jlx')));
globalThis.__stubFiles = new Map([
  ['/app0/data/lists/edits.jlx', file('edits.jlx')],
  ['/app0/data/lists/meta.jlx', file('meta.jlx')],
  ['/app0/data/lists/stamp.json', file('stamp.json')],
]);
const { getGame, pins } = await import('../app/state/catalog.js');

test('a fresh install: the build\'s edits pin and list their games on the first launch', () => {
  assert.deepEqual(pins, edits.pin);
  for (const game of edits.games) assert.ok(getGame(game.id), `${game.id} is listed`);
});

test('a fresh install: the build\'s details give the copied pictures on the first launch', () => {
  const copied = Object.entries(meta.games).filter(([id, entry]) => entry.c && getGame(id) && !edits.change?.[id]);
  assert.ok(copied.length > 100, 'the snapshot carries copied covers');
  for (const [id, entry] of copied.slice(0, 50)) assert.equal(getGame(id).art.cover, entry.c, id);
});

test('the console\'s own copy wins over the build\'s when it is newer; an older one (a 1.0 player updating) gives way', async () => {
  const { loadEdits } = await import('../app/state/feeds.js');
  const at = Date.parse(JSON.parse(file('stamp.json')).at);
  const own = (fetchedAt) => JSON.stringify({ from: 'x', etag: null, hash: 'h', fetchedAt, text: JSON.stringify({ version: 1, name: 'own', games: [], hide: { games: [], links: [], from: [] }, change: {} }) });
  globalThis.__stubFiles.set('/download0/JobeesLair/feeds/edits.json', own(new Date(at + 60e3).toISOString()));
  assert.deepEqual(loadEdits().pins?.carousel ?? [], [], 'newer: the console\'s');
  globalThis.__stubFiles.set('/download0/JobeesLair/feeds/edits.json', own(new Date(at - 864e5).toISOString()));
  assert.deepEqual(loadEdits().pins, edits.pin, 'older: the build\'s');
});
