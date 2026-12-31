// ../pub-game-store/native/state/catalog.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: hosts this build no longer downloads from are left out of each game's hosts and the host
// filter (none now: Vikingfile and AkiraBox are back, their file links captured from the browser).
// MODIFIED: games from catalog feeds (state/feeds.js) are merged in before anything is derived.
// MODIFIED: bundledIndex keeps the bundled titles' ids and direct flags for the live game counter.
// MODIFIED: each game carries `formats`, the kinds of download it has (state/formats.js), for the Format filter:
// the bundled games' from data/formats.js, a feed's releases sorted when the feeds load.
// MODIFIED (0.5.1): each game carries its PlayStation Store star rating, `stars` and `ratingCount` (the live
// catalog's when it has one, else data/ratings.js), and the rating sort and Top Rated go by ratingScore.
// MODIFIED (1.0): the catalog's own edits (state/catalog-edits.js, made with the PC Catalog app) apply last: games and
// links they hide are left out, their games and links come first, their changes go over each game's details and page.

import { features, games, twins } from '../data/catalog.js';
import { formats as bundledFormats } from '../data/formats.js';
import { formatDate2, t } from '../i18n/core.js';
import { createPageCache } from './page-cache.js';
import { feedRatings, loadEdits, loadFeedGames, loadMeta } from './feeds.js';
import { applyMeta, withShotCopies } from './catalog-meta.js';
import { applyChange, hiddenRelease, withoutHidden } from './catalog-edits.js';
import { sourceKind } from './download-sources.js';
import { ratings as bundledRatings } from '../data/ratings.js';
import { createReleaseCache } from './release-cache.js';
import { readJlx } from './jlx.js';
import { KINDS, gameFormats } from './formats.js';
import { catalogIndex, idMatch, idQuery, sortByIndex } from './catalog-index.js';
import { firmware as bundledFirmware } from '../data/firmware.js';
import { bothFirmware, consoleFirmware, gameFirmware, runsOnFirmware } from './firmware.js';
import { deviceFacts } from './device.js';
import { FileSystem, Image } from '@ps5-react/core';
import { PS4 } from './ps4.js';

  var COVER_WIDTH = 440;
  var coverSize = (url) => url.startsWith("https://image.api.playstation.com/") ? url.replace(/([?&]w=)\d+/, `$1${COVER_WIDTH}`) : url;
  // 0.5.7: the bundled release files are JLX1 (state/jlx.js).
  // 1.0: the edits' hidden links leave the list once its sets are grouped (a set goes when any part is hidden).
  var releaseCache = createReleaseCache((path) => readJlx(FileSystem.readFile(`/app0/${path}`)), (release) => hiddenRelease(edits, release));
  var pageCache = createPageCache((path) => FileSystem.readFile(`/app0/${path}`));
  var NO_PAGE = { about: [], shots: [], summary: "" };
  var SYNONYMS = {
    "Role Playing Game (RPG)": "RPG",
    "Role Playing Games": "RPG",
    "Role-playing": "RPG",
    Simulator: "Simulation",
    "Driving/Racing": "Racing"
  };
  var dataFile = (dir2, id) => `data/${dir2}/${encodeURIComponent(id)}.json`;
  var pageOf = (game) => {
    try {
      return pageCache(dataFile("pages", game.id));
    } catch {
      return NO_PAGE;
    }
  };
  // 1.0: the edits' page text first (state/catalog-edits.js applyChange), then the game's own.
  var edited = (game, key, own) => game.pageEdit?.[key] ?? own();
  var shotLists = /* @__PURE__ */ new WeakMap();
  var shotsOf = (game, shots) => {
    if (!game.shotCopies || !Array.isArray(shots)) return shots;
    let kept = shotLists.get(shots);
    if (!kept) shotLists.set(shots, kept = withShotCopies(game, shots));
    return kept;
  };
  var Entry = {
    get releases() {
      try {
        return releaseCache(dataFile("releases", this.id), feedReleases.get(this.id));
      } catch {
        return [];
      }
    },
    get about() {
      return edited(this, "about", () => pageOf(this).about);
    },
    // 1.0.1: a screenshot only Sony serves shows the builder's copy (state/catalog-meta.js); worked out once a page.
    get shots() {
      return shotsOf(this, pageOf(this).shots);
    },
    get shortDescription() {
      return edited(this, "summary", () => pageOf(this).summary || this.metaSummary || "");
    },
    get titleId() {
      return this.id;
    }
  };
  // A game only a feed lists: its page comes from the feed, its releases from the feed alone.
  var FeedEntry = Object.create(Entry, {
    about: { get() {
      return edited(this, "about", () => this.feedPage.about);
    } },
    shots: { get() {
      return shotsOf(this, this.feedPage.shots);
    } },
    shortDescription: { get() {
      return edited(this, "summary", () => this.feedPage.summary || this.metaSummary || "");
    } }
  });
  // Feed releases join the catalog game they name (the same id); a game the catalog lacks is listed with
  // the feed's details. Two feeds naming one new game add up on the first one's entry.
  var feedReleases = /* @__PURE__ */ new Map();
  // The PS4 lists its own games only: every PS4 edition, a game the PS5 lists under its PS5 edition too, and no
  // PS5 edition at all (state/ps4.js).
  if (PS4) {
    const own = [...games, ...twins].filter((game) => game.platform === "ps4");
    games.splice(0, games.length, ...own);
    twins.splice(0, twins.length);
  }
  // 1.0: the catalog's edits, read once (state/feeds.js loadEdits): the games they hide go before anything else.
  var edits = loadEdits();
  // 1.0: the games the maker pins to Discover (browse/featured.js, browse/Lanes.jsx).
  var pins = edits.pins ?? { carousel: [], featured: [], new: [] };
  if (edits.hiddenGames.size) {
    const kept = (list2) => list2.filter((game) => !edits.hiddenGames.has(game.id));
    games.splice(0, games.length, ...kept(games));
    twins.splice(0, twins.length, ...kept(twins));
  }
  // The bundled titles as [id, direct] pairs, taken before any feed is merged in: the live game counter
  // (state/library-count.js) adds the feeds' own lists to these.
  var bundledIndex = games.map((game) => [game.id, game.direct ? 1 : 0]);
  var catalogIds = new Map([...games, ...twins].map((game) => [game.id, game]));
  // 1.0: the edits' games first, so a game they add has their details when a feed lists it too.
  for (const { game: feedGame, page, releases: listed2 } of [...edits.games, ...loadFeedGames()]) {
    if (PS4 && feedGame.platform !== "ps4") continue;
    if (edits.hiddenGames.has(feedGame.id)) continue;
    // (the hidden ones are left out by the release cache, once sets are grouped; a game only a feed lists with every
    // link hidden is not listed)
    if (!withoutHidden(edits, listed2).length && !catalogIds.has(feedGame.id)) continue;
    const releases = listed2;
    feedReleases.set(feedGame.id, [...feedReleases.get(feedGame.id) ?? [], ...releases]);
    const known = catalogIds.get(feedGame.id);
    if (known) {
      known.providers = [.../* @__PURE__ */ new Set([...known.providers ?? [], ...feedGame.providers])];
      if (feedGame.direct) known.direct = true;
    } else {
      const entry = { ...feedGame, feedPage: page };
      games.push(entry);
      catalogIds.set(feedGame.id, entry);
    }
  }
  var entries = [...games, ...twins];
  var _a;
  // 1.0: the details the catalog lacks (state/catalog-meta.js) fill each game first; the edits correct after them.
  var meta = PS4 ? null : loadMeta();
  for (const game of entries) {
    if (meta) applyMeta(game, meta.games.get(game.id));
    applyChange(game, edits.changes.get(game.id));
    Object.setPrototypeOf(game, game.feedPage ? FeedEntry : Entry);
    game.genres = [...new Set(game.genres.flatMap((genre) => genre.split(" / ")).map((genre) => SYNONYMS[genre] ?? genre))];
    (_a = game.art).cover && (_a.cover = coverSize(game.art.cover));
    if (game.art.coverFallbacks) game.art.coverFallbacks = game.art.coverFallbacks.map(coverSize);
  }
  for (const game of entries) {
    const bundled = bundledFormats[game.id]?.split(" ") ?? [];
    const fed = feedReleases.get(game.id);
    const fromFeed = fed?.length ? gameFormats(fed, game.platform) : [];
    game.formats = fromFeed.length ? KINDS.filter((kind) => bundled.includes(kind) || fromFeed.includes(kind)) : bundled;
    // 1.0.2: the lowest firmware its files name (state/firmware.js), for "Runs on my firmware": a bundled game's from
    // data/firmware.js (one it does not list is not known), a feed's files added; null when not known.
    game.needsFirmware = bothFirmware(game.feedPage ? void 0 : bundledFirmware[game.id] ?? null, fed?.length ? gameFirmware(fed) : void 0) ?? null;
    // 1.0: a game whose links the edits hide or add to: its kinds, hosts and "direct download" from what it lists now.
    if (edits.touched.has(game.id)) {
      const releases = game.releases;
      game.formats = gameFormats(releases, game.platform);
      game.needsFirmware = gameFirmware(releases) ?? null;
      const first = (release) => release.parts?.[0]?.sources[0] ?? release;
      game.providers = [...new Set(releases.map((release) => String(first(release).provider || "").toLowerCase().replace(/^www\./, "").replace(/\.[a-z]+$/, "")).filter(Boolean))];
      game.direct = releases.some((release) => {
        try {
          return !release.unavailableReason && sourceKind(first(release)) === "direct";
        } catch {
          return false;
        }
      });
    }
    // The PS4 installs packages; the disk images and folders are the PS5's ShadowMount's.
    if (PS4) game.formats = game.formats.filter((kind) => kind === "fpkg");
  }
  var editionsByWork = /* @__PURE__ */ new Map();
  for (const game of entries) if (game.work) editionsByWork.set(game.work, [...editionsByWork.get(game.work) ?? [], game]);
  for (const game of entries) {
    const pair = feedRatings[game.id] ?? bundledRatings[game.id];
    if (pair) [game.stars, game.ratingCount] = pair;
  }
  // An edition the store has no rating for takes its work's best-known one (the PS4 and PS5 versions of a game).
  for (const game of entries) {
    if (game.ratingCount || !game.work) continue;
    const rated = (editionsByWork.get(game.work) ?? []).filter((edition2) => edition2.ratingCount).sort((a, b) => b.ratingCount - a.ratingCount)[0];
    if (rated) [game.stars, game.ratingCount] = [rated.stars, rated.ratingCount];
  }
  var listed = new Set(games);
  for (const game of entries) game.platforms = [...new Set(editionsOf(game).map((edition2) => edition2.platform))].sort();
  // Cycle 2: every title ID a search finds the game by, its editions' too (state/catalog-index.js).
  for (const game of entries) game.searchIds = [...new Set(editionsOf(game).flatMap((edition2) => [edition2.id, edition2.titleId]).concat(game.id, game.titleId).filter(Boolean))];
  function editionsOf(game) {
    return [...editionsByWork.get(game.work) ?? [game]].sort((a, b) => b.platform.localeCompare(a.platform) || Number(listed.has(b)) - Number(listed.has(a)) || a.titleId.localeCompare(b.titleId));
  }
  var genres = [...new Set(games.flatMap((game) => game.genres))].sort();
  var byId = new Map(entries.map((game) => [game.id, game]));
  var getGame = (id) => byId.get(id);
  function listedId(id) {
    const game = byId.get(id);
    if (!game || listed.has(game)) return id;
    return editionsOf(game).find((edition2) => listed.has(edition2) && edition2.platform === game.platform)?.id ?? id;
  }
  function warmCovers() {
    Image.warm(sortGames(games, "relevance").filter((game) => game.art.cover).map((game) => game.art.cover));
  }
  // 1.0.2: `valid(game)`: the game's inputs keep the compare a true order, so the catalog's order under it can be kept
  // once (state/catalog-index.js) and every list sorted by it.
  var SORTS = [
    // Most popular puts the games Archive.org serves first: the app downloads them fastest.
    { id: "relevance", compare: (a, b) => fromArchive(b) - fromArchive(a) || b.recommendations - a.recommendations, valid: (game) => Number.isFinite(game.recommendations) },
    { id: "newest", compare: (a, b) => b.releaseDate.localeCompare(a.releaseDate), valid: (game) => typeof game.releaseDate === "string" },
    { id: "rating", compare: (a, b) => ratingScore(b) - ratingScore(a) || (b.metacritic ?? 0) - (a.metacritic ?? 0), valid: (game) => Number.isFinite(ratingScore(game)) && Number.isFinite(game.metacritic ?? 0) },
    { id: "size", compare: (a, b) => (b.sizeGb ?? 0) - (a.sizeGb ?? 0), valid: (game) => Number.isFinite(game.sizeGb ?? 0) },
    { id: "title", compare: (a, b) => a.title.localeCompare(b.title), valid: (game) => typeof game.title === "string" }
  ];
  // A game's store rating weighed by how many rated it: the average pulled toward RATING_PRIOR stars by
  // RATING_WEIGHT imagined ratings, so 4.9 stars from 40 people ranks under 4.8 from 70 000. 0 when unrated.
  var RATING_PRIOR = 3.5, RATING_WEIGHT = 500;
  // The fewest ratings a game needs to stand in Top Rated.
  var TOP_RATED_MIN = 200;
  var ratingScore = (game) => game.ratingCount ? (game.stars * game.ratingCount + RATING_PRIOR * RATING_WEIGHT) / (game.ratingCount + RATING_WEIGHT) : 0;
  // One card a game, the first of each in `list`'s order: the PS4 and PS5 editions of a work, and the regions of
  // one store page (they share its rating exactly; a rating from TOP_RATED_MIN people is never shared by chance).
  // The Browse rows and the catalog grid show a game once; its page offers the other editions.
  // A title as editions share it: no ™/®, no platform word, letters and digits only.
  var plainTitle = (title) => title.toLowerCase().replace(/[™®©]/g, "").replace(/\b(?:ps[45]|playstation ?[45])\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  // 0.5.3: each game's keys are worked out once (its work, rating and title stay the same while the app runs):
  // oneEach goes over the whole catalog at every section change.
  var editionKeys = /* @__PURE__ */ new WeakMap();
  function keysOf(game) {
    let keys = editionKeys.get(game);
    // The same name and the same stars is one game too (eFootball's editions, rated a person apart).
    if (!keys) editionKeys.set(game, keys = [...game.work ? [`work:${game.work}`] : [], ...game.ratingCount >= TOP_RATED_MIN ? [`rated:${game.stars}/${game.ratingCount}`, `named:${plainTitle(game.title)}/${game.stars}`] : []]);
    return keys;
  }
  // 0.5.3: `list` less the games in `shown` and every other edition of them: Discover's rows each show games the rows
  // above them do not (Featured, Ready and Popular now opened with the same eight).
  function otherThan(list, shown) {
    const own = new Set(shown);
    const taken = new Set();
    for (const game of shown) for (const key of keysOf(game)) taken.add(key);
    return list.filter((game) => !own.has(game) && !keysOf(game).some((key) => taken.has(key)));
  }
  function oneEach(list) {
    const seen = /* @__PURE__ */ new Set();
    return list.filter((game) => {
      const keys = keysOf(game);
      if (keys.some((key) => seen.has(key))) return false;
      for (const key of keys) seen.add(key);
      return true;
    });
  }
  var topRated = (list) => oneEach(sortGames(list.filter((game) => game.ratingCount >= TOP_RATED_MIN), "rating"));
  var sortLabel = (id) => t(`sort.${id}`);
  // 1.0.2: by the catalog's order under the sort, kept once (state/catalog-index.js), the same list a sort with the compare
  // gives; with the compare itself when that order is not kept or the list holds a game the catalog does not.
  function sortGames(list, id) {
    const sort = SORTS.find((candidate) => candidate.id === id);
    return sortByIndex(list, sort, catalogIndex(games)) ?? [...list].sort(sort.compare);
  }
  var fromArchive = (game) => Boolean(game.providers?.includes("archive.org"));
  var HOST_NAMES = {
    "overdrive cdn": "Overdrive CDN",
    "archive.org": "Archive.org",
    "1fichier": "1fichier",
    "pippo26442999.github": "Pippo mirror",
    datanodes: "DataNodes",
    mediafire: "MediaFire",
    filekeeper: "FileKeeper",
    datavaults: "DataVaults",
    spectrum: "Spectrum",
    buzzheavier: "Buzzheavier",
    gofile: "Gofile",
    rapidgator: "Rapidgator",
    filecrypt: "Filecrypt",
    fileditchfiles: "FileDitch",
    ranoz: "Ranoz",
    transfer: "Transfer.it"
  };
  var MIN_HOST_GAMES = 20;
  var MIN_KIND_GAMES = 5;
  var hostCounts = /* @__PURE__ */ new Map();
  for (const game of games) for (const host2 of game.providers ?? []) hostCounts.set(host2, (hostCounts.get(host2) ?? 0) + 1);
  function slug(value) {
    const words = value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return words.map((word, i) => i ? word[0].toUpperCase() + word.slice(1) : word).join("");
  }
  var CDN_HOST = "overdrive cdn";
  var hosts = [...hostCounts].filter(([host2, count]) => count >= MIN_HOST_GAMES || host2 === CDN_HOST).sort((a, b) => (b[0] === CDN_HOST) - (a[0] === CDN_HOST) || b[1] - a[1]).map(([host2]) => ({ value: host2, name: HOST_NAMES[host2] ?? host2 }));
  var onCdn = (game) => Boolean(game.providers?.includes(CDN_HOST));
  var SIZES = [
    { value: "small", label: "filters.size.small", test: (gb) => gb < 10 },
    { value: "medium", label: "filters.size.medium", test: (gb) => gb >= 10 && gb <= 50 },
    { value: "large", label: "filters.size.large", test: (gb) => gb > 50 }
  ];
  var named = (values, namespace) => values.map((value) => ({ value, label: `${namespace}.${slug(value)}`, name: value }));
  var byGames = (values, has) => {
    const counts = new Map(values.map((value) => [value, games.filter((game) => has(game, value)).length]));
    return [...values].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
  };
  var RELEASES = [
    { value: "recent", label: "filters.release.recent", test: (year) => year >= 2024 },
    { value: "current", label: "filters.release.current", test: (year) => year >= 2020 && year <= 2023 },
    { value: "older", label: "filters.release.older", test: (year) => year < 2020 }
  ];
  var FACETS = [
    {
      key: "platform",
      any: true,
      options: [{ value: "ps5", name: "PS5" }, { value: "ps4", name: "PS4" }],
      has: (game, value) => game.platform === value,
      valuesOf: (game) => [game.platform]
    },
    // What kind of download a game has. Only the kinds at least MIN_KIND_GAMES games have are offered. (1.0: the
    // firmware "ready" choice is gone: every kind runs.)
    {
      key: "format",
      any: true,
      options: KINDS.filter((kind) => games.filter((game) => game.formats.includes(kind)).length >= MIN_KIND_GAMES).map((kind) => ({ value: kind, label: `release.type.${kind}`, name: kind })),
      has: (game, value) => game.formats.includes(value),
      valuesOf: (game) => game.formats
    },
    // A source the app downloads by itself, with no CAPTCHA page to pass in a browser.
    { key: "access", options: [{ value: "direct", label: "filters.access.direct" }], has: (game) => Boolean(game.direct), valuesOf: (game) => game.direct ? ["direct"] : [] },
    // 1.0.2: the games whose files need no newer firmware than the console's (runsHere); off until picked.
    { key: "firmware", options: [{ value: "runs", label: "filters.firmware.runs" }], has: (game) => runsHere(game) },
    {
      key: "genre",
      options: named(byGames(genres, (game, genre) => game.genres.includes(genre)), "genre"),
      has: (game, value) => game.genres.includes(value),
      valuesOf: (game) => game.genres
    },
    { key: "feature", options: named(features, "feature"), has: (game, value) => game.features.includes(value), valuesOf: (game) => game.features },
    {
      key: "release",
      any: true,
      options: RELEASES,
      has: (game, value) => game.year != null && RELEASES.find((release) => release.value === value).test(game.year),
      valuesOf: (game) => game.year != null ? RELEASES.filter((release) => release.test(game.year)).map((release) => release.value) : []
    },
    {
      key: "size",
      any: true,
      options: SIZES,
      has: (game, value) => game.sizeGb != null && SIZES.find((size) => size.value === value).test(game.sizeGb),
      valuesOf: (game) => game.sizeGb != null ? SIZES.filter((size) => size.test(game.sizeGb)).map((size) => size.value) : []
    },
    { key: "provider", any: true, options: hosts, has: (game, value) => game.providers?.includes(value), valuesOf: (game) => game.providers }
  ];
  // 1.0.2: whether `game` runs on firmware `here` ([major, minor]; the console's by default) by what its files' labels
  // need, as the game page tells it (state/firmware.js runsOnFirmware). A game whose need is not known runs.
  var hereText, hereFirmware = null;
  function firmwareHere() {
    const text = deviceFacts().firmware;
    if (text !== hereText) [hereText, hereFirmware] = [text, consoleFirmware(text)];
    return hereFirmware;
  }
  var runsHere = (game, here = firmwareHere()) => runsOnFirmware(game.needsFirmware, here);
  var facetTitle = (key) => t(`filters.facet.${key}`);
  function optionLabel(option) {
    if (!option.label) return option.name;
    const text = t(option.label);
    return text === option.label ? option.name : text;
  }
  var facetLabel = (key, value) => {
    const option = FACETS.find((facet) => facet.key === key).options.find((candidate) => candidate.value === value);
    return option ? optionLabel(option) : value;
  };
  var genreLabel = (genre) => optionLabel({ label: `genre.${slug(genre)}`, name: genre });
  var featureLabel = (feature) => optionLabel({ label: `feature.${slug(feature)}`, name: feature });
  var NO_FILTERS = { ...Object.fromEntries(FACETS.map((facet) => [facet.key, []])), wishlist: false };
  var activeCount = (filters) => FACETS.reduce((sum, facet) => sum + (filters[facet.key]?.length ?? 0), Number(filters.wishlist));
  var toggleValue = (list, value) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  var passes = (game, facet, picked) => !picked?.length || (facet.any ? picked.some((value) => facet.has(game, value)) : picked.every((value) => facet.has(game, value)));
  // The filter sheet asks for every facet's counts on each draw, and the facets that are not "any" share one
  // pool: each pool (and each facet's counts) is kept while the filters, query and wishlist are the same
  // objects the store handed out last time.
  var pools = /* @__PURE__ */ new Map();
  var countsKept = /* @__PURE__ */ new Map();
  var sameInputs = (kept, { filters, query, wishlist }) => kept && kept.filters === filters && kept.query === query && kept.wishlist === wishlist;
  function matching(state, skip) {
    const key = skip?.key ?? "";
    const kept = pools.get(key);
    if (sameInputs(kept, state)) return kept.result;
    const { filters, query, wishlist } = state;
    const q = query.trim().toLowerCase();
    // What a search matches against, lowercased once per catalog (state/catalog-index.js), not on every keystroke.
    const texts = q ? catalogIndex(games).text : null;
    // Cycle 2: an ID query matches the start of the games' title IDs too.
    const id = idQuery(q), ids = id ? catalogIndex(games).ids : null;
    const result = games.filter((game, i) => (!q || texts[i].includes(q) || id && idMatch(ids[i], id)) && FACETS.every((facet) => facet === skip || passes(game, facet, filters[facet.key])) && (!filters.wishlist || wishlist.includes(game.id)));
    pools.set(key, { filters, query, wishlist, result });
    return result;
  }
  var filterGames = (state) => matching(state);
  // 1.0.2: a facet's counts in one pass over the pool, by each game's values kept once per catalog (`valuesOf`, the values
  // `has` says yes to), not a pass for every option.
  function countValues(pool, facet) {
    const index = catalogIndex(games), values = index.values(facet.key, facet.valuesOf);
    const counts = new Map(facet.options.map(({ value }) => [value, 0]));
    for (const game of pool) {
      const at = index.place.get(game);
      if (at === void 0) return Object.fromEntries(facet.options.map(({ value }) => [value, pool.filter((item) => facet.has(item, value)).length]));
      for (const value of values[at]) if (counts.has(value)) counts.set(value, counts.get(value) + 1);
    }
    return Object.fromEntries(counts);
  }
  function facetCounts(state, facet) {
    const kept = countsKept.get(facet.key);
    if (sameInputs(kept, state)) return kept.result;
    const pool = matching(state, facet.any ? facet : void 0);
    const result = facet.valuesOf ? countValues(pool, facet) : Object.fromEntries(facet.options.map(({ value }) => [value, pool.filter((game) => facet.has(game, value)).length]));
    countsKept.set(facet.key, { filters: state.filters, query: state.query, wishlist: state.wishlist, result });
    return result;
  }
  var summaryOf = (game) => game.about.find((text) => text.length > 80 && text !== text.toUpperCase()) ?? game.shortDescription;
  // The games sharing the most genres with `game`, then the most recommended; ties keep catalog order. One
  // pass that keeps only the best `limit` (the whole catalog was sorted with the shared count worked out in
  // the comparator), remembered per game: the list is complete once this module has loaded, and the game
  // page asks on every render.
  var relatedCache = /* @__PURE__ */ new Map();
  function relatedGames(game, limit = 6) {
    const key = `${game.id}\n${limit}`;
    const known = relatedCache.get(key);
    if (known) return known;
    const mine = new Set(game.genres);
    const best = [];
    for (const other of games) {
      if (other.id === game.id) continue;
      let shared = 0;
      for (const genre of other.genres) if (mine.has(genre)) shared++;
      if (!shared) continue;
      const after = (entry) => entry.shared > shared || entry.shared === shared && entry.game.recommendations >= other.recommendations;
      let at = best.length;
      while (at > 0 && !after(best[at - 1])) at--;
      if (at < limit) {
        best.splice(at, 0, { game: other, shared });
        if (best.length > limit) best.pop();
      }
    }
    const result = best.map((entry) => entry.game);
    if (relatedCache.size >= 32) relatedCache.delete(relatedCache.keys().next().value);
    relatedCache.set(key, result);
    return result;
  }
  var formatDate3 = (iso) => iso ? formatDate2(iso) : "\u2014";

export { CDN_HOST, FACETS, NO_FILTERS, SORTS, activeCount, bundledIndex, editionsOf, facetCounts, facetLabel, facetTitle, featureLabel, filterGames, formatDate3, fromArchive, genreLabel, genres, getGame, listedId, onCdn, oneEach, optionLabel, otherThan, pins, ratingScore, relatedGames, runsHere, sortGames, sortLabel, summaryOf, toggleValue, topRated, warmCovers };
