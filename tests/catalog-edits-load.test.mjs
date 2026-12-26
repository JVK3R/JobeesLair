// 1.0: the catalog loading with the catalog's edits cached (state/feeds.js loadEdits, state/catalog.js): games and links
// they hide are gone, their game is listed, their changes show, their own link at a hidden address stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeJlx, readJlx } from '../app/state/jlx.js';

const ROOT = new URL('..', import.meta.url);
const bundled = JSON.parse(readJlx(readFileSync(new URL('app/data/releases/PPSA03753.json', ROOT), 'utf8')));
const list = typeof bundled === 'string' ? JSON.parse(bundled) : bundled;
const hiddenUrl = list[0].url, keptUrl = list[1].url;
const parts = [1, 2, 3].map((n) => ({ id: `p${n}`, provider: 'parts.example', url: `https://parts.example/b.part${n}.rar`, format: 'rar', filename: `b.part${n}.rar`, label: `USA Base part ${n}`, record: 'set-b' }));
const edits = {
  version: 1, name: 'test',
  games: [
    { id: 'PPSA99901', title: 'Test Game One', genres: ['Action'], releases: [{ url: 'https://www.mediafire.com/file/abc/game.exfat/file', format: 'exfat', label: 'USA 1.00 - MediaFire' }] },
    { id: 'PPSA03753', title: 'The Riftbreaker', releases: [{ url: keptUrl, format: 'exfat', label: 'Fixed label' }] },
  ],
  hide: { games: ['PPSA31246'], links: [hiddenUrl, keptUrl, 'https://parts.example/b.part2.rar'], from: ['PPSA03753', 'PPSA03647'] },
  change: { PPSA03753: { title: 'The Riftbreaker (edited)', summary: 'Edited summary' } },
};
globalThis.__stubFiles = new Map([
  ['/download0/JobeesLair/feeds/edits.json', JSON.stringify({ from: 'x', etag: null, hash: 'h', text: readJlx(encodeJlx(edits)) })],
  ['/app0/data/releases/PPSA03753.json', readFileSync(new URL('app/data/releases/PPSA03753.json', ROOT), 'utf8')],
  // a game whose only download is a set in three parts, one of them hidden
  ['/app0/data/releases/PPSA03647.json', JSON.stringify(parts)],
]);
const { getGame } = await import('../app/state/catalog.js');

test('catalog with edits: a hidden game is gone, an added one is listed', () => {
  assert.equal(getGame('PPSA31246'), undefined);
  const added = getGame('PPSA99901');
  assert.equal(added?.title, 'Test Game One');
  assert.equal(added.releases.length, 1);
});

test('catalog with edits: changes show, hidden links are out, the edits\' own link at a hidden address stays', () => {
  const game = getGame('PPSA03753');
  assert.equal(game.title, 'The Riftbreaker (edited)');
  assert.equal(game.shortDescription, 'Edited summary');
  const urls = game.releases.map((release) => release.url);
  assert.ok(!urls.includes(hiddenUrl));
  const atKept = game.releases.filter((release) => release.url === keptUrl);
  assert.equal(atKept.length, 1);
  assert.equal(atKept[0].label, 'Fixed label');
  const stays = list.filter((release) => ![release.url, release.browserUrl].some((url) => url === hiddenUrl || url === keptUrl)).length;
  assert.equal(game.releases.length, stays + 1);
});

test('catalog with edits: a set goes whole when any of its parts is hidden, and the game is worked out again', () => {
  const game = getGame('PPSA03647');
  assert.ok(game, 'the game stays listed');
  assert.deepEqual(game.releases.filter((release) => release.parts), [], 'no set with a hidden part is offered');
  assert.equal(game.direct, false, 'nothing left to download directly');
  assert.deepEqual(game.formats, []);
});
