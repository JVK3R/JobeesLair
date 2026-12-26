// 1.0: the catalog's own edits, made on the PC with the Jobee'sLair Catalog app (its PS5 side) and published as
// ps5/edits.jlx beside the live catalog (state/feeds.js reads and caches it; state/catalog.js applies it last). They sit on
// top of the bundled catalog and the live catalog, so a rebuild of the live catalog never undoes them.
//
//   { "version": 1, "name": "…",
//     "games":  [ feed games (state/feed-format.js): a game the catalog lacks, or more links for one it has ],
//     "hide":   { "games": ["PPSA01234", …], "links": ["https://…", …], "from": ["PPSA01234", …] },
//     "change": { "PPSA01234": { "title", "developer", "publisher", "releaseDate", "genres", "sizeGb",
//                                "cover", "hero", "summary", "about" }, … } }
//
// A hidden link is one the bundled or live catalog lists at that address (its url or its browserUrl); the edits' own
// links are never hidden by it, so a link can be put back with other details at the same address. A set in parts goes
// when any part is hidden. `hide.from` names the games whose links the edits hide or add to, so their "direct download"
// and kinds of download are worked out again from what is left.
// Pure: no console calls, so the PC app runs this same file to show what consoles will show.

import { parseFeed, stableKey } from './feed-format.js';
import { liveAddress } from './release-cache.js';

  // The edits' identity, as LIVE_FEED is the live catalog's: their links' ids (and the downloads started from them)
  // come from it, wherever the file is fetched from.
  var EDITS_FEED = "https://raw.githubusercontent.com/JVK3R/JobeesLair-Lists/main/ps5/edits.jlx";
  var EDITS_PATH = "ps5/edits.jlx";
  var EDITS_KEY = stableKey(EDITS_FEED);
  // The start of every id parseFeed gives the edits' own links.
  var OWN_PREFIX = `feed-${EDITS_KEY}-`;
  var TITLE_ID = /^(?:CUSA|PPSA)\d{5}$/;
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  var MAX_HIDDEN = 2e4, MAX_CHANGES = 5e3;
  var text = (value, max) => typeof value === "string" ? value.replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, max) : "";
  var httpURL = (value) => typeof value === "string" && /^https?:\/\/[^\s]+$/i.test(value) && value.length <= 8192 ? value : "";
  var list = (value, max, map) => Array.isArray(value) ? value.slice(0, max).map(map).filter((item) => item != null && item !== "") : [];
  // 1.0: games the maker pins to Discover: the carousel (up to 5 shown), the Featured row and New this week, in order.
  var NO_PINS = Object.freeze({ carousel: [], featured: [], new: [] });
  var EMPTY = Object.freeze({ games: [], hiddenGames: new Set(), hiddenLinks: new Set(), touched: new Set(), changes: new Map(), pins: NO_PINS, name: "" });

  // One game's changes, field by field: anything malformed is left out.
  function changeOf(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    const title = text(raw.title, 200);
    if (title) out.title = title;
    for (const key of ["developer", "publisher"]) {
      const value = text(raw[key], 120);
      if (value) out[key] = value;
    }
    if (typeof raw.releaseDate === "string" && DATE.test(raw.releaseDate)) out.releaseDate = raw.releaseDate;
    const genres = list(raw.genres, 8, (genre) => text(genre, 40));
    if (genres.length) out.genres = genres;
    if (typeof raw.sizeGb === "number" && Number.isFinite(raw.sizeGb) && raw.sizeGb > 0 && raw.sizeGb <= 4096) out.sizeGb = Math.round(raw.sizeGb * 100) / 100;
    for (const key of ["cover", "hero"]) {
      const value = httpURL(raw[key]);
      if (value) out[key] = value;
    }
    const summary = text(raw.summary, 600);
    if (summary) out.summary = summary;
    const about = list(raw.about, 20, (paragraph) => text(paragraph, 4e3));
    if (about.length) out.about = about;
    return Object.keys(out).length ? out : null;
  }

  // The edits document, checked: { games (parseFeed's), hiddenGames, hiddenLinks, changes, name }. Anything malformed is
  // dropped piece by piece; a document that is not edits at all reads as no edits.
  function parseEdits(document2) {
    if (!document2 || typeof document2 !== "object" || document2.version !== 1) return EMPTY;
    let games = [];
    if (Array.isArray(document2.games) && document2.games.length) {
      try {
        games = parseFeed({ version: 1, name: "edits", games: document2.games }, EDITS_FEED).games;
      } catch {
        games = [];
      }
    }
    const hide = document2.hide && typeof document2.hide === "object" ? document2.hide : {};
    const titleId = (id) => {
      const value = typeof id === "string" ? id.trim().toUpperCase() : "";
      return TITLE_ID.test(value) ? value : null;
    };
    const hiddenGames = new Set(list(hide.games, MAX_HIDDEN, titleId));
    // (a link on a host's dead domain is kept at its live address, so it matches however a catalog writes it)
    const hiddenLinks = new Set(list(hide.links, MAX_HIDDEN, (url) => {
      const checked = typeof url === "string" ? httpURL(url.trim()) : null;
      return checked ? liveAddress(checked) : null;
    }));
    const touched = new Set(list(hide.from, MAX_HIDDEN, titleId));
    for (const item of games) touched.add(item.game.id);
    const changes = new Map();
    if (document2.change && typeof document2.change === "object" && !Array.isArray(document2.change)) {
      for (const [id, raw] of Object.entries(document2.change).slice(0, MAX_CHANGES)) {
        const key = titleId(id);
        const change = key ? changeOf(raw) : null;
        if (change) changes.set(key, change);
      }
    }
    const pin = document2.pin && typeof document2.pin === "object" && !Array.isArray(document2.pin) ? document2.pin : {};
    const pinned = (value, max) => [...new Set(list(value, max, titleId))];
    const pins = { carousel: pinned(pin.carousel, 10), featured: pinned(pin.featured, 20), new: pinned(pin.new, 20) };
    return { games, hiddenGames, hiddenLinks, touched, changes, pins, name: text(document2.name, 80) };
  }

  // Whether a release the bundled or live catalog lists is one the edits hide. The edits' own never are.
  var isOwn = (release) => typeof release?.id === "string" && release.id.startsWith(OWN_PREFIX);
  function hiddenRelease(edits, release) {
    if (!edits.hiddenLinks.size || !release || isOwn(release)) return false;
    // (1.0: both sides at a host's live domain, so a hide matches whichever address either side was written with)
    return [release.url, release.browserUrl, release.listedUrl, release.listedBrowserUrl].some((url) => url && edits.hiddenLinks.has(liveAddress(url)));
  }
  var withoutHidden = (edits, releases) => edits.hiddenLinks.size ? releases.filter((release) => !hiddenRelease(edits, release)) : releases;

  // A catalog record with the edits' changes laid over it (in place): its details, its art, and its page (`pageEdit`,
  // read by the catalog's page getters before the bundled page or the feed's).
  function applyChange(game, change) {
    if (!change) return game;
    for (const key of ["title", "developer", "publisher", "genres", "sizeGb"]) if (change[key] !== void 0) game[key] = change[key];
    if (change.releaseDate) {
      game.releaseDate = change.releaseDate;
      game.year = Number(change.releaseDate.slice(0, 4));
    }
    if (change.cover || change.hero) {
      game.art = { ...game.art ?? {} };
      if (change.cover) {
        game.art.cover = change.cover;
        delete game.art.coverFallbacks;
      }
      if (change.hero) game.art.hero = change.hero;
    }
    if (change.summary || change.about) game.pageEdit = { summary: change.summary, about: change.about };
    return game;
  }

export { EDITS_FEED, EDITS_KEY, EDITS_PATH, EMPTY as NO_EDITS, NO_PINS, OWN_PREFIX, applyChange, hiddenRelease, isOwn, parseEdits, withoutHidden };
