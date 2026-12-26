// 1.0: the catalog loading with the details it lacks cached (state/feeds.js loadMeta, state/catalog-meta.js): a game
// missing its genres, date and publisher gets them, a cover only Sony serves gives way to the builder's copy, a game's
// own values stay, the catalog's edits still win, and nothing from Sony or an unknown host is ever taken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeJlx, readJlx } from '../app/state/jlx.js';

const meta = {
  version: 1,
  games: {
    // STALKER: no genres, date or publisher in the bundled catalog
    PPSA21732: { p: 'GSC Game World', r: '2023-12-05', g: ['Shooter', 'Role Playing Games'], s: 'Explore the Zone.' },
    // RollerCoaster Tycoon: its own genres, date and publisher stay; its cover is Sony's only, so the copy goes first
    PPSA17330: { p: 'Someone Else', r: '1999-01-01', g: ['Racing'], c: 'https://art.jobees.org/ps5/PPSA17330/cover' },
    // Neko Rescue Tale: the edits name its publisher; a picture from Sony or an unknown host is never taken
    PPSA13871: { p: 'Meta Publisher', c: 'https://image.api.playstation.com/vulcan/x.png', h: 'https://evil.example/h.jpg' },
    BAD: { p: 'not a title id' },
  },
};
const edits = { version: 1, name: 'test', games: [], hide: { games: [], links: [], from: [] }, change: { PPSA13871: { publisher: 'Edited Publisher' } } };
globalThis.__stubFiles = new Map([
  ['/download0/JobeesLair/feeds/meta.json', JSON.stringify({ from: 'x', etag: null, hash: 'm', text: readJlx(encodeJlx(meta)) })],
  ['/download0/JobeesLair/feeds/edits.json', JSON.stringify({ from: 'x', etag: null, hash: 'e', text: JSON.stringify(edits) })],
]);
const { getGame } = await import('../app/state/catalog.js');

test('catalog details: a game missing its genres, date and publisher gets them, and sorts by them', () => {
  const game = getGame('PPSA21732');
  assert.equal(game.publisher, 'GSC Game World');
  assert.equal(game.releaseDate, '2023-12-05');
  assert.equal(game.year, 2023);
  assert.deepEqual(game.genres, ['Shooter', 'RPG'], 'the store\'s names, as the catalog\'s own are read');
  assert.ok(game.shortDescription, 'a summary shows');
});

test('catalog details fill, never replace: a game\'s own values stay; a Sony-only cover gives way to the copy', () => {
  const game = getGame('PPSA17330');
  assert.equal(game.publisher, 'Atari Inc.');
  assert.equal(game.releaseDate, '2023-11-01');
  assert.deepEqual(game.genres, ['Simulation', 'Casual']);
  assert.equal(game.art.cover, 'https://art.jobees.org/ps5/PPSA17330/cover');
  assert.match(game.art.coverFallbacks[0], /^https:\/\/image\.api\.playstation\.com\//, 'the store\'s stays behind it');
});

test('catalog details: the edits still win, and no picture from Sony or an unknown host is taken', () => {
  const game = getGame('PPSA13871');
  assert.equal(game.publisher, 'Edited Publisher');
  assert.ok(!String(game.art.cover).startsWith('https://art.jobees.org'), 'no copy was offered');
  assert.notEqual(game.art.hero, 'https://evil.example/h.jpg');
});
