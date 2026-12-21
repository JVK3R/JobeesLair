// TEa.G3 update checker. PS4 and PS5 use distinct release-tag namespaces and package assets,
// so a release for one platform is never offered to the other. Downloads are handled by state/auto-update.js
// on PS5; PS4 users follow the release page and install the PKG manually.
//
// Every asset must be on its release's own GitHub download path, with a plausible size and GitHub SHA-256.
// The page URL must belong to this repository. A package without a digest is never offered.

import { IMAGE_NAME, PLATFORM } from '../version.js';
  var DAY_MS = 24 * 60 * 60 * 1e3;
  var HOUR_MS = 60 * 60 * 1e3;
  var NOTES_MAX = 1200;
  var TAG = /^v?(\d+(?:\.\d+){0,3})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
  var numbers = (version2) => TAG.exec(String(version2 ?? ""))?.[1].split(".").map(Number) ?? null;
  var prerelease = (version2) => TAG.exec(String(version2 ?? ""))?.[2] ?? "";
  function releaseVersion(tag, platform = PLATFORM) {
    const prefix = `${platform}-v`;
    if (typeof tag !== "string" || !tag.startsWith(prefix)) return null;
    const version2 = tag.slice(prefix.length);
    return numbers(version2) ? version2 : null;
  }
  // Pre-release identifiers compared the semver way: numbers by value, words by text, more identifiers later.
  function comparePre(p, q) {
    const [x, y] = [p.split("."), q.split(".")];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      const [m, n] = [/^\d+$/.test(x[i]) ? Number(x[i]) : null, /^\d+$/.test(y[i]) ? Number(y[i]) : null];
      if (m !== null && n !== null) return m - n;
      if (m !== null || n !== null) return m !== null ? -1 : 1;
      return x[i] < y[i] ? -1 : 1;
    }
    return x.length - y.length;
  }
  function newer(a, b) {
    const [x, y] = [numbers(a), numbers(b)];
    if (!x || !y) return false;
    for (let i = 0; i < Math.max(x.length, y.length); i++)
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
    const [p, q] = [prerelease(a), prerelease(b)];
    if (p === q) return false;
    if (!p || !q) return !p;
    return comparePre(p, q) > 0;
  }
  var clean = (text, max) => typeof text === "string" ? text.replace(/[\x00-\x08\x0b-\x1f\x7f]+/g, " ").slice(0, max) : "";
  function releasePage(url, repo) {
    const prefix = `https://github.com/${repo}/`;
    return typeof url === "string" && url.startsWith(prefix) && !/\s/.test(url) && !url.includes("\\") && url.length < 300 ? url : `${prefix}releases`;
  }
  // The console's package version for a release version, as app.json writes it.
  function contentVersionOf(version2) {
    const [major = 0, minor = 0, patch = 0] = numbers(version2) ?? [];
    if (!numbers(version2) || major > 98 || minor > 999 || patch > 999) return null;
    return `${String(major + 1).padStart(2, "0")}.${String(minor).padStart(3, "0")}.${String(patch).padStart(3, "0")}`;
  }
  var ASSETS = PLATFORM === "ps4" ? { pkg: IMAGE_NAME } : { image: IMAGE_NAME, zip: "update.zip" };
  var MAX_ASSET = 8 * 1024 ** 3;
  function assetOf(release, name, repo) {
    const asset = Array.isArray(release?.assets) ? release.assets.find((item) => item?.name === name) : null;
    if (!asset) return null;
    const url = `https://github.com/${repo}/releases/download/${encodeURIComponent(release.tag_name)}/${name}`;
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(asset.digest ?? ""))?.[1];
    const size = asset.size;
    if (asset.browser_download_url !== url || !sha256 || !Number.isSafeInteger(size) || size <= 0 || size > MAX_ASSET) return null;
    return { url, size, sha256 };
  }
  function describe(release, repo, platform = PLATFORM) {
    const version2 = releaseVersion(release?.tag_name, platform);
    if (!version2) return null;
    let assets = null;
    if (platform === "ps4") {
      const pkg = assetOf(release, "TEa.G3-PS4.pkg", repo);
      if (pkg) assets = { pkg };
    } else {
      const image = assetOf(release, "TEa.G3-PS5.exfat", repo);
      const zip = assetOf(release, ASSETS.zip, repo);
      if (image && zip) assets = { image, zip };
    }
    return {
      version: version2,
      platform,
      url: releasePage(release.html_url, repo),
      notes: clean(release.body, NOTES_MAX).trim(),
      published: clean(release.published_at, 40),
      assets
    };
  }
  function createUpdateChecker({ http, store, version: version2, repo, platform = PLATFORM, now = () => Date.now() }) {
    const feed = `https://api.github.com/repos/${repo}/releases?per_page=100`;
    function known() {
      const latest = store.get().latest;
      return latest && latest.platform === platform && newer(latest.version, version2) ? latest : null;
    }
    async function check({ minAge = 0 } = {}) {
      const saved = store.get();
      if (minAge && saved.checkedAt && now() - saved.checkedAt < minAge) return { update: known(), checkedAt: saved.checkedAt, asked: false };
      const response = await http.request(feed, { headers: { Accept: "application/vnd.github+json", "User-Agent": "TEa.G3" }, maxBytes: 1024 * 1024 });
      let latest = null;
      if (response.status !== 404) {
        if (!response.ok) throw new Error(`Update check answered HTTP ${response.status}`);
        const releases = await response.json();
        if (!Array.isArray(releases)) throw new Error("Update feed was not a release list");
        let newest = null;
        for (const release of releases) {
          if (release?.draft === true || release?.prerelease === true || !releaseVersion(release?.tag_name, platform)) continue;
          if (!newest || newer(releaseVersion(release.tag_name, platform), releaseVersion(newest.tag_name, platform))) newest = release;
        }
        latest = newest ? describe(newest, repo, platform) : null;
      }
      const checkedAt = now();
      store.set({ ...saved, checkedAt, latest });
      return { update: known(), checkedAt, asked: true };
    }
    return { check, known };
  }

export { ASSETS, DAY_MS, HOUR_MS, contentVersionOf, createUpdateChecker, describe, newer, releaseVersion };
