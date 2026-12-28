// 1.0: the catalog's own edits (app/state/catalog-edits.js), as the PC Catalog app writes them and consoles apply them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EDITS_FEED, OWN_PREFIX, NO_EDITS, applyChange, hiddenRelease, parseEdits, withoutHidden } from '../app/state/catalog-edits.js';
import { parseFeed } from '../app/state/feed-format.js';

const link = (url, extra = {}) => ({ url, label: 'Game - Host', format: 'exfat', ...extra });

test('catalog edits: not edits at all reads as none', () => {
  for (const value of [null, 'x', [], {}, { version: 2, games: [] }]) assert.equal(parseEdits(value), NO_EDITS);
});

test('catalog edits: hidden games and links are kept checked; junk is dropped', () => {
  const edits = parseEdits({ version: 1, hide: { games: ['ppsa01234', 'nope', 'CUSA00001', 7], links: ['https://a.example/f', 'ftp://x', 3, ' https://b.example/g '] } });
  assert.deepEqual([...edits.hiddenGames], ['PPSA01234', 'CUSA00001']);
  assert.deepEqual([...edits.hiddenLinks], ['https://a.example/f', 'https://b.example/g']);
});

test('catalog edits: games come through the feed checks, with ids from the edits identity', () => {
  const edits = parseEdits({ version: 1, games: [
    { id: 'PPSA09999', title: 'My Game', releases: [link('https://vikingfile.com/f/abc')] },
    { id: 'bad', title: 'x', releases: [link('https://a.example/f')] },
    { id: 'PPSA08888', title: 'No links', releases: [] },
  ] });
  assert.equal(edits.games.length, 1);
  assert.equal(edits.games[0].game.title, 'My Game');
  assert.ok(edits.games[0].releases[0].id.startsWith(OWN_PREFIX));
  // the same game read as a feed of its own gives the same ids (a queued download keeps its identity)
  const again = parseFeed({ version: 1, name: 'x', games: [{ id: 'PPSA09999', title: 'My Game', releases: [link('https://vikingfile.com/f/abc')] }] }, EDITS_FEED);
  assert.equal(again.games[0].releases[0].id, edits.games[0].releases[0].id);
});

test('catalog edits: a hide never takes out the edits\' own link at that address', () => {
  const edits = parseEdits({ version: 1, hide: { links: ['https://vikingfile.com/f/abc'] }, games: [{ id: 'PPSA09999', title: 'G', releases: [link('https://vikingfile.com/f/abc', { label: 'Fixed label' })] }] });
  const own = edits.games[0].releases[0];
  const bundled = { id: 'r123', url: 'https://vikingfile.com/f/abc' };
  const viaPage = { id: 'r456', url: 'https://other.example/x', browserUrl: 'https://vikingfile.com/f/abc' };
  const other = { id: 'r789', url: 'https://vikingfile.com/f/zzz' };
  assert.equal(hiddenRelease(edits, own), false);
  assert.equal(hiddenRelease(edits, bundled), true);
  assert.equal(hiddenRelease(edits, viaPage), true);
  assert.deepEqual(withoutHidden(edits, [bundled, own, viaPage, other]), [own, other]);
  assert.equal(withoutHidden(NO_EDITS, [bundled]).length, 1);
});

test('catalog edits: changes lay over details, art and page; bad fields are left out', () => {
  const edits = parseEdits({ version: 1, change: {
    ppsa01234: { title: ' New name ', releaseDate: '2024-05-06', genres: ['Action', 5], sizeGb: 12.345, cover: 'https://img.example/c.jpg', hero: 'javascript:x', summary: 'Short', about: ['One', 'Two'] },
    PPSA00002: { releaseDate: 'soon', sizeGb: -1 },
  } });
  assert.deepEqual([...edits.changes.keys()], ['PPSA01234']);
  const game = { id: 'PPSA01234', title: 'Old', releaseDate: '2020-01-01', year: 2020, genres: ['RPG'], art: { cover: 'https://old', coverFallbacks: ['https://f'], hero: 'https://h' } };
  applyChange(game, edits.changes.get('PPSA01234'));
  assert.equal(game.title, 'New name');
  assert.equal(game.year, 2024);
  assert.deepEqual(game.genres, ['Action']);
  assert.equal(game.sizeGb, 12.35);
  assert.deepEqual(game.art, { cover: 'https://img.example/c.jpg', hero: 'https://h' });
  assert.deepEqual(game.pageEdit, { summary: 'Short', about: ['One', 'Two'] });
  assert.equal(applyChange(game, undefined), game);
});

test('catalog edits: a bad entry drops only itself; an ID too long is not cut into another game\'s', () => {
  const edits = parseEdits({ version: 1, hide: { games: ['ppsa012345', ' PPSA01234 ', null], links: [null, 7, 'https://ok.example/a'], from: ['PPSA05555', 'x'] }, change: { PPSA012345: { title: 'No' } } });
  assert.deepEqual([...edits.hiddenGames], ['PPSA01234']);
  assert.deepEqual([...edits.hiddenLinks], ['https://ok.example/a']);
  assert.deepEqual([...edits.touched], ['PPSA05555']);
  assert.equal(edits.changes.size, 0);
});

