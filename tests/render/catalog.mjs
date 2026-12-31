// The catalog's filter caches (state/catalog.js): a redraw with nothing changed gets the same answer, and
// any change of filters, query or wishlist is worked out afresh, never served from what was kept.
// Run: npm run test:render
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('../..', import.meta.url));
const { FACETS, NO_FILTERS, facetCounts, filterGames } = await import(pathToFileURL(path.join(repo, 'app/state/catalog.js')).href);
const fresh = (state) => {
  // The same question with new objects: nothing kept can answer it.
  const copy = { filters: { ...state.filters }, query: `${state.query}`, wishlist: [...state.wishlist] };
  return { list: filterGames(copy), counts: FACETS.map((facet) => facetCounts(copy, facet)) };
};
const wishlist = [];
const all = { filters: NO_FILTERS, query: '', wishlist };
const everything = filterGames(all);
assert.ok(everything.length > 100, 'the bundled catalog loads');
assert.equal(filterGames(all), everything, 'nothing changed: the kept list');
const genre = FACETS.find((facet) => facet.key === 'genre').options[0].value;
const byGenre = { filters: { ...NO_FILTERS, genre: [genre] }, query: '', wishlist };
const genreList = filterGames(byGenre);
assert.ok(genreList.length > 0 && genreList.length < everything.length, 'a genre narrows the list');
assert.ok(genreList.every((game) => game.genres.includes(genre)));
const searched = { filters: byGenre.filters, query: 'the', wishlist };
const searchedList = filterGames(searched);
assert.ok(searchedList.every((game) => `${game.title} ${game.developer} ${game.publisher}`.toLowerCase().includes('the')), 'a new query is searched again');
assert.ok(searchedList.length <= genreList.length);
const starred = { filters: { ...NO_FILTERS, wishlist: true }, query: '', wishlist: [everything[0].id] };
assert.deepEqual(filterGames(starred).map((game) => game.id), [everything[0].id], 'the wishlist filter keeps only starred games');
for (const state of [all, byGenre, searched, starred]) {
  const expected = fresh(state);
  assert.deepEqual(filterGames(state).map((game) => game.id), expected.list.map((game) => game.id));
  assert.deepEqual(FACETS.map((facet) => facetCounts(state, facet)), expected.counts, 'counts match a fresh count');
}
console.log('OK: catalog filter caches answer like a fresh search');

// The Format filter (0.5.0 Pre Release 3): only the kinds some game has (1.0: no "13.60 Ready" choice: every kind runs).
const format = FACETS.find((facet) => facet.key === 'format');
assert.ok(!format.options.some((option) => option.value === 'ready'));
const formatCounts = facetCounts(all, format);
assert.ok(format.options.every((option) => formatCounts[option.value] > 0), 'no kind is offered that no game has');
const packages = filterGames({ filters: { ...NO_FILTERS, format: ['fpkg'] }, query: '', wishlist });
assert.ok(packages.length > 100 && packages.length < everything.length, `${packages.length} games have a package`);
assert.ok(packages.every((game) => game.formats.includes('fpkg')));
console.log(`OK: format filter (${format.options.map((option) => `${option.value} ${formatCounts[option.value]}`).join(', ')})`);

