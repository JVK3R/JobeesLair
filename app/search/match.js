// ../pub-game-store/native/search/match.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): the folded texts come from the catalog's index (state/catalog-index.js), made once per catalog.

import { games } from '../data/catalog.js';
import { catalogIndex, fold, idMatch, idQuery } from '../state/catalog-index.js';

  function searchGames(query) {
    const needle = fold(query.trim());
    if (!needle) return games;
    const haystacks = catalogIndex(games).folded;
    // Cycle 2: an ID query ("PPSA20635", "cusa4") matches the start of title IDs too.
    const id = idQuery(query), ids = id ? catalogIndex(games).ids : null;
    return games.filter((_, i) => haystacks[i].includes(needle) || id && idMatch(ids[i], id));
  }

export { searchGames };
