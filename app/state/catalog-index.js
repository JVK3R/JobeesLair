// 1.0.2: what filtering, sorting and searching the catalog need, worked out once per catalog (the games list: a new list,
// or the same one grown or cut, is a new catalog) and not on every keystroke, filter or draw: each game's place, its
// lowercased search text and the folded one the search page matches (search/match.js), its kept values for the facets
// that count (state/catalog.js facetCounts), and, per sort, the order of the whole catalog (state/catalog.js sortGames).
//
// A sort's order is kept as groups: games its compare puts level share a number, and the numbers rise down the sorted
// catalog. Sorting any list of the catalog's games stably by those numbers gives what sorting it stably with the
// compare gives, in any order the list comes in, provided the compare is a true order; a sort whose inputs could make
// it no true order (a number that is not one) is not kept, and its lists are sorted with the compare as before.

var indexes = new WeakMap();
// "Café" as "cafe": lowercased, accents off. The search page's rule (search/match.js).
var fold = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Cycle 2 (BlackBox 2.1.9 has it; players ask "what PPSA is GTA"): a game is found by its title IDs too, its own and its
// other editions' (the PS4 one's CUSA; state/catalog.js keeps them as searchIds), and an exact ID puts it first. Only a
// query that is an ID or the start of one ("PPSA2063", "cusa4") looks at them, and only at an ID's start (idMatch):
// "s", "2" or "2077" still means a name (Pre Release 5: digits alone matched inside unrelated IDs).
var idsOf = (game) => (game.searchIds ?? [game.id, game.titleId]).filter(Boolean).join(" ").toLowerCase();
var searchText = (game) => `${game.title} ${game.developer} ${game.publisher}`;
var TITLE_ID = /^(?:PPSA|CUSA)\d{5}$/i;
var ID_QUERY = /^(?:ppsa|cusa)\d{1,5}$/;
/** The lowercased ID to look for, when `query` is one or the start of one; else null. */
var idQuery = (query) => {
  const q = String(query ?? "").trim().toLowerCase();
  return ID_QUERY.test(q) ? q : null;
};
/** Whether one of a game's IDs (`ids`, the index's space-separated text) starts with `id` (idQuery's). */
var idMatch = (ids, id) => ` ${ids}`.includes(` ${id}`);
/** `list` with the games that have `query` as one of their title IDs first (both in their order); else `list`. */
function idFirst(list, query) {
  const id = String(query ?? "").trim().toUpperCase();
  if (!TITLE_ID.test(id)) return list;
  const has = (game) => (game.searchIds ?? [game.id, game.titleId]).some((value) => String(value).toUpperCase() === id);
  const first = list.filter(has);
  return first.length ? [...first, ...list.filter((game) => !has(game))] : list;
}

function createCatalogIndex(games) {
  const place = new Map();
  for (let i = 0; i < games.length; i++) if (!place.has(games[i])) place.set(games[i], i);
  let text = null, folded = null, ids = null;
  const groups = new Map(), values = new Map();
  return {
    games,
    size: games.length,
    place,
    /** Each game's "title developer publisher", lowercased (state/catalog.js filterGames). */
    get text() {
      return text ??= games.map((game) => searchText(game).toLowerCase());
    },
    /** The same folded (search/match.js searchGames). */
    get folded() {
      return folded ??= games.map((game) => fold(searchText(game)));
    },
    /** Cycle 2: each game's title IDs, lowercased, for an ID query (idQuery). */
    get ids() {
      return ids ??= games.map(idsOf);
    },
    /**
     * Sort `sort`'s groups ({ id, compare, valid? }) as a Map of game to number, or null when its `valid(game)` says a
     * game's inputs could make the compare no true order.
     */
    groups(sort) {
      if (groups.has(sort.id)) return groups.get(sort.id);
      let kept = null;
      if (!sort.valid || games.every(sort.valid)) {
        const sorted = [...games].sort(sort.compare);
        kept = new Map();
        let group = 0;
        for (let i = 0; i < sorted.length; i++) {
          if (i && sort.compare(sorted[i - 1], sorted[i]) !== 0) group++;
          if (!kept.has(sorted[i])) kept.set(sorted[i], group);
        }
      }
      groups.set(sort.id, kept);
      return kept;
    },
    /** Facet `key`'s values for each game, `valuesOf(game)` once and without repeats (state/catalog.js facetCounts). */
    values(key, valuesOf) {
      let kept = values.get(key);
      if (!kept) values.set(key, kept = games.map((game) => [...new Set(valuesOf(game) ?? [])]));
      return kept;
    }
  };
}

/** The index of `games`, made once while the list is the same object of the same length. */
function catalogIndex(games) {
  let index = indexes.get(games);
  if (!index || index.size !== games.length) indexes.set(games, index = createCatalogIndex(games));
  return index;
}

/**
 * `list` sorted by `sort` ({ id, compare, valid? }) with the catalog's kept order, or null when that cannot be done
 * (the sort is not kept, or a game in `list` is not the catalog's): the caller sorts with the compare.
 */
function sortByIndex(list, sort, index) {
  const groups = index.groups(sort);
  if (!groups) return null;
  const keyed = new Array(list.length);
  for (let i = 0; i < list.length; i++) {
    const group = groups.get(list[i]);
    if (group === void 0) return null;
    keyed[i] = { game: list[i], group, i };
  }
  keyed.sort((a, b) => a.group - b.group || a.i - b.i);
  return keyed.map((entry) => entry.game);
}

export { catalogIndex, createCatalogIndex, fold, idFirst, idMatch, idQuery, sortByIndex };
