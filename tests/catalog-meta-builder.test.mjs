// 1.0: tools/catalog/meta.mjs, the builder of ps5/meta.jlx, read without asking anyone: the store's and Steam's answers
// as they come (the store's shape as recorded in public tests of its API), what a game lacks, and what it is given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ART_BASE, entryFor, fromConcept, fromSteam, lacks, shotKey, sonyShots, steamMatch, summaryOf } from '../tools/catalog/meta.mjs';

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

test('1.0.1: a cover only from a host that answers no more counts as none, so the builder copies one', () => {
  const sony = 'https://image.api.playstation.com/vulcan/ap/rnd/202407/0401/x.png';
  assert.equal(lacks({ art: { cover: sony, coverFallbacks: ['https://archive.org/download/ps4-fpkg-collection-english-icons/CUSA01163.png', 'https://cover.spectrumlibrary.online/COVER/PPSA17221.png'] } }, '').c, true);
  assert.equal(lacks({ art: { cover: sony, coverFallbacks: ['https://archive.org/download/other-item/x.png'] } }, '').c, false, 'another archive.org item still counts');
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

test('1.0.1: screenshots only Sony serves: keyed by their picture, listed by the copy\'s slot, only while the page still shows them', () => {
  const a = 'https://image.api.playstation.com/vulcan/ap/rnd/202409/1107/6eca11bf1cbeda40d7fbff267f42565b2030b6ca10a4f4c2.jpg?w=1920&thumb=false';
  const b = 'https://image.api.playstation.com/vulcan/ap/rnd/202409/1107/f653040b97ae0e2203bcc6291c2c904f72f08768d01ca125.jpg?w=1920';
  const steam = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/ss_0123456789abcdef.jpg';
  assert.equal(shotKey(a), '2565b2030b6ca10a4f4c2jpg');
  assert.equal(shotKey(steam), null, 'a picture the console can load is never copied');
  assert.equal(shotKey('https://image.api.playstation.com/cdn/UP0001/CUSA00010_00/FREE_CONTENTabc/PREVIEW_SCREENSHOT1_49519.jpg'), 'EVIEWSCREENSHOT149519jpg', 'the older addresses too');
  assert.notEqual(shotKey('https://image.api.playstation.com/cdn/UP0001/CUSA00010_00/FREE_CONTENTabc/PREVIEW_SCREENSHOT2_49519.jpg'), 'EVIEWSCREENSHOT149519jpg');
  assert.deepEqual(sonyShots([{ url: a }, { url: steam }, { url: b }, { url: a }]), ['2565b2030b6ca10a4f4c2jpg', 'c904f72f08768d01ca125jpg']);
  const record = { shots: [{ key: 'c904f72f08768d01ca125jpg', src: b }, null, { key: 'gone00000000', src: 'x' }] };
  assert.deepEqual(entryFor({}, record, ['2565b2030b6ca10a4f4c2jpg', 'c904f72f08768d01ca125jpg']).x, ['c904f72f08768d01ca125jpg', '', '']);
  assert.equal(entryFor({}, record, ['2565b2030b6ca10a4f4c2jpg']).x, undefined, 'no copy the page still shows: nothing listed');
  assert.equal(entryFor({}, {}, ['2565b2030b6ca10a4f4c2jpg']).x, undefined);
});
