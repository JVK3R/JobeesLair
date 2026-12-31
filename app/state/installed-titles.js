// 1.0.2: the games installed on this PS5, from the console's own app metadata: /user/appmeta/<TITLE ID>/param.json for
// each installed PS5 title (its contentVersion, "01.002.000"). Read off the render thread's busy moments: once a while
// after launch, then again when a game page asks and the last read is older than REFRESH_MS. Whatever installed it
// (ShadowMount, the console's own installer, a package) counts. PS4 titles keep a binary param.sfo there and are left
// out. Nothing is read where the folder can't be (outside the PS5, or without console access): every answer is then
// "not known", never "not installed".

import { useEffect, useState } from 'react';

  var APPMETA = "/user/appmeta";
  var TITLE = /^PPSA\d{5}$/;
  var REFRESH_MS = 2 * 6e4;
  /** Version text to numbers: "01.002.000" -> [1, 2, 0], "v1.21" -> [1, 21]; null when it has none. */
  function versionParts(value) {
    const match = /(\d+(?:\.\d+)*)/.exec(String(value ?? ""));
    return match ? match[1].split(".").map(Number) : null;
  }
  /** -1, 0 or 1 as `a` is older than, the same as or newer than `b` (missing parts are 0); null when either is unknown. */
  function compareVersions(a, b) {
    const x = versionParts(a), y = versionParts(b);
    if (!x || !y) return null;
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] ?? 0) - (y[i] ?? 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }
  /** "01.002.000" as the game page shows versions (game/sources.js versionOf): "v1.2". */
  function shownVersion(value) {
    const parts = versionParts(value);
    if (!parts) return null;
    while (parts.length > 1 && parts[parts.length - 1] === 0) parts.pop();
    return `v${parts.join(".")}`;
  }
  /** title id -> { version, name } for each installed PS5 title; null when the folder can't be read. */
  function readInstalled(fs) {
    let entries;
    try {
      if (!fs.exists(APPMETA)) return null;
      entries = fs.readDir(APPMETA);
    } catch {
      return null;
    }
    const titles = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      if (!entry.isDirectory || !TITLE.test(entry.name)) continue;
      let version = null, name = null;
      try {
        const text = String(fs.readFile(`${APPMETA}/${entry.name}/param.json`) || "").replace(/^\uFEFF/, "");
        const param = JSON.parse(text);
        version = typeof param.contentVersion === "string" ? param.contentVersion : typeof param.masterVersion === "string" ? param.masterVersion : null;
        const local = param.localizedParameters;
        name = local?.[local?.defaultLanguage]?.titleName ?? local?.["en-US"]?.titleName ?? null;
      } catch {
      }
      titles.set(entry.name, { version, name });
    }
    return titles;
  }
  var known = null;
  var readAt = -Infinity;
  var source = null;
  var listeners = /* @__PURE__ */ new Set();
  /** Where the titles are read from: the runtime's FileSystem on the PS5 (index.jsx), a stand-in in tests. */
  function setInstalledSource(fs) {
    source = fs;
  }
  /** Reads them again now (a game page opened, a download installed); tells the hooks when what is known changed. */
  function refreshInstalled({ force = false } = {}) {
    if (!source || !force && Date.now() - readAt < REFRESH_MS) return known;
    readAt = Date.now();
    const next = readInstalled(source);
    const key = (map) => map ? [...map].map(([id, item]) => `${id}@${item.version}`).sort().join(",") : "";
    if (key(next) !== key(known)) {
      known = next;
      for (const listener of [...listeners]) listener();
    } else known = next;
    return known;
  }
  /** { version, name } of `titleId` installed here, false when the list was read and it isn't there, null when unknown. */
  function installedTitle(titleId) {
    if (!known || !titleId) return null;
    return known.get(String(titleId).toUpperCase()) ?? false;
  }
  function useInstalledTitle(titleId) {
    const [, setTick] = (0, useState)(0);
    (0, useEffect)(() => {
      const listener = () => setTick((n) => n + 1);
      listeners.add(listener);
      refreshInstalled();
      return () => listeners.delete(listener);
    }, [titleId]);
    return installedTitle(titleId);
  }
  /**
   * What downloading `release` (a game's own copy, its version `releaseVersion`) would do to `installed` (installedTitle):
   *   null       nothing to say (not installed, not known, or not the game itself)
   *   "same"     the same or an older version is what's installed: an update is the way on, not the game again
   *   "unknown"  installed, but one of the two versions isn't known: ask first
   *   "newer"    the copy is newer than what's installed
   */
  function installVerdict(installed, releaseVersion, isGame = true) {
    if (!installed || !isGame) return null;
    const order = compareVersions(releaseVersion, installed.version);
    if (order === null) return "unknown";
    return order <= 0 ? "same" : "newer";
  }
  /** Told whenever what is known changes; returns the way to stop. */
  function subscribeInstalled(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  /** Tests: what is known, set directly. */
  function setInstalledForTests(map) {
    known = map;
    readAt = Date.now();
  }

export { subscribeInstalled, compareVersions, installVerdict, installedTitle, readInstalled, refreshInstalled, setInstalledForTests, shownVersion, setInstalledSource, useInstalledTitle, versionParts };
