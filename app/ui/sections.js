// The bar's tabs (Bar.jsx) and what L1 and R1 step through. 1.0.2: the PS4 app's: what were ten sections are six,
// Discover, Browse, Top rated, New releases and Favorites now shelves of Browse (browse/shelves.js), Downloads and Files
// the two parts of My PS5.

import { HOMEBREW_ONLY } from '../edition.js';

  var TABS = HOMEBREW_ONLY ? ["homebrew", "settings"] : ["search", "files", "browse", "homebrew", "downloads", "settings"];
  // The tab a screen (state/nav.jsx) belongs to; a game's page is Browse's.
  var TAB_OF = { browse: "browse", game: "browse", search: "search", files: "files", homebrew: "homebrew", "homebrew-app": "homebrew", downloads: "downloads", storage: "downloads", settings: "settings" };
  var tabOf = (screen) => TAB_OF[screen] ?? TABS[0];
  // The tab before or after `current`, or null at either end.
  function stepFrom(current, forward) {
    const at = TABS.indexOf(current);
    return TABS[forward ? at + 1 : at - 1] ?? null;
  }

export { TABS, stepFrom, tabOf };
