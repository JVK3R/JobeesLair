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
    // Rocket League: Sony's cover with only a dead archive.org icon behind it (1.0.1): the copy goes first
    CUSA01163: { c: 'https://art.jobees.org/ps5/CUSA01163/cover' },
    // Monster Hunter Wilds: its page's first screenshot is copied (1.0.1); a key of the wrong form is dropped
    PPSA24191: { x: ['2565b2030b6ca10a4f4c2jpg', 'bad key', ''] },
  },
};
const edits = { version: 1, name: 'test', games: [], hide: { games: [], links: [], from: [] }, change: { PPSA13871: { publisher: 'Edited Publisher' } } };
const page = { about: [], summary: 'x', shots: [
  { url: 'https://image.api.playstation.com/vulcan/ap/rnd/202409/1107/6eca11bf1cbeda40d7fbff267f42565b2030b6ca10a4f4c2.jpg?w=1920&thumb=false', thumb: 'https://image.api.playstation.com/vulcan/ap/rnd/202409/1107/6eca11bf1cbeda40d7fbff267f42565b2030b6ca10a4f4c2.jpg?w=256&thumb=false' },
  { url: 'https://image.api.playstation.com/vulcan/ap/rnd/202409/1107/f653040b97ae0e2203bcc6291c2c904f72f08768d01ca125.jpg?w=1920&thumb=false', thumb: 't' },
] };
globalThis.__stubFiles = new Map([
  ['/app0/data/pages/PPSA24191.json', JSON.stringify(page)],
  ['/download0/JobeesLair/feeds/meta.json', JSON.stringify({ from: 'x', etag: null, hash: 'm', text: readJlx(encodeJlx(meta)) })],
  ['/download0/JobeesLair/feeds/edits.json', JSON.stringify({ from: 'x', etag: null, hash: 'e', text: JSON.stringify(edits) })],
]);
// 1.0.1: loaded as on the console, whose JavaScript has no URL (1.0 dropped every copied picture there for want of it).
const NodeURL = globalThis.URL;
delete globalThis.URL;
const { getGame } = await import('../app/state/catalog.js');
globalThis.URL = NodeURL;

test('1.0.1: a cover whose only fallback is a dead host gives way to the builder\'s copy', () => {
  assert.equal(getGame('CUSA01163').art.cover, 'https://art.jobees.org/ps5/CUSA01163/cover');
});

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

test('1.0.1: a screenshot only Sony serves shows the builder\'s copy; one without a copy stays as it is', () => {
  const shots = getGame('PPSA24191').shots;
  assert.equal(shots[0].url, 'https://art.jobees.org/ps5/PPSA24191/shot0');
  assert.equal(shots[0].thumb, shots[0].url);
  assert.match(shots[1].url, /^https:\/\/image\.api\.playstation\.com\//);
  assert.equal(getGame('PPSA24191').shots, shots, 'worked out once a page');
});
