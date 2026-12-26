// 1.0: tools/catalog/meta.mjs, the builder of ps5/meta.jlx, read without asking anyone: the store's and Steam's answers
// as they come (the store's shape as recorded in public tests of its API), what a game lacks, and what it is given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ART_BASE, entryFor, fromConcept, fromSteam, lacks, steamMatch, summaryOf } from '../tools/catalog/meta.mjs';

const concept = [{
  id: 201930, name: 'Grand Theft Auto V (PlayStation®5)', publisherName: 'Rockstar Games',
  releaseDate: { date: '2022-03-15T04:00:00Z', localizedDate: '03/15/2022', type: 'DAY_MONTH_YEAR' },
  genres: ['ACTION', 'ADVENTURE'], localizedGenres: [{ value: 'Action', type: 'ACTION' }, { value: 'Adventure', type: 'ADVENTURE' }],
  descriptions: [{ type: 'LONG', desc: 'Experience entertainment blockbusters, Grand Theft Auto V and GTA Online \u2014 now for PS5\u2122.<br/><br/>More.' }],
  media: { images: [
    { url: 'https://image.api.playstation.com/vulcan/img/rnd/202011/2419/logo.png', type: 'LOGO' },
    { url: 'https://image.api.playstation.com/vulcan/ap/rnd/202202/2816/master.png', type: 'MASTER' },
  ] },
}];

test('a store answer: publisher, day, the store\'s genre names, a clean summary, its cover', () => {
  const out = fromConcept(concept);
  assert.equal(out.p, 'Rockstar Games');
  assert.equal(out.r, '2022-03-15');
  assert.deepEqual(out.g, ['Action', 'Adventure']);
  assert.ok(!/[<>\u2014]/.test(out.s), 'no markup and no em dash');
  assert.match(out.s, /^Experience entertainment blockbusters, Grand Theft Auto V and GTA Online, now for PS5™\. More\.$/);
  assert.equal(out.storeCover, 'https://image.api.playstation.com/vulcan/ap/rnd/202202/2816/master.png');
  assert.deepEqual(fromConcept([]), { none: true });
  assert.deepEqual(fromConcept({ errorCode: 1 }), { none: true });
});

test('a long summary is cut at a word, under 220 characters', () => {
  const text = summaryOf('word '.repeat(200));
  assert.ok(text.length <= 220 && text.endsWith('…') && !text.includes('wor…'));
});

test('Steam: only an exact name is taken; its details and pictures', () => {
  const search = { items: [{ type: 'app', id: 1, name: 'Hades II' }, { type: 'app', id: 1145360, name: 'Hades' }] };
  assert.equal(steamMatch('Hades', search), 1145360);
  assert.equal(steamMatch('Hades PS5', search), 1145360, 'a platform word is not part of the name');
  assert.equal(steamMatch('Hadez', search), null, 'no near guess');
  const body = { 1145360: { success: true, data: { developers: ['Supergiant Games'], publishers: ['Supergiant Games'], release_date: { coming_soon: false, date: 'Sep 17, 2020' }, genres: [{ description: 'Action' }, { description: 'Indie' }, { description: 'RPG' }, { description: 'Free to Play' }], short_description: 'Defy the god of the dead.' } } };
  const out = fromSteam(1145360, body);
  assert.equal(out.d, 'Supergiant Games');
  assert.equal(out.r, '2020-09-17');
  assert.deepEqual(out.g, ['Action', 'Indie', 'Role Playing Games']);
  assert.equal(out.c, 'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/library_600x900.jpg');
  assert.deepEqual(fromSteam(5, { 5: { success: false } }), { none: true });
});

test('what a game lacks, and what it is given: the store first, Steam after, the copy for a Sony-only cover', () => {
  const game = { id: 'PPSA00001', publisher: 'Own', genres: [], art: { cover: 'https://image.api.playstation.com/x.png', hero: 'https://cdn.cloudflare.steamstatic.com/h.jpg' } };
  const need = lacks(game, '');
  assert.deepEqual(need, { p: false, d: true, r: true, g: true, s: true, c: true, h: false });
  const record = { store: { p: 'Store', r: '2021-01-02', g: ['Action'], storeCover: 'https://image.api.playstation.com/x.png' }, steam: { d: 'Dev', r: '2020-01-01', s: 'From Steam.', c: 'https://cdn.cloudflare.steamstatic.com/c.jpg' }, art: { cover: { id: 'PPSA00001' } } };
  assert.deepEqual(entryFor(need, record), { r: '2021-01-02', g: ['Action'], s: 'From Steam.', d: 'Dev', c: `${ART_BASE}/ps5/PPSA00001/cover` });
  assert.deepEqual(entryFor(lacks({ publisher: 'x', developer: 'y', releaseDate: 'z', genres: ['a'], art: { cover: 'https://archive.org/c.png', hero: 'https://archive.org/h.png' } }, 'yes'), record), {}, 'nothing for a game that lacks nothing');
  const noCopy = entryFor({ c: true }, { store: { storeCover: 'https://image.api.playstation.com/x.png' } });
  assert.deepEqual(noCopy, {}, 'a Sony picture is never handed on, only the copy');
});

test('a backdrop only Sony serves: the Steam one when it has one, else the copy; never the Sony address', () => {
  const need = lacks({ id: 'PPSA00002', art: { cover: 'https://archive.org/c.png', hero: 'https://image.api.playstation.com/h.png' } }, 'yes');
  assert.equal(need.h, true);
  assert.equal(entryFor(need, { art: { hero: { id: 'PPSA00002' } } }).h, `${ART_BASE}/ps5/PPSA00002/hero`);
  assert.equal(entryFor(need, { steam: { h: 'https://cdn.cloudflare.steamstatic.com/h.jpg' }, art: { hero: { id: 'PPSA00002' } } }).h, 'https://cdn.cloudflare.steamstatic.com/h.jpg');
  assert.equal(entryFor(need, {}).h, undefined, 'nothing without a copy');
});
