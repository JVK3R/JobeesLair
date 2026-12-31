// The catalog's own rows, worked out once at launch (from Lanes.jsx, which drew them as Discover's lanes until 1.0.2).

import { games } from '../data/catalog.js';
import { fromArchive, oneEach, otherThan, pins, ratingScore, topRated } from '../state/catalog.js';
import { isoDate } from '../state/clock.js';
import { featured } from './featured.js';

  var byId = new Map(games.map((game) => [game.id, game]));
  var pinnedOf = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  // 1.0: the maker's pins first (catalog edits), then the rest.
  var PINNED_FEATURED = pinnedOf(pins.featured).filter((game) => game.art.hero);
  var FEATURED = oneEach([...otherThan(PINNED_FEATURED, featured), ...otherThan([...games].filter((game) => game.art.hero).sort((a, b) => fromArchive(b) - fromArchive(a) || b.recommendations - a.recommendations), [...featured, ...PINNED_FEATURED])]).slice(0, 40);
  var TOP = topRated(games).slice(0, 200);
  var WEEK_AGO = isoDate(Date.now() - 7 * 864e5);
  var PINNED_NEW = pinnedOf(pins.new);
  var NEW_ALL = oneEach([...PINNED_NEW, ...otherThan(games.filter((game) => game.addedAt && game.addedAt >= WEEK_AGO).sort((a, b) => b.addedAt.localeCompare(a.addedAt) || ratingScore(b) - ratingScore(a)), PINNED_NEW)]);
  var DIRECT_ALL = games.filter((game) => game.direct);

export { DIRECT_ALL, FEATURED, NEW_ALL, TOP };
