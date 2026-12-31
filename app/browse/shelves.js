// Jobee'sLair 1.0.2: Browse's shelves, one row at a time as on PS4 (L2 and R2 turn between them). Each list is worked out
// when its shelf is first shown and kept; the ones that follow the player (favorites, recently viewed, every game with
// its filters) are made by the page (BrowsePage.jsx) from what they are given.

import { games } from '../data/catalog.js';
import { filterGames, genreLabel, genres, getGame, listedId, oneEach, sortGames } from '../state/catalog.js';
import { idFirst } from '../state/catalog-index.js';
import { featured } from './featured.js';
import { DIRECT_ALL, FEATURED, NEW_ALL, TOP } from './lists.js';

var once = (make) => {
  let list = null;
  return () => list ??= make();
};
var FIXED = [
  { id: "featured", title: "browse.lane.featured", list: once(() => [...featured, ...FEATURED]) },
  { id: "week", title: "browse.lane.newWeek", list: once(() => NEW_ALL) },
  { id: "popular", title: "browse.popularNow", list: once(() => oneEach(games.filter((game) => game.ratingCount > 0).sort((a, b) => b.ratingCount - a.ratingCount || b.recommendations - a.recommendations)).slice(0, 200)) },
  { id: "top", title: "browse.lane.top", ranked: true, list: once(() => TOP) },
  { id: "newest", title: "nav.new", list: once(() => oneEach(sortGames(games.filter((game) => game.releaseDate), "newest")).slice(0, 300)) },
  { id: "direct", title: "filters.access.direct", list: once(() => oneEach(sortGames(DIRECT_ALL, "relevance"))) }
];
var GENRES = genres.map((genre) => ({ id: `genre:${genre}`, name: () => genreLabel(genre), list: once(() => oneEach(sortGames(games.filter((game) => game.genres.includes(genre)), "relevance"))) }));

// The order of every game, kept per sort while nothing is filtered: sorting the whole catalog is most of a frame.
var sorted = new Map();
function everyGame(store) {
  const plain = !store.query.trim() && !store.filters.wishlist && Object.values(store.filters).every((value) => !Array.isArray(value) || !value.length);
  if (!plain) {
    const found = idFirst(sortGames(filterGames(store), store.sort), store.query);
    return store.filters.platform?.length || store.query.trim() ? found : oneEach(found);
  }
  if (!sorted.has(store.sort)) sorted.set(store.sort, oneEach(sortGames(games, store.sort)));
  return sorted.get(store.sort);
}
var gamesOf = (ids) => [...new Set(ids.map(listedId))].map(getGame).filter(Boolean);

// Every shelf with something on it, in the order L2 and R2 turn through them.
function shelvesFor({ wishlist, recent, store }) {
  const favorites = gamesOf(wishlist), viewed = gamesOf(recent);
  return [
    ...FIXED,
    ...favorites.length ? [{ id: "favorites", title: "filters.favorites", list: () => favorites }] : [],
    ...viewed.length ? [{ id: "viewed", title: "browse.recentlyViewed", list: () => viewed }] : [],
    { id: "all", title: "nav.allGames", list: once(() => everyGame(store)) },
    ...GENRES
  ].filter((shelf) => shelf.id === "all" || shelf.id.startsWith("genre:") || shelf.list().length);
}

export { FIXED, everyGame, shelvesFor };
