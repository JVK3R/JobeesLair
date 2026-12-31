// 1.0.2: the catalog's index (app/state/catalog-index.js): filtering, sorting, searching and the filter sheet's counts
// give exactly what they gave before it, on the real bundled catalog. The "before" here is the code as it was, kept in
// this file as the reference.
// Run with the repo's stub loader: node --import ./tests/stub-loader.mjs --test tests/catalog-index.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

const catalog = await import('../app/state/catalog.js');
const { FACETS, NO_FILTERS, SORTS, facetCounts, filterGames, sortGames } = catalog;
const { games } = await import('../app/data/catalog.js');
const { catalogIndex, createCatalogIndex, sortByIndex } = await import('../app/state/catalog-index.js');
const { searchGames } = await import('../app/search/match.js');

// ---- the reference: the code before the index ----
const oldSort = (list, id) => [...list].sort(SORTS.find((sort) => sort.id === id).compare);
const passes = (game, facet, picked) => !picked?.length || (facet.any ? picked.some((value) => facet.has(game, value)) : picked.every((value) => facet.has(game, value)));
function oldMatching({ filters, query, wishlist }, skip) {
  const q = query.trim().toLowerCase();
  return games.filter((game) => (!q || `${game.title} ${game.developer} ${game.publisher}`.toLowerCase().includes(q)) && FACETS.every((facet) => facet === skip || passes(game, facet, filters[facet.key])) && (!filters.wishlist || wishlist.includes(game.id)));
}
function oldCounts(state, facet) {
  const pool = oldMatching(state, facet.any ? facet : undefined);
  return Object.fromEntries(facet.options.map(({ value }) => [value, pool.filter((game) => facet.has(game, value)).length]));
}
const oldFold = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oldHaystacks = games.map((game) => oldFold(`${game.title} ${game.developer} ${game.publisher}`));
function oldSearch(query) {
  const needle = oldFold(query.trim());
  return needle ? games.filter((_, i) => oldHaystacks[i].includes(needle)) : games;
}

const ids = (list) => list.map((game) => game.id);
const facet = (key) => FACETS.find((item) => item.key === key);
const first = (key, n = 1) => facet(key).options.slice(0, n).map((option) => option.value);
// A shuffle that is the same every run.
function shuffled(list, seed = 7) {
  const out = [...list];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const STATES = [
  {},
  { platform: ['ps5'] },
  { platform: ['ps4'], genre: first('genre') },
  { genre: first('genre', 2) },
  { feature: first('feature', 2) },
  { release: ['recent', 'older'] },
  { size: ['large'] },
  { provider: first('provider', 2) },
  { format: first('format') },
  { access: ['direct'], size: ['small', 'medium'] },
  { platform: ['ps5'], release: ['current'], provider: first('provider') }
].map((picked) => ({ ...NO_FILTERS, ...picked }));
const QUERIES = ['', 'a', 'the', '  Call ', 'spider', 'POKEMON', 'pokémon', 'zzzq', '2', 'ea', 'é', 'sony interactive'];

test('the bundled catalog is there to compare on', () => {
  assert.ok(games.length > 1000, `${games.length} games`);
});

test('every sort keeps its order, and sorting by it gives what the compare gives, in any order a list comes', () => {
  const index = catalogIndex(games);
  const lists = [games, [...games].reverse(), shuffled(games), shuffled(games, 99).slice(0, 300), games.filter((game) => game.direct), games.filter((game) => game.genres.includes(catalog.genres[0])), []];
  for (const sort of SORTS) {
    assert.ok(index.groups(sort), `${sort.id} is kept`);
    for (const list of lists) assert.deepEqual(ids(sortGames(list, sort.id)), ids(oldSort(list, sort.id)), `${sort.id} over ${list.length}`);
  }
});

test('filtered and searched lists sort as before, with every filter and query', () => {
  for (const filters of STATES) for (const query of ['', 'a', 'the']) {
    const found = filterGames({ filters, query, wishlist: [] });
    for (const sort of SORTS) assert.deepEqual(ids(sortGames(found, sort.id)), ids(oldSort(found, sort.id)), `${sort.id} ${JSON.stringify(filters)} "${query}"`);
  }
});

test('filtering and the store search match what they matched before', () => {
  const wishlist = games.filter((_, i) => i % 17 === 0).map((game) => game.id);
  for (const filters of [...STATES, { ...NO_FILTERS, wishlist: true }]) for (const query of QUERIES) {
    const state = { filters, query, wishlist };
    assert.deepEqual(ids(filterGames(state)), ids(oldMatching(state)), `${JSON.stringify(filters)} "${query}"`);
  }
});

test("the search page's matches are the same", () => {
  for (const query of [...QUERIES, 'Cafe', 'café', 'Ō']) assert.deepEqual(ids(searchGames(query)), ids(oldSearch(query)), `"${query}"`);
});

test("the filter sheet's counts are the same for every facet and every filter", () => {
  for (const filters of STATES) for (const query of ['', 'a']) for (const item of FACETS) {
    const state = { filters, query, wishlist: [] };
    assert.deepEqual(facetCounts(state, item), oldCounts(state, item), `${item.key} ${JSON.stringify(filters)} "${query}"`);
  }
});

test('valuesOf says yes to exactly what has says yes to, for every game and option', () => {
  for (const item of FACETS) {
    if (!item.valuesOf) continue;
    for (const game of games) {
      const values = new Set(item.valuesOf(game) ?? []);
      for (const { value } of item.options) assert.equal(values.has(value), Boolean(item.has(game, value)), `${item.key} ${value} ${game.id}`);
    }
  }
});

test('the index is made once per catalog, and again when the list grows', () => {
  const list = games.slice(0, 50);
  const index = catalogIndex(list);
  assert.equal(catalogIndex(list), index);
  assert.equal(index.text, index.text, 'its texts are made once');
  list.push(games[60]);
  assert.notEqual(catalogIndex(list), index);
  assert.equal(catalogIndex(list).size, 51);
});

test('a sort whose inputs are not a true order, or a game from outside, falls back to the compare', () => {
  const list = [{ id: 'a', n: 2 }, { id: 'b', n: Number.NaN }, { id: 'c', n: 1 }];
  const sort = { id: 'n', compare: (x, y) => x.n - y.n, valid: (game) => Number.isFinite(game.n) };
  const index = createCatalogIndex(list);
  assert.equal(index.groups(sort), null);
  assert.equal(sortByIndex(list, sort, index), null);
  const fine = [{ id: 'a', n: 2 }, { id: 'b', n: 1 }, { id: 'c', n: 2 }];
  const fineIndex = createCatalogIndex(fine);
  assert.deepEqual(ids(sortByIndex([fine[2], fine[0], fine[1]], sort, fineIndex)), ['b', 'c', 'a'], 'level ones keep the order they came in');
  assert.equal(sortByIndex([fine[0], { id: 'x', n: 0 }], sort, fineIndex), null);
  assert.deepEqual(ids(sortGames([games[3], { ...games[3], id: 'not-listed' }], 'title')), ids(oldSort([games[3], { ...games[3], id: 'not-listed' }], 'title')));
});
