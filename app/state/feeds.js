// Catalog feeds the player added in Settings: the list (feeds.json), each feed's last good copy (one
// cache file per feed, in feed form) and its refresh state. The catalog reads the caches once, as it
// loads (state/catalog.js), so what a refresh brings in is shown from the next launch.
//
// A feed is its address plus any number of mirrors: other addresses serving the same feed. A feed that
// lists its own `mirrors` brings them along; the player can add more (feed-mirrors.json), from the
// console or the phone. A refresh tries the address that worked last first, then the feed's own address,
// then the mirrors, and stops at the first that gives a usable feed. So a feed whose domain is taken down
// keeps refreshing from a mirror, and when every address is down the last good copy on the console is
// kept. Nothing here touches the download handlers: a feed only ever supplies catalog records.

import { useEffect, useState } from 'react';
import { MAX_MIRRORS, feedDocumentTextAsync, parseFeed, parseFeedTextAsync, stableKey, stableKeyAsync } from './feed-format.js';
import { isoStamp, parseStamp } from './clock.js';
import { readJlx, readJlxAsync } from './jlx.js';
import { askListsHome, listsAddress, listsGone } from './lists-home.js';
import { DATA_DIR, LEGACY_DATA_DIR } from './data-dir.js';
import { webURL } from './download-sources.js';
import { savedList } from './saved.js';
import { EDITS_PATH, NO_EDITS, parseEdits } from './catalog-edits.js';
import { META_PATH, NO_META, parseMeta } from './catalog-meta.js';
import { FileSystem, Http } from '@ps5-react/core';

  // The JS heap is 64 MiB for everything (ps5-react js_heap.hpp kJsMemoryLimit): a few modest feeds, each read whole.
  // MODIFIED (0.5.1): the live catalog below takes one of the four places, so a player adds up to three of their own.
  // 0.5.8: 3 MiB (2 before): the live catalog reached 1.99 MB in December 2026, a cliff past which no console would take
  // a newer copy; reading it now holds far less at once (feed-format.js `consume` and feedDocumentText, the feed let go
  // before its cache is written). The catalog's builder keeps it at 1.6 MiB (tools/catalog/live-feed.mjs).
  var MAX_FEEDS = 3, MAX_BYTES = 3 * 1024 * 1024;
  // MODIFIED (0.5.1): the live catalog, built every few hours from the public Pegasus catalogs
  // (tools/catalog/live-feed.mjs, .github/workflows/catalog-live.yml): games and links newer than this build's
  // bundled catalog. Every console reads it like a feed the player added, without being listed in Settings,
  // so a game added there shows up in the store the next time Jobee'sLair starts.
  var LIVE_FEED = "https://raw.githubusercontent.com/JVK3R/JobeesLair/main/catalog/live.json";
  // MODIFIED (0.5.7): the live catalog is published as JLX1 (state/jlx.js), as ps5/live.jlx in a repository of its
  // own, apart from the app's releases; live.json is gone. LIVE_FEED stays its name, so its release ids (and the
  // downloads started from them) are the same as before. Its address is under the lists' home (state/lists-home.js):
  // github.com/JVK3R/JobeesLair-Lists, or the place api.jobees.org names when that answers the file is not there.
  var LIVE_PATH = "ps5/live.jlx";
  var liveSource = () => listsAddress(LIVE_PATH);
  // The feeds read and refreshed: the live catalog first, then the player's.
  var allFeeds = () => [LIVE_FEED, ...feedList.get().filter((url) => url !== LIVE_FEED)];
  var DIR = `${DATA_DIR}/feeds`;
  // Caches an earlier build left in the old data folder are read until the feed refreshes into this one.
  var LEGACY_DIR = `${LEGACY_DATA_DIR}/feeds`;
  var feedList = savedList("feeds.json", "feeds");
  // The player's mirrors, by feed address: { "<feed url>": ["<mirror url>", …] }.
  var mirrorStore = savedList("feed-mirrors.json", "feed mirrors");
  var cacheFile = (url) => `${DIR}/${stableKey(url)}.json`;
  function readCache(url) {
    for (const path of [cacheFile(url), `${LEGACY_DIR}/${stableKey(url)}.json`]) {
      try {
        const cache = JSON.parse(FileSystem.readFile(path));
        if (cache?.url === url && cache.document) return cache;
      } catch {
      }
    }
    return null;
  }
  // What the catalog loaded from each feed this launch, by URL: a later refresh that differs needs a restart.
  var loaded = /* @__PURE__ */ new Map();
  // Each feed's last good copy, summarized for Settings ({ name, games, fetchedAt, from, mirrors }), so
  // drawing the list never reads a cache file.
  var meta = /* @__PURE__ */ new Map();
  // What each feed's last good copy lists, as [id, direct] pairs: all the live game counter (state/library-count.js)
  // needs, kept apart from the games themselves so counting never touches a cache file.
  var indexes = /* @__PURE__ */ new Map();
  var indexVersion = 0;
  var setIndex = (url, games) => {
    indexes.set(url, games.map(({ game: game2 }) => [game2.id, game2.direct ? 1 : 0]));
    indexVersion++;
  };
  var summary = (cache) => ({ name: cache.name, games: cache.games, fetchedAt: cache.fetchedAt, from: cache.from ?? cache.url, mirrors: Array.isArray(cache.mirrors) ? cache.mirrors : [], hash: cache.hash, etag: typeof cache.etag === "string" ? cache.etag : null });
  // Every listed feed's cached games, validated again: { game, page, releases } as parseFeed gives them.
  // The store ratings the feeds carry (0.5.1), [stars, count] by title ID; the live catalog's first, as it is listed first.
  var feedRatings = {};
  function loadFeedGames() {
    const out = [];
    for (const url of allFeeds()) {
      const cache = readCache(url);
      if (!cache) continue;
      try {
        const feed = parseFeed(cache.document, url, { consume: true });
        cache.document = null;
        loaded.set(url, cache.hash);
        meta.set(url, summary(cache));
        setIndex(url, feed.games);
        out.push(...feed.games);
        for (const [id, pair] of Object.entries(feed.ratings ?? {})) if (!feedRatings[id]) feedRatings[id] = pair;
      } catch (error2) {
        console.log(`feeds: cached ${url} unreadable: ${error2.message}`);
      }
    }
    return out;
  }
  // Refresh state per URL: { state: "refreshing" | "ok" | "failed", error, changed }.
  var status = /* @__PURE__ */ new Map();
  var listeners = /* @__PURE__ */ new Set();
  var notify = () => {
    for (const listener of listeners) listener();
  };
  function setStatus(url, value) {
    status.set(url, value);
    notify();
  }
  function checkURL(value) {
    const url = (value || "").trim();
    let parsed;
    try {
      parsed = webURL(url);
    } catch {
      throw new Error("Enter a full http:// or https:// address.");
    }
    if (parsed.path === "/" && !url.endsWith("/")) throw new Error("Enter the feed file's full address, not just its site.");
    return url;
  }
  var hostOf = (url) => {
    try {
      return webURL(url).host;
    } catch {
      return url;
    }
  };
  // The player's mirrors of a feed.
  var userMirrors = (url) => {
    const list = mirrorStore.get()[url];
    return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
  };
  // Every mirror of a feed: the player's, then the ones the feed names itself.
  var mirrorsOf = (url) => [...new Set([...userMirrors(url), ...meta.get(url)?.mirrors ?? []])].filter((mirror) => mirror !== url);
  // The addresses a refresh tries, in order: the one that worked last, the feed's own, then its mirrors.
  function sourcesOf(url) {
    const all = [url === LIVE_FEED ? liveSource() : url, ...mirrorsOf(url)];
    const last = meta.get(url)?.from;
    return [...new Set(last && all.includes(last) ? [last, ...all] : all)];
  }
  // One fetch per feed at a time: adding a feed while every feed refreshes (or a phone and the console
  // both asking) shares the fetch instead of writing the same cache file twice at once.
  var inflight = /* @__PURE__ */ new Map();
  function refreshFeed(url) {
    if (!inflight.has(url)) inflight.set(url, fetchFeed(url).finally(() => inflight.delete(url)));
    return inflight.get(url);
  }
  var listed = (url) => url === LIVE_FEED || feedList.get().includes(url);
  // A refresh runs while the store or Settings is on screen, and checking a 2 MiB feed took the console's
  // interpreter about a second per feed in one piece: the screen stopped answering (Settings froze when
  // opened just after launch, when the feeds refresh, or on Refresh feeds). Its checking and hashing now
  // stop for a frame every few milliseconds of work.
  var nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0));
  // One address: the parsed feed, or an error saying why not (so the next address gets its turn). It is
  // parsed as the feed's own address (`url`), so a copy from a mirror has the same release ids and
  // downloads started from either keep their identity.
  // A strong ETag names exactly one copy of a file; a weak one (W/) does not.
  var strongTag = (tag) => typeof tag === "string" && tag !== "" && !tag.startsWith("W/") ? tag : null;
  // The answer's ETag and text, the response itself let go of before anything is built from the text (0.5.8).
  async function answerOf(source) {
    // No custom headers: with them the transport will not follow a redirect (raw file hosts redirect).
    const response = await Http.request(source, { maxBytes: MAX_BYTES });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    return { etag: strongTag(response.headers?.etag), read: () => response.text() };
  }
  async function fetchFrom(source, url) {
    let answer = await answerOf(source);
    // 0.5.3: the copy the cache holds already, as the server's ETag says: it is not read, checked, hashed or
    // written again. Reading the live catalog (2 MiB at most) and building its copies held the console for
    // over a second after every launch, and its heap filled until a collection stopped the screen; the live
    // catalog changes every few hours, so most launches fetch the same copy.
    const etag = answer.etag;
    const known = meta.get(url);
    if (etag && known?.etag === etag && known.from === source) return { unchanged: true };
    let feed;
    try {
      // 0.5.7: a JLX1 feed (state/jlx.js) is decoded first, a few slices a frame; a plain one is read as it is.
      // 0.5.8: the response and its text go as soon as the decoded text is made, before it is parsed.
      // 1.0: the text is read a game at a time (feed-format.js parseFeedTextAsync), never parsed whole in one piece.
      let raw = await answer.read();
      answer = null;
      let decoded = await readJlxAsync(raw, nextFrame);
      raw = null;
      feed = await parseFeedTextAsync(decoded, url, nextFrame);
      decoded = null;
    } catch (error2) {
      if (error2 instanceof SyntaxError) throw new Error("Not JSON.");
      throw error2;
    }
    if (!feed.games.length) throw new Error("No usable games in this feed.");
    feed.etag = etag;
    return feed;
  }
  async function fetchFeed(url) {
    setStatus(url, { state: "refreshing" });
    try {
      const sources = sourcesOf(url);
      let feed = null, from = null, gone = false;
      const failures = [];
      for (const source of sources) {
        try {
          feed = await fetchFrom(source, url);
          from = source;
          break;
        } catch (error2) {
          failures.push(error2.message);
          if (url === LIVE_FEED && source === liveSource() && listsGone(error2.status)) gone = true;
          console.log(`feeds: ${source} failed: ${error2.message}`);
        }
      }
      // 0.5.7: the live catalog's file is not at its address: once, where the lists are now (state/lists-home.js).
      if (!feed && gone && await askListsHome()) {
        try {
          from = liveSource();
          feed = await fetchFrom(from, url);
        } catch (error2) {
          failures.push(error2.message);
          console.log(`feeds: ${from} failed: ${error2.message}`);
        }
      }
      if (!feed) throw new Error(failures.length > 1 ? `${failures[0]} (${failures.length - 1} mirror${failures.length > 2 ? "s" : ""} also failed)` : failures[0]);
      // Removed while it downloaded: nothing is cached for it, and it leaves no status behind.
      if (!listed(url)) return;
      // The cache's copy: only when it was fetched changes (kept until the next launch; the file keeps the time
      // its copy was written).
      if (feed.unchanged) {
        const known = meta.get(url);
        meta.set(url, { ...known, fetchedAt: isoStamp(Date.now()) });
        setStatus(url, { state: "ok", changed: loaded.get(url) !== known.hash });
        console.log(`feeds: ${url}${from === url ? "" : ` (via ${hostOf(from)})`}: unchanged, ${known.games} games`);
        return;
      }
      // 0.5.3: the normalized copy is held only while its text is made, not through the hash's many frames: the
      // interpreter frees it as soon as nothing holds it, and the console's heap is tight while a feed refreshes.
      // 0.5.8: what the cache, the live game count and Settings need is taken from it first, and it goes before the
      // text is hashed and written (QA 2026-12-03, measured on the engine's QuickJS with the 1.99 MB live catalog: the
      // write held the feed, its text and the text's copy, 27 MB of the 64 MiB heap).
      const facts = { etag: feed.etag, name: feed.name, games: feed.games.length, skipped: feed.skipped, mirrors: feed.mirrors };
      const index = feed.games.map(({ game: game2 }) => [game2.id, game2.direct ? 1 : 0]);
      let text = await feedDocumentTextAsync(feed, nextFrame);
      feed = null;
      await nextFrame();
      const hash = await stableKeyAsync(text, nextFrame);
      if (!listed(url)) return;
      const cache = { url, from, hash, etag: facts.etag, fetchedAt: isoStamp(Date.now()), name: facts.name, games: facts.games, skipped: facts.skipped, mirrors: facts.mirrors };
      FileSystem.mkdir(DIR, { recursive: true });
      // The document goes in as the text already made for the hash: one stringify of the feed, not two. 0.5.8: in three
      // writes (the cache's fields, the text, the end), never joined into a second whole copy of the text.
      const temporary = `${cacheFile(url)}.tmp`;
      FileSystem.writeFile(temporary, `${JSON.stringify(cache).slice(0, -1)},"document":`);
      FileSystem.appendFile(temporary, text);
      text = null;
      FileSystem.appendFile(temporary, "}");
      FileSystem.rename(temporary, cacheFile(url));
      meta.set(url, summary(cache));
      indexes.set(url, index);
      indexVersion++;
      setStatus(url, { state: "ok", changed: loaded.get(url) !== hash });
      console.log(`feeds: ${url}${from === url ? "" : ` (via ${hostOf(from)})`}: ${facts.games} games, ${facts.skipped} skipped`);
    } catch (error2) {
      console.log(`feeds: ${url} failed: ${error2.message}`);
      if (listed(url)) setStatus(url, { state: "failed", error: error2.message });
    }
  }
  // 1.0: the catalog's own edits (state/catalog-edits.js), ps5/edits.jlx under the lists' home: a small file, cached as
  // its JSON text, read once as the catalog loads (like the feeds, a refresh shows from the next launch; 1.0.1: a fresh
  // install starts from the build's copy). A failed
  // refresh keeps the copy the console has; an absent file is not a reason to ask where the lists are now (only the
  // live catalog's absence is).
  var EDITS_CACHE = `${DIR}/edits.json`;
  var EDITS_MAX_BYTES = 1024 * 1024;
  var editsKnown = null;
  function readEditsCache() {
    try {
      const cache = JSON.parse(FileSystem.readFile(EDITS_CACHE));
      return cache && typeof cache.text === "string" ? cache : null;
    } catch {
      return null;
    }
  }
  // 1.0.1: a console with no copy yet (a fresh install) reads the one the build carries (app/data/lists, made by
  // tools/catalog/snapshot.mjs), so its first launch already shows the Discover pins, the details and the copied pictures.
  // Nothing is known of it, so the first refresh writes the console's own copy over it.
  function bundledText(name) {
    try {
      return readJlx(FileSystem.readFile(`/app0/data/lists/${name}`)) || null;
    } catch {
      return null;
    }
  }
  // When the build's copies were made (tools/catalog/snapshot.mjs): a console's copy fetched before that is older than
  // them, and they are read instead (the next refresh writes the console's own over it). 0 when unknown.
  var bundledAt = (() => {
    try {
      return parseStamp(JSON.parse(FileSystem.readFile("/app0/data/lists/stamp.json")).at) || 0;
    } catch {
      return 0;
    }
  })();
  var olderThanBuild = (cache) => Boolean(bundledAt && cache && (parseStamp(cache.fetchedAt) || 0) < bundledAt);
  function loadEdits() {
    let cache = readEditsCache();
    if (olderThanBuild(cache) && bundledText("edits.jlx")) {
      console.log("feeds: the build's catalog edits are newer than the console's");
      cache = null;
    }
    editsKnown = cache ? { etag: cache.etag ?? null, from: cache.from ?? null, hash: cache.hash ?? null } : null;
    const text = cache?.text ?? bundledText("edits.jlx");
    if (!text) return NO_EDITS;
    try {
      return parseEdits(JSON.parse(text));
    } catch (error2) {
      console.log(`feeds: cached edits unreadable: ${error2.message}`);
      return NO_EDITS;
    }
  }
  async function refreshEdits() {
    const from = listsAddress(EDITS_PATH);
    try {
      const response = await Http.request(from, { maxBytes: EDITS_MAX_BYTES });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const etag = strongTag(response.headers?.etag);
      if (etag && editsKnown?.etag === etag && editsKnown.from === from) return;
      const text = await readJlxAsync(await response.text(), nextFrame);
      const document2 = JSON.parse(text);
      if (!document2 || document2.version !== 1) throw new Error("Not catalog edits.");
      const hash = stableKey(text);
      if (hash === editsKnown?.hash) return;
      FileSystem.mkdir(DIR, { recursive: true });
      FileSystem.writeFile(`${EDITS_CACHE}.tmp`, JSON.stringify({ from, etag, hash, fetchedAt: isoStamp(Date.now()), text }));
      FileSystem.rename(`${EDITS_CACHE}.tmp`, EDITS_CACHE);
      editsKnown = { etag, from, hash };
      console.log(`feeds: catalog edits refreshed (${text.length} characters)`);
    } catch (error2) {
      console.log(`feeds: catalog edits not refreshed: ${error2.message}`);
    }
  }
  // 1.0: the details the catalog lacks (state/catalog-meta.js), ps5/meta.jlx under the lists' home, kept as the edits
  // are: its JSON text cached, read once as the catalog loads, a failed refresh keeping the console's copy.
  var META_CACHE = `${DIR}/meta.json`;
  var META_MAX_BYTES = 2 * 1024 * 1024;
  var metaKnown = null;
  function loadMeta() {
    let cache = null;
    try {
      cache = JSON.parse(FileSystem.readFile(META_CACHE));
    } catch {
    }
    if (olderThanBuild(cache) && bundledText("meta.jlx")) {
      console.log("feeds: the build's catalog details are newer than the console's");
      cache = null;
    }
    if (!cache || typeof cache.text !== "string") {
      metaKnown = null;
      const bundled = bundledText("meta.jlx");
      if (!bundled) return NO_META;
      try {
        return parseMeta(JSON.parse(bundled));
      } catch (error2) {
        console.log(`feeds: the build's catalog details unreadable: ${error2.message}`);
        return NO_META;
      }
    }
    metaKnown = { etag: cache.etag ?? null, from: cache.from ?? null, hash: cache.hash ?? null };
    try {
      return parseMeta(JSON.parse(cache.text));
    } catch (error2) {
      console.log(`feeds: cached catalog details unreadable: ${error2.message}`);
      return NO_META;
    }
  }
  async function refreshMeta() {
    const from = listsAddress(META_PATH);
    try {
      const response = await Http.request(from, { maxBytes: META_MAX_BYTES });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const etag = strongTag(response.headers?.etag);
      if (etag && metaKnown?.etag === etag && metaKnown.from === from) return;
      const text = await readJlxAsync(await response.text(), nextFrame);
      const hash = stableKey(text);
      if (hash === metaKnown?.hash) return;
      const document2 = JSON.parse(text);
      if (!document2 || document2.version !== 1 || !document2.games) throw new Error("Not catalog details.");
      FileSystem.mkdir(DIR, { recursive: true });
      FileSystem.writeFile(`${META_CACHE}.tmp`, JSON.stringify({ from, etag, hash, fetchedAt: isoStamp(Date.now()), text }));
      FileSystem.rename(`${META_CACHE}.tmp`, META_CACHE);
      metaKnown = { etag, from, hash };
      console.log(`feeds: catalog details refreshed (${text.length} characters)`);
    } catch (error2) {
      console.log(`feeds: catalog details not refreshed: ${error2.message}`);
    }
  }
  var refreshing = null;
  // One refresh at a time, feed by feed: they share the console's connection with downloads. 1.0: the catalog's edits
  // last, then the details it lacks.
  function refreshFeeds() {
    return refreshing ?? (refreshing = (async () => {
      try {
        for (const url of allFeeds()) await refreshFeed(url);
        await refreshEdits();
        await refreshMeta();
      } finally {
        refreshing = null;
      }
    })());
  }
  // Adds a feed and fetches it; throws (for the address dialog to show) when it cannot be added.
  function addFeed(value) {
    const url = checkURL(value);
    const urls = feedList.get();
    if (urls.includes(url) || url === LIVE_FEED) throw new Error("That feed is already added.");
    if (urls.length >= MAX_FEEDS) throw new Error(`Up to ${MAX_FEEDS} feeds. Remove one first.`);
    feedList.set([...urls, url]);
    void refreshFeed(url);
  }
  // Adds a fallback address for a feed (kept in feed-mirrors.json); throws when it cannot be added.
  function addMirror(feedUrl, value) {
    if (!listed(feedUrl)) throw new Error("No such feed.");
    const mirror = checkURL(value);
    if (mirror === feedUrl) throw new Error("That is the feed's own address.");
    const mine = userMirrors(feedUrl);
    if (mine.includes(mirror) || meta.get(feedUrl)?.mirrors.includes(mirror)) throw new Error("That mirror is already added.");
    if (mine.length >= MAX_MIRRORS) throw new Error(`Up to ${MAX_MIRRORS} mirrors for a feed. Remove one first.`);
    mirrorStore.set({ ...mirrorStore.get(), [feedUrl]: [...mine, mirror] });
    notify();
  }
  function removeMirror(feedUrl, mirror) {
    const mine = userMirrors(feedUrl);
    if (!mine.includes(mirror)) return;
    const rest = mine.filter((item) => item !== mirror);
    const next = { ...mirrorStore.get() };
    if (rest.length) next[feedUrl] = rest;
    else delete next[feedUrl];
    mirrorStore.set(next);
    notify();
  }
  function forget(url) {
    status.delete(url);
    meta.delete(url);
    if (indexes.delete(url)) indexVersion++;
    try {
      if (FileSystem.exists(cacheFile(url))) FileSystem.remove(cacheFile(url));
    } catch (error2) {
      console.log(`feeds: cache of ${url} not removed: ${error2.message}`);
    }
  }
  function removeFeed(url) {
    feedList.set(feedList.get().filter((item) => item !== url));
    if (url in mirrorStore.get()) {
      const next = { ...mirrorStore.get() };
      delete next[url];
      mirrorStore.set(next);
    }
    forget(url);
    notify();
  }
  // Edits a feed's address in place (the phone's Edit): checked like a new one, kept in its position,
  // and fetched; the old address's cache goes and its mirrors move to the new address. Throws when the
  // new address cannot be used.
  function replaceFeed(from, value) {
    const urls = feedList.get();
    const index = urls.indexOf(from);
    if (index < 0) throw new Error("No such feed.");
    const url = checkURL(value);
    if (url === from) {
      void refreshFeed(url);
      return;
    }
    if (urls.includes(url) || url === LIVE_FEED) throw new Error("That feed is already added.");
    feedList.set(urls.map((item, at) => at === index ? url : item));
    const mine = userMirrors(from).filter((mirror) => mirror !== url);
    const next = { ...mirrorStore.get() };
    delete next[from];
    if (mine.length) next[url] = mine;
    mirrorStore.set(next);
    forget(from);
    notify();
    void refreshFeed(url);
  }
  // The feeds: address, last good copy (name, games, when), where it came from, its mirrors and refresh
  // state, for Settings and the phone companion alike.
  function feedsSnapshot(urls = feedList.get()) {
    return urls.map((url) => {
      const known = meta.get(url);
      return {
        url,
        name: known?.name ?? null,
        games: known?.games ?? 0,
        fetchedAt: known?.fetchedAt ?? null,
        // The mirrors in order (the player's first) and the address the last good copy came from.
        mirrors: mirrorsOf(url),
        own: userMirrors(url),
        via: known?.from && known.from !== url ? known.from : null,
        // A refresh that brought a different copy (a new feed's first) shows its games after a restart.
        restart: status.get(url)?.changed === true,
        ...status.get(url) ?? (known ? { state: "ok" } : { state: "failed", error: "Not loaded yet." })
      };
    });
  }
  // The games each feed lists right now, by feed: [[id, direct], …]. `feedIndexVersion` changes whenever
  // that does (a refresh, a mirror answering instead of the feed, a feed removed); `subscribeFeeds` calls
  // back on every change to the feeds or their state.
  var feedIndexes = () => [...indexes.values()];
  var feedIndexVersion = () => indexVersion;
  function subscribeFeeds(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }
  function useFeeds() {
    const urls = feedList.useList();
    const [, redraw] = (0, useState)(0);
    (0, useEffect)(() => {
      const listener = () => redraw((n) => n + 1);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }, []);
    return feedsSnapshot(urls);
  }

export { LIVE_FEED, MAX_FEEDS, MAX_MIRRORS, addFeed, addMirror, feedIndexVersion, feedIndexes, feedRatings, feedsSnapshot, loadEdits, loadFeedGames, loadMeta, refreshFeeds, removeFeed, removeMirror, replaceFeed, subscribeFeeds, useFeeds };