// 0.5.1 Pre Release 1: Browse shows a game once, its PS4 and PS5 editions and the regions of one store page as one
// card, and Top Rated goes by the store ratings with no game twice.
const { oneEach, topRated, sortGames } = await import(pathToFileURL(path.join(repo, 'app/state/catalog.js')).href);
const card = (id, title, extra = {}) => ({ id, title, platform: 'ps5', ...extra });
const sample = [
  card('PPSA07411', 'Resident Evil 4', { work: 49, stars: 4.74, ratingCount: 160842 }),
  card('CUSA33388', 'Resident Evil 4', { platform: 'ps4', work: 49, stars: 4.74, ratingCount: 160842 }),
  card('PPSA07570', 'Mortal Kombat™ 1', { stars: 4.16, ratingCount: 61580 }),
  card('PPSA07571', 'Mortal Kombat 1', { stars: 4.16, ratingCount: 61580 }),
  card('PPSA03073', 'eFootball', { stars: 3.8, ratingCount: 623565 }),
  card('CUSA26997', 'eFootball', { platform: 'ps4', stars: 3.8, ratingCount: 623564 }),
  card('CUSA02636', 'Until Dawn™', { platform: 'ps4', stars: 4.63, ratingCount: 105522 }),
  card('PPSA15421', 'Until Dawn™', { stars: 4.51, ratingCount: 15710 }),
  card('PPSA00001', 'Little Game', { stars: 4.9, ratingCount: 12 }),
  card('PPSA00002', 'Other Little Game', { stars: 4.9, ratingCount: 12 }),
];
assert.deepEqual(oneEach(sample).map((game) => game.id), ['PPSA07411', 'PPSA07570', 'PPSA03073', 'CUSA02636', 'PPSA15421', 'PPSA00001', 'PPSA00002'],
  'the first of each stays; the Until Dawn remake is a game of its own; two lightly rated games are not one by their rating');
const plain = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const top = topRated(everything).slice(0, 20);
assert.equal(top.length, 20);
assert.equal(new Set(top.map((game) => plain(game.title))).size, top.length, 'no game twice in Top Rated');
assert.ok(top.every((game) => game.ratingCount >= 200 && game.stars >= 4.5), 'Top Rated is well rated by many');
const grid = oneEach(sortGames(everything, 'rating')).slice(0, 100);
assert.equal(new Set(grid.map((game) => plain(game.title))).size, grid.length, 'no game twice in the rating grid');
console.log(`OK: one card a game (${everything.length} -> ${oneEach(everything).length}); Top Rated opens with ${top.slice(0, 3).map((game) => game.title).join(', ')}`);

// The tabs (1.0.2, app/ui/sections.js): the PS4 app's. L1 and R1 reach each from its neighbour, and every screen has one.
const { TABS, stepFrom, tabOf } = await import(pathToFileURL(path.join(repo, 'app/ui/sections.js')).href);
assert.deepEqual(TABS, ['search', 'files', 'browse', 'homebrew', 'downloads', 'settings']);
assert.equal(stepFrom('search', false), null, 'nothing before Search');
assert.equal(stepFrom('settings', true), null, 'nothing after Settings');
for (const name of TABS.slice(1)) assert.equal(stepFrom(stepFrom(name, false), true), name, `${name} is reached back from its neighbour`);
for (const name of TABS) assert.equal(tabOf(name), name);
assert.deepEqual(['game', 'homebrew-app', 'storage'].map(tabOf), ['browse', 'homebrew', 'downloads']);
console.log(`OK: L1 and R1 step through ${TABS.join(' > ')}`);

// The Discover carousel (0.5.3, app/browse/featured.js): top games, a new few each launch. It picked from the games
// with a logo that Archive.org serves, 7 of 1,845, and showed the same five every launch.
const { SLIDES, TOP_POOL, featured, pickFeatured, studioOf } = await import(pathToFileURL(path.join(repo, 'app/browse/featured.js')).href);
const { ratingScore } = await import(pathToFileURL(path.join(repo, 'app/state/catalog.js')).href);
const seeded = (seed) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const launches = Array.from({ length: 40 }, (_, launch) => pickFeatured(undefined, seeded(launch + 1)));
for (const picks of launches) {
  assert.equal(picks.length, SLIDES);
  assert.equal(new Set(picks).size, SLIDES, 'no game twice');
  assert.ok(picks.every((game) => game.art.hero && game.art.logo), 'each has a banner and a logo');
  assert.ok(picks.every((game) => ratingScore(game) >= 4.3), 'each is well rated');
  assert.equal(new Set(picks.map(studioOf)).size, SLIDES, 'one game a studio');
  assert.equal(oneEach(picks).length, SLIDES, 'one edition a game');
}
const shownOnce = new Set(launches.flat());
assert.ok(shownOnce.size >= TOP_POOL - 4, `many top games over 40 launches (${shownOnce.size})`);
assert.ok(new Set(launches.map((picks) => picks.map((game) => game.id).sort().join())).size >= 30, 'a different five most launches');
const mostRated = [...shownOnce].sort((a, b) => b.ratingCount - a.ratingCount)[0];
assert.ok(mostRated.ratingCount > 100000, `the top of the pool is a big game (${mostRated.title})`);
assert.equal(studioOf({ developer: 'CAPCOM Co., Ltd.' }), studioOf({ developer: 'Capcom' }));
console.log(`OK: the carousel shows ${SLIDES} of the top games, ${shownOnce.size} different ones over 40 launches; this launch: ${featured.map((game) => game.title).join(', ')}`);