test('a link whose file name lacks its kind\'s ending gets it, and a package its title ID (1.0.1: the Rootz share code "1WsobI")', async () => {
  const { parseFeed } = await import('../app/state/feed-format.js');
  const releases = [
    { url: 'https://www.rootz.so/d/1WsobI', format: 'pkg', filename: '1WsobI' },
    { url: 'https://example.com/a', format: 'pkg', filename: 'Game.fpkg' },
    { url: 'https://example.com/b', format: 'exfat', filename: 'Game.exfat' },
    { url: 'https://example.com/c', format: 'rar', filename: 'Game.part1' },
    { url: 'https://example.com/d/Game.zip' },
    { url: 'https://example.com/e', format: 'binary', filename: 'thing' },
    { url: 'https://example.com/g', format: 'fpkg', filename: 'EP1004-PPSA38500_00-GTAVI0000000000.pkg' },
    { url: 'https://example.com/h', format: 'pkg', filename: 'ppsa38500-gta.pkg' },
  ];
  const feed = parseFeed({ version: 1, name: 't', games: [{ id: 'PPSA38500', title: 'T', releases }] }, 'https://example.com/f.json');
  assert.deepEqual(feed.games[0].releases.map((release) => release.filename), ['PPSA38500-1WsobI.pkg', 'PPSA38500-Game.fpkg', 'Game.exfat', 'Game.part1.rar', 'Game.zip', 'thing', 'EP1004-PPSA38500_00-GTAVI0000000000.pkg', 'ppsa38500-gta.pkg']);
  // A game without a title ID (a feed's own id) keeps the name as it is.
  const own = parseFeed({ version: 1, name: 't', games: [{ id: 'my-game', title: 'T', releases: releases.slice(0, 1) }] }, 'https://example.com/f.json');
  assert.deepEqual(own.games[0]?.releases.map((release) => release.filename) ?? ['1WsobI.pkg'], ['1WsobI.pkg']);
});

test('a VikingFile link on its dead domain is read at vikingfile.com, and hiding it by the old address still works (1.0)', async () => {
  const { createReleaseCache, liveAddress } = await import('../app/state/release-cache.js');
  const { hiddenRelease, parseEdits } = await import('../app/state/catalog-edits.js');
  assert.equal(liveAddress('https://vik1ngfile.site/f/9h1tYhbLpZ'), 'https://vikingfile.com/f/9h1tYhbLpZ');
  assert.equal(liveAddress('https://www.vik1ngfile.site/f/x'), 'https://vikingfile.com/f/x');
  assert.equal(liveAddress('https://vikingfile.com/f/x'), 'https://vikingfile.com/f/x', 'a live address is left alone');
  const listed = [
    { id: 'a', url: 'https://vik1ngfile.site/f/9h1tYhbLpZ', browserUrl: 'https://vik1ngfile.site/f/9h1tYhbLpZ', format: 'exfat', filename: 'A.exfat', label: 'USA - Vikingfile' },
    { id: 'b', url: 'https://www.mediafire.com/file/x/B.exfat/file', format: 'exfat', filename: 'B.exfat', label: 'USA - MediaFire' },
  ];
  const read = () => JSON.stringify(listed);
  const [a, b] = createReleaseCache(read)('data/releases/PPSA00001.json');
  assert.equal(a.url, 'https://vikingfile.com/f/9h1tYhbLpZ');
  assert.equal(a.browserUrl, 'https://vikingfile.com/f/9h1tYhbLpZ');
  assert.equal(a.listedUrl, 'https://vik1ngfile.site/f/9h1tYhbLpZ');
  assert.equal(b.url, listed[1].url);
  assert.equal(b.listedUrl, undefined, 'an untouched link carries no listed address');
  const edits = parseEdits({ version: 1, games: [], hide: { games: [], links: ['https://vik1ngfile.site/f/9h1tYhbLpZ'], from: [] }, change: {} });
  assert.equal(hiddenRelease(edits, a), true, 'hidden by the address the catalog listed');
  const kept = createReleaseCache(read, (release) => hiddenRelease(edits, release))('data/releases/PPSA00001.json');
  assert.deepEqual(kept.map((release) => release.id), ['b']);
});

test('a hide on VikingFile matches whichever domain the hide or the catalog was written with', () => {
  const dead = { id: 'a', url: 'https://vik1ngfile.site/f/ABC' }, live = { id: 'b', url: 'https://vikingfile.com/f/ABC' };
  for (const [hide, release] of [['https://vikingfile.com/f/ABC', dead], ['https://vik1ngfile.site/f/ABC', live], ['https://vik1ngfile.site/f/ABC', dead]]) {
    const edits = parseEdits({ version: 1, hide: { links: [hide] } });
    assert.equal(hiddenRelease(edits, release), true, `${hide} hides ${release.url}`);
    assert.deepEqual(withoutHidden(edits, [release]), [], 'and the catalog\'s pre-check drops it too');
  }
});

test('Discover pins: title IDs only, once each, capped; anything else left out (1.0)', () => {
  const edits = parseEdits({ version: 1, pin: { carousel: ['ppsa38500', 'PPSA38500', 'nope', 7, 'CUSA00001'], featured: 'x', new: Array.from({ length: 30 }, (_, i) => `PPSA${String(i).padStart(5, '0')}`) } });
  assert.deepEqual(edits.pins.carousel, ['PPSA38500', 'CUSA00001']);
  assert.deepEqual(edits.pins.featured, []);
  assert.equal(edits.pins.new.length, 20);
  assert.deepEqual(parseEdits({ version: 1 }).pins, { carousel: [], featured: [], new: [] });
  assert.deepEqual(NO_EDITS.pins, { carousel: [], featured: [], new: [] });
});
