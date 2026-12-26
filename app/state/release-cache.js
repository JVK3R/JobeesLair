// ../pub-game-store/native/state/release-cache.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: a game's feed releases (`extra`, the same each launch) join its bundled ones; a game with
// feed releases and no release file has those alone.
// MODIFIED: each release carries its type (release-sets.js releaseType: dumpType and imageFormat), the game's platform
// read from its title ID (PPSA is PS5, CUSA PS4).
// MODIFIED (1.0): `hidden(release)` (the catalog's edits, state/catalog-edits.js) leaves releases out after the parts of a
// set are grouped: a set goes when any of its parts is hidden, so hiding one part never leaves a broken set offered.

// MODIFIED (1.0): a link on a host's dead domain is read at its live one (DEAD_HOSTS): VikingFile's vik1ngfile.site stopped
// resolving in 2026-12, and its file codes still open on vikingfile.com (which sends the browser on to its current domain).
// The address the catalog listed stays in `listedUrl` / `listedBrowserUrl`, so the catalog's edits still find the link.

import { releaseSets, withReleaseTypes } from './release-sets.js';

  var KEPT2 = 6;
  var DEAD_HOSTS = [[/^https?:\/\/(?:www\.)?vik1ngfile\.site\//i, "https://vikingfile.com/"]];
  var liveAddress = (url) => {
    if (typeof url !== "string") return url;
    for (const [dead, live] of DEAD_HOSTS) if (dead.test(url)) return url.replace(dead, live);
    return url;
  };
  function withLiveHost(release) {
    if (!release || typeof release !== "object") return release;
    const url = liveAddress(release.url), browserUrl = liveAddress(release.browserUrl);
    if (url === release.url && browserUrl === release.browserUrl) return release;
    return { ...release, url, ...release.browserUrl ? { browserUrl } : {}, listedUrl: release.url, ...release.browserUrl ? { listedBrowserUrl: release.browserUrl } : {} };
  }
  var partHidden = (release, hidden) => release.parts ? release.parts.some((part) => part.sources.some(hidden)) : hidden(release);
  function createReleaseCache(read, hidden = null) {
    const games2 = /* @__PURE__ */ new Map();
    return (file, extra = []) => {
      if (!/^data\/releases\/[a-z0-9%_-]+\.json$/i.test(file)) throw new Error("Invalid release data path.");
      let releases = games2.get(file);
      if (!releases) {
        let parsed = [];
        try {
          parsed = JSON.parse(read(file));
        } catch (error2) {
          if (!extra.length) throw error2;
        }
        if (!Array.isArray(parsed)) throw new Error("Invalid release data; rebuild the catalog.");
        const platform = /\/PPSA/i.test(file) ? "ps5" : /\/CUSA/i.test(file) ? "ps4" : void 0;
        releases = withReleaseTypes(releaseSets([...parsed, ...extra].map(withLiveHost)), platform);
        if (hidden) releases = releases.filter((release) => !partHidden(release, hidden));
        if (games2.size === KEPT2) games2.delete(games2.keys().next().value);
      }
      games2.delete(file);
      games2.set(file, releases);
      return releases;
    };
  }

export { createReleaseCache, liveAddress };