// Browse's shelves (1.0.2, app/browse/shelves.js): each has games, none twice on one shelf, and the ones that follow the
// player come and go with what they hold.
globalThis.screen ??= { width: 1920, height: 1080 };
const { shelvesFor } = await import(pathToFileURL(path.join(repo, 'app/browse/shelves.js')).href);
const plainStore = { filters: NO_FILTERS, sort: 'title', query: '', wishlist: [] };
const shelves = shelvesFor({ wishlist: [], recent: [], store: plainStore });
const shelfIds = shelves.map((shelf) => shelf.id);
assert.deepEqual(shelfIds.slice(0, 1), ['featured'], 'Browse opens on Featured');
for (const id of ['popular', 'top', 'newest', 'direct', 'all']) assert.ok(shelfIds.includes(id), id);
assert.ok(!shelfIds.includes('favorites') && !shelfIds.includes('viewed'), 'no empty shelf');
for (const shelf of shelves) {
  const list = shelf.list();
  assert.ok(list.length > 0, `${shelf.id} has games`);
  assert.equal(new Set(list.map((game) => game.id)).size, list.length, `no game twice on ${shelf.id}`);
}
assert.ok(shelves[0].list().slice(0, SLIDES).every((game, i) => game === featured[i]), 'Featured opens with this launch\'s picks');
const popular = shelves.find((shelf) => shelf.id === 'popular').list();
assert.ok(popular.every((game, i) => i === 0 || popular[i - 1].ratingCount >= game.ratingCount), 'Popular now: the most rated first');
const mine = shelvesFor({ wishlist: [everything[0].id], recent: [everything[1].id], store: { ...plainStore, filters: { ...NO_FILTERS, genre: [genre] } } });
assert.deepEqual(mine.find((shelf) => shelf.id === 'favorites').list().map((game) => game.id), [everything[0].id]);
assert.ok(mine.find((shelf) => shelf.id === 'viewed'));
assert.ok(mine.find((shelf) => shelf.id === 'all').list().every((game) => game.genres.includes(genre)), 'All games keeps to the filters');
// The player's place on a shelf is the game's: opening one puts it first on Recently viewed, and Back is still on it.
const { moveOnShelf, openShelf, placeOn } = await import(pathToFileURL(path.join(repo, 'app/browse/shelf-state.js')).href);
const [one, two, three] = everything;
moveOnShelf('viewed', 2, three.id);
assert.equal(placeOn('viewed', [one, two, three]), 2);
assert.equal(placeOn('viewed', [three, one, two]), 0, 'it moved to the front');
assert.equal(placeOn('viewed', [one, two]), 1, 'gone: the nearest place');
assert.equal(placeOn('never opened', [one, two]), 0);
openShelf('viewed', 0);
assert.equal(placeOn('viewed', [one, two, three]), 0, 'a shelf opened at its start is at its start');
console.log(`OK: ${shelves.length} shelves; Popular now opens with ${popular.slice(0, 3).map((game) => game.title).join(', ')}`);
