// Catalog feeds: JSON documents that add games, or sources for games the catalog has, from outside the
// bundled data. This module only validates and normalizes; state/feeds.js fetches and caches.
//
// A feed (see FEEDS.md at the repository root):
//   { "version": 1, "name": "…", "games": [ { "id": "PPSA01234", "title": "…", "releases": [ { "url": "https://…" } ] } ] }
// Everything else is optional. Anything malformed is dropped, field by field and game by game, never
// trusted: a feed only ever yields plain catalog records, the same shapes data/catalog.js and
// data/releases/*.json hold.

import { isMagnetLink, sourceKind, webURL } from './download-sources.js';

  // MAX_TOTAL_RELEASES bounds a whole feed: 1500 games × 64 releases would be ~96 000 records, far
  // more than the JS heap (64 MiB since ps5-react kJsMemoryLimit; 32 when this was written) holds beside the catalog; real feeds list a few per game.
  var MAX_GAMES = 1500, MAX_RELEASES = 64, MAX_TOTAL_RELEASES = 6e3, MAX_MIRRORS = 4;
  var FORMATS = /* @__PURE__ */ new Set(["pkg", "fpkg", "binary", "ffpfsc", "ffpfs", "ffpkg", "exfat", "rar", "7z", "zip"]);
  var TITLE_ID = /^(?:CUSA|PPSA)\d{5}$/;
  var DATE = /^\d{4}-\d{2}-\d{2}$/;
  // The hash, as steps: it yields after every `slice` characters and returns the key. A refreshed feed's
  // text is up to 2 MiB, which the console's interpreter takes about a second to walk: stableKeyAsync
  // gives the screen its frames in between.
  function* hashSteps(value, slice) {
    let first = 2166136261, second = 5381;
    for (let start = 0; start < value.length; start += slice) {
      const end = Math.min(start + slice, value.length);
      for (let index = start; index < end; index++) {
        const code = value.charCodeAt(index);
        first = Math.imul(first ^ code, 16777619);
        second = Math.imul(second, 33) ^ code;
      }
      if (end < value.length) yield;
    }
    return `${(first >>> 0).toString(16)}${(second >>> 0).toString(16)}`;
  }
  // Runs steps to the end at once, or (with `pause`) gives the screen a frame, awaiting `pause()`, whenever
  // they have run for FRAME_WORK_MS. 0.5.3: it paused at every step, and a step (32 KiB hashed, 40 games
  // checked) took the console 20 ms and more: the screen dropped a frame at each of them for over a second
  // after every launch, as the live catalog refreshed.
  var FRAME_WORK_MS = 6;
  function finish(steps) {
    for (; ; ) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  }
  async function finishPaced(steps, pause) {
    for (let since = Date.now(); ; ) {
      const step = steps.next();
      if (step.done) return step.value;
      if (Date.now() - since >= FRAME_WORK_MS) {
        await pause();
        since = Date.now();
      }
    }
  }
  var HASH_SLICE = 4 * 1024;
  var stableKey = (value) => finish(hashSteps(value, Infinity));
  var stableKeyAsync = (value, pause) => finishPaced(hashSteps(value, HASH_SLICE), pause);
  var text = (value, max = 200) => typeof value === "string" ? value.replace(/[\x00-\x1f\x7f]+/g, " ").trim().slice(0, max) : "";
  var count = (value, max) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
  function httpURL(value) {
    try {
      return typeof value === "string" ? webURL(value).url : null;
    } catch {
      return null;
    }
  }
  var list = (value, max, map) => Array.isArray(value) ? value.slice(0, max).map(map).filter((item) => item != null && item !== "") : [];
  // A host's catalog name, as data/catalog.js lists providers: archive.org whole, others without their TLD.
  function hostName(url) {
    const host2 = webURL(url).host.replace(/^www\./, "");
    return host2 === "archive.org" || host2.endsWith(".archive.org") ? "archive.org" : host2.replace(/\.[a-z]+$/, "");
  }
  // A magnet's display name (its dn parameter), for the file's name; "" when it has none.
  function magnetName(magnet) {
    const value = /[?&]dn=([^&]*)/i.exec(magnet)?.[1];
    try {
      return value ? decodeURIComponent(value.replace(/\+/g, " ")) : "";
    } catch {
      return "";
    }
  }
  function lastSegment(url) {
    const path = webURL(url).path.split(/[?#]/)[0];
    try {
      return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
    } catch {
      return "";
    }
  }
  var usableFilename = (name) => Boolean(name) && name.length <= 160 && !/[\/\\\x00-\x1f\x7f]/.test(name) && name !== "." && !name.includes("..");
  function release(raw, gameId, index, feedKey) {
    if (!raw || typeof raw !== "object") return null;
    // 0.5.1: a magnet link too (a torrent, downloaded through the gamer's debrid service).
    const magnet = typeof raw.url === "string" && isMagnetLink(raw.url.trim()) ? raw.url.trim() : null;
    const url = magnet ?? httpURL(raw.url);
    if (!url) return null;
    const browserUrl = magnet || raw.browserUrl == null ? null : httpURL(raw.browserUrl);
    const named = text(raw.filename, 160);
    const fromLink = magnet ? magnetName(magnet) : lastSegment(url);
    const given = usableFilename(named) ? named : usableFilename(fromLink) ? fromLink : `${gameId}-${index + 1}`;
    const extension = /\.([a-z0-9]+)$/i.exec(given)?.[1].toLowerCase();
    // 1.0: a file named without its kind's ending (a host's share code, as "1WsobI" from a Rootz link) gets it: the
    // console's installer takes a package only by a .pkg name, and the queue and Files read a file's kind by its name.
    const kind = FORMATS.has(raw.format) && raw.format !== "binary" ? raw.format : null;
    const same = extension === kind || /^f?pkg$/.test(extension) && /^f?pkg$/.test(kind);
    const ended = kind && !same && given.length + kind.length < 160 ? `${given}.${kind}` : given;
    // 1.0.1: a package whose name doesn't carry its title ID gets it in front ("PPSA38500-1WsobI.pkg"), as the console's
    // own packages are named. GTA VI's Rootz file, saved as 1WsobI.pkg, was refused (0x80b21104) on 1.0; renamed to start
    // with PPSA38500 it installed for some players, while others also had to free space, so the name is a likely cause,
    // not a proven one. A name with the content ID ("EP1004-PPSA38500_00-...") already has it.
    const titled = /^(PPSA|CUSA)\d{5}$/.test(gameId) && /\.f?pkg$/i.test(ended) && !ended.toUpperCase().includes(gameId) && ended.length + gameId.length < 160;
    const filename = titled ? `${gameId}-${ended}` : ended;
    const provider = text(raw.provider, 40) || (magnet ? "Torrent" : hostName(url));
    const label = text(raw.label) || provider;
    const record = {
      // From what the release is, not where it sits: the queue keeps it across launches and feed edits.
      id: `feed-${feedKey}-${gameId}-${stableKey(`${url} ${label}`)}`,
      format: FORMATS.has(raw.format) ? raw.format : FORMATS.has(extension) ? extension : "binary",
      filename,
      url,
      ...browserUrl ? { browserUrl } : {},
      requiresBrowser: raw.requiresBrowser === true,
      sizeBytes: Number.isSafeInteger(raw.sizeBytes) && raw.sizeBytes > 0 ? raw.sizeBytes : null,
      version: text(raw.version, 32),
      category: text(raw.category, 16) || "game",
      provider,
      source: "feed",
      flow: "feed",
      label,
      // Volumes of one set share a record (and a label but for "part N"); one per game unless the feed splits them.
      record: text(raw.record, 80) || `feed-${feedKey}-${gameId}`
    };
    const volume = text(raw.volume, 40);
    if (volume) record.volume = volume;
    const password = text(raw.archivePassword, 256);
    if (password) record.archivePassword = password;
    if (typeof raw.sha256 === "string" && /^[0-9a-f]{64}$/i.test(raw.sha256)) record.sha256 = raw.sha256.toLowerCase();
    return record;
  }
  function direct(record) {
    try {
      return sourceKind(record) === "direct";
    } catch {
      return false;
    }
  }
  function art(raw) {
    const out = {};
    const cover = httpURL(raw?.cover), hero = httpURL(raw?.hero);
    if (cover) out.cover = cover;
    if (hero) out.hero = hero;
    const fallbacks = list(raw?.coverFallbacks, 4, httpURL);
    if (fallbacks.length) out.coverFallbacks = fallbacks;
    if (typeof raw?.tint === "string" && /^#[0-9a-f]{6}$/i.test(raw.tint)) out.tint = raw.tint;
    return out;
  }
  // One feed game: its catalog record, its page (about, shots, summary) and its release records.
  function game(raw, feedKey) {
    if (!raw || typeof raw !== "object") return null;
    const id = text(raw.id, 9).toUpperCase();
    const title = text(raw.title);
    if (!TITLE_ID.test(id) || !title) return null;
    const releases = list(raw.releases, MAX_RELEASES, (item, index) => release(item, id, index, feedKey));
    if (!releases.length) return null;
    const releaseDate = typeof raw.releaseDate === "string" && DATE.test(raw.releaseDate) ? raw.releaseDate : "";
    const bytes = releases.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0);
    const record = {
      id,
      title,
      platform: raw.platform === "ps4" || raw.platform === "ps5" ? raw.platform : id.startsWith("PPSA") ? "ps5" : "ps4",
      providers: [...new Set(releases.map((item) => isMagnetLink(item.url) ? "torrent" : hostName(item.url)))],
      direct: releases.some(direct),
      developer: text(raw.developer, 120),
      publisher: text(raw.publisher, 120),
      releaseDate,
      genres: list(raw.genres, 8, (genre) => text(genre, 40)),
      features: list(raw.features, 12, (feature) => text(feature, 40)),
      recommendations: count(raw.recommendations, 1e9) ?? 0,
      art: art(raw.art)
    };
    if (releaseDate) record.year = Number(releaseDate.slice(0, 4));
    // 0.5.1: the day the feed first listed the game (the live catalog's "New this week").
    if (typeof raw.addedAt === "string" && DATE.test(raw.addedAt)) record.addedAt = raw.addedAt;
    const metacritic = count(raw.metacritic, 100);
    if (metacritic != null) record.metacritic = metacritic;
    const sizeGb = count(raw.sizeGb, 4096) ?? (bytes ? Math.round(bytes / 1e8) / 10 : null);
    if (sizeGb) record.sizeGb = sizeGb;
    const page = {
      about: list(raw.about, 20, (paragraph) => text(paragraph, 4e3)),
      shots: list(raw.shots, 12, httpURL),
      summary: text(raw.summary, 600)
    };
    return { game: record, page, releases };
  }
  // MODIFIED (0.5.1): the "Pegasus standard" catalogs (pegasus-dl.dev/catalogs/<name>.json) read as feeds too:
  //   { "name": "…", "packages": [ { "titleId", "title", "version", "category", "posterUrl", "originalPosterUrl",
  //     "description" (HTML), "downloadLinks": [ { "name": "Dump - VikingFile", "url", "details": { "buildKey", "hostLabel" } } ] } ] }
  // Each link is its own one-file release: the hosts of one build are alternatives, never parts of one set.
  var ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
  var plainText = (html) => typeof html === "string" ? html.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]) : "";
  var slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  var PART = /\s*\bpart\s*(\d{1,3})\s*$/i;
  function packageGame(item) {
    if (!item || typeof item !== "object" || !Array.isArray(item.downloadLinks)) return null;
    const version = text(item.version, 32);
    const lines = plainText(item.description).split("\n").map((line) => text(line, 4e3)).filter(Boolean);
    return {
      id: item.titleId,
      title: item.title,
      art: { cover: item.originalPosterUrl || item.posterUrl },
      summary: lines.slice(0, 2).join(" "),
      about: lines,
      releases: item.downloadLinks.map((link) => {
        const build = text(link?.details?.buildKey, 16).toLowerCase();
        const host2 = text(link?.details?.hostLabel, 40);
        const label = text(link?.name, 100) || [build, host2].filter(Boolean).join(" - ");
        const url = typeof link?.url === "string" ? link.url : "";
        // "EUR 12.xx Base - Akirabox part 2": the volumes of one set share a record; any other link is its own set.
        const part = PART.exec(label);
        return {
          url,
          // Hosts name files "file" or nothing: name the download after the game and the link.
          filename: `${slug(`${item.titleId}-${label}`).slice(0, 80)}-${stableKey(url).slice(0, 8)}`,
          label,
          ...part ? { volume: `part ${Number(part[1])}` } : {},
          ...host2 ? { provider: host2.toLowerCase() } : {},
          version,
          category: build === "dlc" ? "dlc" : "game",
          ...build === "fpkg" ? { format: "fpkg" } : {},
          requiresBrowser: true,
          record: part ? `pkg-${slug(`${item.titleId}-${build}`)}-${stableKey(label.replace(PART, ""))}` : `pkg-${slug(String(item.titleId))}-${stableKey(url)}`
        };
      })
    };
  }
  // A game listed more than once (another region, another build) is one game with all of its links.
  function fromPackages(document2) {
    const byId = /* @__PURE__ */ new Map();
    for (const item of document2.packages) {
      const game2 = packageGame(item);
      if (!game2) continue;
      const key = String(game2.id).toUpperCase();
      const known = byId.get(key);
      if (!known) byId.set(key, game2);
      else {
        // By address, and by part (record and label): the same "part 1" re-uploaded under a new address
        // would otherwise make a set with two part 1s.
        const urls = new Set(known.releases.map((release2) => release2.url));
        const parts = new Set(known.releases.map((release2) => `${release2.record}|${release2.label ?? ""}`));
        known.releases.push(...game2.releases.filter((release2) => !urls.has(release2.url) && !parts.has(`${release2.record}|${release2.label ?? ""}`)));
        if (!known.about.length) known.about = game2.about;
      }
    }
    return { version: 1, name: document2.name, games: [...byId.values()] };
  }
  // The feed at `url`, validated: its name, games, and how many entries were dropped. Throws when the
  // document is not a feed at all.
  // As steps, yielding after every `batch` games (parseFeedAsync paces them; parseFeed does not).
  function* feedSteps(document2, url, batch, consume = false, spanText = null) {
    if (document2 && typeof document2 === "object" && !Array.isArray(document2.games) && Array.isArray(document2.packages))
      document2 = fromPackages(document2);
    if (!document2 || typeof document2 !== "object" || document2.version !== 1 || !Array.isArray(document2.games))
      throw new Error("Not a catalog feed: expected version 1 with a games list.");
    const key = stableKey(url);
    const games2 = [];
    const seen = /* @__PURE__ */ new Set();
    // 0.5.8 (GitHub #17): with `consume`, each raw game is let go of as soon as it is read (its place in the document
    // emptied), so the document and the validated copy are never both whole in the 64 MiB heap: the live catalog (2 MB
    // of text) failed with "out of memory" on half the launches. Only for a caller that drops the document afterwards.
    const offered = document2.games;
    const total = Math.min(offered.length, MAX_GAMES);
    let releases = 0;
    let done = 0;
    for (let index = 0; index < total; index++) {
      if (releases >= MAX_TOTAL_RELEASES) break; // the rest count as skipped
      let raw = offered[index];
      if (consume) offered[index] = null;
      // 1.0 (feedTextSteps): a game still as its place in the feed's text, parsed only now, on its own.
      if (spanText !== null && Array.isArray(raw)) {
        try {
          raw = JSON.parse(spanText.slice(raw[0], raw[1]));
        } catch {
          raw = null;
        }
      }
      const item = game(raw, key);
      if (item && !seen.has(item.game.id)) {
        seen.add(item.game.id);
        item.releases = item.releases.slice(0, MAX_TOTAL_RELEASES - releases);
        releases += item.releases.length;
        games2.push(item);
      }
      if (++done % batch === 0) yield;
    }
    // Addresses the publisher says the same feed is also served from, tried when this one is down.
    const mirrors = [...new Set(list(document2.mirrors, 16, httpURL))].filter((mirror) => mirror !== url).slice(0, MAX_MIRRORS);
    return { name: text(document2.name, 80) || webURL(url).host, games: games2, skipped: total - games2.length, mirrors, ratings: ratingsOf(document2.ratings) };
  }
  // 0.5.1: a feed's store ratings, { "PPSA21564": [4.77, 76635] }: any title's, listed in the feed or not (the
  // live catalog rates every game the app has). Up to MAX_RATINGS, stars 1-5 and a whole count.
  var MAX_RATINGS = 6e3;
  var TITLE = /^[A-Z]{4}\d{5}$/;
  function ratingsOf(value) {
    const out = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return out;
    let kept = 0;
    for (const [id, pair] of Object.entries(value)) {
      if (kept >= MAX_RATINGS) break;
      if (!TITLE.test(id) || !Array.isArray(pair)) continue;
      const [stars, count] = pair;
      if (typeof stars !== "number" || !(stars >= 1 && stars <= 5) || !Number.isSafeInteger(count) || count <= 0) continue;
      out[id] = [stars, count];
      kept++;
    }
    return out;
  }
  // 1.0: a feed's TEXT read a game at a time. JSON.parse of the 2 MB live catalog held the console for about a second
  // in one piece (no frame in between) every time a new copy came. The text is walked once for the top-level "games"
  // array (from one structural character to the next: strings skipped whole with indexOf), the rest of the document
  // parsed on its own, and each game parsed only as feedSteps reaches it, with the screen's frames in between. A text
  // with no top-level "games" array (a Pegasus catalog, say) is parsed whole, as before.
  var STRUCTURE = /["{}[\],]/g;
  var NOT_SPACE = /\S/g;
  var TOKENS_PER_STEP = 4096;
  // What a feed's text may hold in all: its objects and lists, and the values between their commas. A value is a few
  // bytes of text and far more once read (a list of a million "0"s is 3 MB of text and over 250 MB read), so the text's
  // size alone does not bound what reading it takes. The live catalog has about 11,500 and 45,000.
  var MAX_CONTAINERS = 1e5, MAX_VALUES = 4e5;
  var tooMuch = () => new Error("This feed holds more than the app reads.");
  // Each entry of the games list, as [start, end) in the text: what lies between its commas (an object, or anything
  // else a feed put there, which then counts as skipped as before). Null when there is no top-level "games" list.
  function* gameSpans(text) {
    let depth = 0, at = 0, tokens = 0, containers = 0, values = 0;
    let arrayStart = -1, arrayEnd = -1, elementStart = -1, key = null, keyEnd = -1;
    const spans = [];
    const entry = (end) => {
      NOT_SPACE.lastIndex = elementStart;
      const first = NOT_SPACE.exec(text);
      // (only the first MAX_GAMES entries are ever read: feedSteps)
      if (first && first.index < end && spans.length < MAX_GAMES) spans.push([elementStart, end]);
    };
    for (; ; ) {
      STRUCTURE.lastIndex = at;
      const match = STRUCTURE.exec(text);
      if (!match) break;
      const index = match.index;
      const c = text.charCodeAt(index);
      const inList = arrayStart >= 0 && arrayEnd < 0;
      if (c === 34) {
        let end = index;
        for (; ; ) {
          end = text.indexOf('"', end + 1);
          if (end < 0) throw new SyntaxError("Unterminated string in JSON");
          let backslashes = 0;
          for (let b = end - 1; text.charCodeAt(b) === 92; b--) backslashes++;
          if (backslashes % 2 === 0) break;
        }
        if (depth === 1 && arrayStart < 0) {
          key = text.slice(index + 1, end);
          keyEnd = end;
        }
        at = end + 1;
      } else if (c === 44) {
        if (++values > MAX_VALUES) throw tooMuch();
        if (inList && depth === 2) {
          entry(index);
          elementStart = index + 1;
        }
        at = index + 1;
      } else if (c === 123 || c === 91) {
        if (++containers > MAX_CONTAINERS) throw tooMuch();
        if (depth === 1 && c === 91 && arrayStart < 0 && key === "games" && /^\s*:\s*$/.test(text.slice(keyEnd + 1, index))) {
          arrayStart = index;
          elementStart = index + 1;
        }
        depth++;
        at = index + 1;
      } else {
        depth--;
        if (inList && depth === 1 && c === 93) {
          entry(index);
          arrayEnd = index + 1;
        }
        at = index + 1;
      }
      if (++tokens % TOKENS_PER_STEP === 0) yield;
    }
    return arrayStart >= 0 && arrayEnd > arrayStart && depth === 0 ? { arrayStart, arrayEnd, spans } : null;
  }
  function* feedTextSteps(text, url, batch) {
    const found = yield* gameSpans(text);
    if (!found) return yield* feedSteps(JSON.parse(text), url, batch, true);
    const head = JSON.parse(`${text.slice(0, found.arrayStart)}[]${text.slice(found.arrayEnd)}`);
    if (!head || typeof head !== "object" || Array.isArray(head)) throw new Error("Not a catalog feed: expected version 1 with a games list.");
    head.games = found.spans;
    return yield* feedSteps(head, url, batch, true, text);
  }
  var PARSE_BATCH = 4;
  // `consume` (0.5.8): the document's games are emptied as they are read (the caller drops it after).
  var parseFeed = (document2, url, { consume = false } = {}) => finish(feedSteps(document2, url, Infinity, consume));
  // The same, with the screen's frames in between: a refresh while the store or Settings is open.
  var parseFeedAsync = (document2, url, pause, { consume = false } = {}) => finishPaced(feedSteps(document2, url, PARSE_BATCH, consume), pause);
  // 1.0: the same from the feed's text (JSON), a game at a time (feedTextSteps); throws a SyntaxError for text that is
  // not JSON. `parseFeedText` does it at once (tests, the PC).
  var parseFeedTextAsync = (text, url, pause) => finishPaced(feedTextSteps(text, url, PARSE_BATCH), pause);
  var parseFeedText = (text, url) => finish(feedTextSteps(text, url, Infinity));
  // A parsed feed back in feed form, as the cache stores it: what parseFeed gives for it is the same feed.
  var gameDocument = ({ game: record, page, releases }) => ({
    ...record,
    ...page,
    releases: releases.map(({ id, source: source2, flow, ...rest }) => rest)
  });
  function feedDocument({ name, games: games2, mirrors = [], ratings = {} }) {
    return {
      version: 1,
      name,
      mirrors,
      ...Object.keys(ratings).length ? { ratings } : {},
      games: games2.map(gameDocument)
    };
  }
  // 0.5.8: what JSON.stringify(feedDocument(feed)) says, made a game at a time, so a second whole copy of the feed's
  // objects is never built (only the text's pieces, then the text). Every character past U+00FF is written as a \u
  // escape: one such character makes the interpreter keep the whole text at two bytes a character (42 games in the live
  // catalog have one), and reading the cache back at launch held 21 MB instead of 14 (QA 2026-12-03).
  var WIDE = /[Ā-￿]/g;
  var narrow = (json) => json.replace(WIDE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  function* documentTextSteps({ name, games: games2, mirrors = [], ratings = {} }) {
    const head = narrow(JSON.stringify({ version: 1, name, mirrors, ...Object.keys(ratings).length ? { ratings } : {} }));
    const pieces = new Array(games2.length);
    for (let index = 0; index < games2.length; index++) {
      pieces[index] = narrow(JSON.stringify(gameDocument(games2[index])));
      if (index % PARSE_BATCH === PARSE_BATCH - 1) yield;
    }
    return `${head.slice(0, -1)},"games":[${pieces.join(",")}]}`;
  }
  var feedDocumentText = (feed) => finish(documentTextSteps(feed));
  // 1.0: the same with the screen's frames in between (a feed's cache was made in one piece: ~370 ms on the console).
  var feedDocumentTextAsync = (feed, pause) => finishPaced(documentTextSteps(feed), pause);

export { MAX_GAMES, MAX_MIRRORS, feedTextSteps as _feedTextSteps, documentTextSteps as _documentTextSteps, feedDocument, feedDocumentText, feedDocumentTextAsync, parseFeed, parseFeedAsync, parseFeedText, parseFeedTextAsync, stableKey, stableKeyAsync };
