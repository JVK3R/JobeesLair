// ../pub-game-store/native/game/sources.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: Vikingfile is a browser source again (its file link captured from the console's browser), and a
// browser source ranks by how captures on its host fare on this console (state/capture-hosts.js).

import { activeService, serviceName } from '../state/debrid.js';
import { t } from '../i18n/core.js';
import { hostStanding } from '../state/capture-hosts.js';
import { kindOf, regionOf } from '../state/release-kind.js';
import { sourceKind } from '../state/download-sources.js';
import { formatBytes } from '../state/size.js';

  var KIND = {
    ffpfsc: "sources.kind.image",
    ffpfs: "sources.kind.image",
    ffpkg: "sources.kind.image",
    exfat: "sources.kind.image",
    pkg: "sources.kind.package",
    fpkg: "sources.kind.package",
    zip: "sources.kind.archive",
    rar: "sources.kind.archive",
    "7z": "sources.kind.archive",
    tar: "sources.kind.archive",
    "archive-set": "sources.kind.archive"
  };
  // Disk images mount through ShadowMount as they are; an archive can hold an image or an extracted game
  // folder (a folder dump), and a "binary" release says nothing until its bytes arrive.
  var isImage = (release) => KIND[release.format] === "sources.kind.image";
  var formatOf = (release) => t(KIND[release.format] ?? "sources.kind.unknown");
  // What a file is and which region's come from its label, by one rule (state/release-kind.js).
  var isDlc = (release) => kindOf(release) === "dlc";
  var isUpdate = (release) => kindOf(release) === "update";
  var isBackport = (release) => kindOf(release) === "backport";
  var regionName = (region) => region ? t(`region.${region}`) : null;
  // The kind of one file in a word; the page's headings are the plurals (kind.*).
  var KIND_WORD = { game: "kind.game", update: "homebrew.badge.update", dlc: "kind.dlc", backport: "sources.role.backport" };
  var kindWord = (release) => t(KIND_WORD[kindOf(release)]);
  // The release's version, from its own field or its label ("(v01.21)"), as "v1.21"; null when none.
  function versionOf(release) {
    const value = release.version || /\bv(\d+(?:\.\d+)+)\b/i.exec(release.label || "")?.[1];
    return value ? `v${version(value)}` : null;
  }
  function edition({ label, provider }) {
    const text = (label || "").replace(/\s*·\s*\d+ parts$/, "").trim();
    const split = text.lastIndexOf(" - ");
    const host2 = provider.toLowerCase().replace(/^www\./, "").slice(0, 4);
    const edition2 = split >= 0 && text.slice(split + 3).toLowerCase().startsWith(host2) ? text.slice(0, split) : text;
    return provider.toLowerCase().startsWith(edition2.toLowerCase()) ? "" : edition2;
  }
  // 1.0.2: a copy's own words for its row on the page: its label as its lister wrote it ("4.51 Base"), which tells copies
  // of one region apart, with its version and without its region (a column of its own); one that says no more than a
  // version leads with what it is ("Game v1.21").
  var REGION_WORD = /^(?:USA?|EU(?:R|ROPE)?|PAL|UK|JPN?|JAP(?:AN)?|ASIA|ASA|KOR(?:EA)?|KR|CHN?|CN|HKG?|WORLD|GLOBAL)\b\s*/;
  function copyName(release) {
    const shownVersion = versionOf(release);
    let said = edition(release).replace(/\s+-\s+direct$/i, "").replace(/\(?\bv\d+(?:\.\d+)+\b\)?/i, shownVersion ?? "").replace(REGION_WORD, "").trim();
    if (shownVersion && !said.includes(shownVersion)) said = `${said} ${shownVersion}`.trim();
    return !said || said === shownVersion ? `${kindWord(release)} ${said}`.trim() : said;
  }
  // The same between right-to-left words: one that starts with a number ("9.xx Base") is held together from its start.
  function copyNameIn(rtl, release) {
    const name = copyName(release);
    return rtl && /^[\x20-\x7e]/.test(name) ? `\u200E${name}\u200E` : name;
  }
  // Its format in a word or two (".exfat Image", "Archive"); nothing while it can't be told before the download.
  function copyFormat(release) {
    // (A backport's type is its kind, said elsewhere: here what it comes in.)
    const key = (isBackport(release) ? null : typeKey(release)) ?? KIND[release.format];
    return key ? t(key) : "";
  }
  var GATED = /* @__PURE__ */ new Set(["vikingfile", "buzzheavier"]);
  function access(release) {
    const first = release.parts?.[0]?.sources[0] ?? release;
    let kind;
    try {
      kind = sourceKind(first);
    } catch {
      return "browser";
    }
    // A source sent through TorBox (state/debrid.js) downloads in the app like a file link.
    if (kind === "direct" || kind === "manifest" || kind === "debrid") return "direct";
    // 0.5.1: a magnet link: its own section, downloadable through a debrid service only.
    if (kind === "torrent") return "torrent";
    return kind === "browser" || kind === "datanodes" || kind === "unavailable" || GATED.has(kind) ? "browser" : "page";
  }
  var SPEED = { "archive.org": "sources.speed.archive", mediafire: "sources.speed.mediafire", "overdrive cdn": "sources.cdnFastest" };
  var isCdnProvider = (provider) => /^overdrive\s*cdn$/i.test(provider ?? "");
  // A source as the gamer reads it: `name` leads with what they get ("Disk image · USA v1.10"), `detail`
  // says where from ("VikingFile · Backport · 2 parts"), `size` stands apart.
  function describeSource(release) {
    const parts = release.parts?.length;
    const region = regionName(regionOf(release));
    const shownVersion = versionOf(release);
    const said = [region, shownVersion].filter(Boolean).join(" ");
    const name = [formatOf(release), said || edition(release)].filter(Boolean).join(" \xB7 ");
    const group = release.unavailableReason ? "unavailable" : access(release);
    const host = group === "torrent" ? t("sources.torrent") : release.provider.replace(/^www\./, "");
    const speed = SPEED[release.provider.toLowerCase()];
    const detail2 = [
      host,
      release.debrid ? t("debrid.via").replace("TorBox", serviceName(release.debrid.service)) : null,
      isBackport(release) ? t("sources.role.backport") : isDlc(release) ? t("sources.role.dlc") : isUpdate(release) ? t("homebrew.badge.update") : null,
      parts ? t("sources.parts", { count: parts }) : null,
      speed ? t(speed) : null
    ].filter(Boolean).join(" \xB7 ");
    return {
      name,
      detail: detail2,
      host,
      size: release.sizeBytes ? formatBytes(release.sizeBytes) : null,
      group,
      reason: release.unavailableReason ?? null
    };
  }
  /** How captures on a browser source's host fare here: "works", "hard", "unknown"; null for other sources. */
  function captureStanding(release) {
    if (access(release) !== "browser") return null;
    return hostStanding(release.parts?.[0]?.sources[0] ?? release);
  }
  var version = (value) => {
    const parts = (value || "").replace(/^v/i, "").split(".").map(Number);
    while (parts.length > 1 && parts.at(-1) === 0) parts.pop();
    return parts.join(".");
  };
  var sameSize = (a, b) => Boolean(a && b) && Math.abs(a - b) <= a * 0.01;
  var partOf = ({ label, filename }) => /\bpart\s*(\d+)\b/i.exec(`${label || ""} ${filename || ""}`)?.[1] ?? "";
  var recordOf = (release) => (release.parts?.[0].sources[0] ?? release).record;
  var sameFormat = (a, b) => a.format === b.format || a.format === "binary" || b.format === "binary";
  function equivalent(a, b) {
    if (Boolean(a.parts) !== Boolean(b.parts) || a.parts?.length !== b.parts?.length || kindOf(a) !== kindOf(b)) return false;
    if (a.sha256 && b.sha256) return a.sha256 === b.sha256;
    const [ea, eb] = [edition(a).toLowerCase(), edition(b).toLowerCase()];
    if (ea && eb && ea !== eb) return false;
    if (a.version && b.version && version(a.version) !== version(b.version)) return false;
    if (a.sizeBytes && b.sizeBytes && !sameSize(a.sizeBytes, b.sizeBytes)) return false;
    if (!a.parts && (!sameFormat(a, b) || partOf(a) !== partOf(b))) return false;
    return sameSize(a.sizeBytes, b.sizeBytes) || Boolean(ea) && ea === eb && recordOf(a) !== void 0 && recordOf(a) === recordOf(b);
  }
  var GROUP_RANK = { direct: 0, page: 1, torrent: 2, browser: 3, unavailable: 4 };
  // 0.5.1: a torrent ranks after host pages with a debrid key set, after the browser without one.
  function groupRank(release) {
    const group = release.unavailableReason ? "unavailable" : access(release);
    return group === "torrent" && !activeService() ? GROUP_RANK.browser + 0.5 : GROUP_RANK[group];
  }
  var HEALTH_RANK = { ok: 0, flaky: 2 };
  // (From Overdrive 1.0.6.) The firmware major a source's label asks for ("USA 10.xx Base", "10.xx BackPort
  // 4.xx"): a backport runs from the lowest it names, anything else needs the highest. Null when it names none.
  function labelFirmware(release) {
    const named = [...(release.label || "").matchAll(/\b(\d{1,2})\.xx\b/gi)].map((match) => Number(match[1]));
    if (!named.length) return null;
    return isBackport(release) ? Math.min(...named) : Math.max(...named);
  }
  var hostRank = ({ provider }) => isCdnProvider(provider) ? 0 : provider.toLowerCase() === "archive.org" ? 1 : provider.toLowerCase() === "mediafire" ? 2 : 3;
  // The order sources are offered in: the game before its updates, add-ons and backports, what can be had before
  // what cannot, a link that answers now before one that just failed to and one the check found gone after
  // both (state/link-health.js), a browser host whose captures fail here with those, a disk image
  // (which mounts as it is) before an archive or an unknown format (which can turn out to be an extracted
  // folder dump), then the faster and healthier hosts, a browser host whose captures work before one not
  // tried yet.
  var ranked = (release, index) => {
    // Only the group and the capture standing are needed here, not the whole described source.
    const group = groupRank(release);
    const standing = captureStanding(release);
    return { release, index, group, rank: [
      kindOf(release) !== "game" ? 1 : 0,
      release.unavailableReason ? 1 : 0,
      release.linkHealth?.status === "dead" ? 1 : 0,
      // 0.5.1: a torrent without a debrid key is no link anyone here can use yet: after everything else.
      group > GROUP_RANK.browser && group < GROUP_RANK.unavailable ? 1 : 0,
      standing === "hard" ? 1 : 0,
      release.linkHealth?.status === "unreachable" ? 1 : 0,
      isImage(release) ? 0 : 1,
      hostRank(release),
      standing === "unknown" ? 1 : 0,
      group,
      HEALTH_RANK[release.health] ?? 1,
      release.source === "orbit" ? 0 : 1,
      release.requiresBrowser ? 1 : 0
    ] };
  };
  var compare = (a, b) => a.rank.reduce((order, value, i) => order || value - b.rank[i], 0) || a.index - b.index;
  // The best copy of the game itself; an update, add-on or backport only when a game has nothing else listed.
  function preferredRelease(releases) {
    return releases.map(ranked).sort(compare)[0]?.index ?? 0;
  }
  // Whether a source gets the game itself (1.0: every kind runs: image, folder dump, fake package, archive), leaving out
  // add-ons, backports, links found gone and sources listed as unavailable. `readyLinks`: how many of a game's do.
  function runsHere(release) {
    if (!release || release.unavailableReason || release.linkHealth?.status === "dead" || kindOf(release) !== "game") return false;
    // A torrent needs a debrid key before it is a link anyone here can use.
    if (access(release) === "torrent" && !activeService()) return false;
    return true;
  }
  var readyLinks = (releases) => (releases || []).filter((release) => runsHere(release)).length;
  // A source's kind as its plain pill says it (release-sets.js releaseType): "FPKG", ".exfat Image", "Folder Dump"…;
  // the key of its release.type.* string, null when it cannot be told before the download.
  function typeKey(release) {
    const type = release?.dumpType;
    if (type === "image") return `release.type.${release.imageFormat ?? "image"}`;
    if (type === "backport") return release.platform === "ps4" ? "release.type.ps4Backport" : "release.type.backport";
    if (type === "folder" || type === "fpkg") return `release.type.${type}`;
    return null;
  }
  // 0.5.1: every source's index in the order they are offered (ranked above), best first.
  function sourceOrder(releases) {
    return releases.map(ranked).sort(compare).map(({ index }) => index);
  }
  function fallbacks(releases, selected) {
    return !releases[selected] ? [] : releases.map(ranked).filter(({ release, index, group }) => index !== selected && group <= GROUP_RANK.page && equivalent(releases[selected], release)).sort(compare).map(({ release }) => release);
  }
  function sourceSections(releases) {
    const sections = ["direct", "page", "torrent", "browser", "update", "dlc", "backport", "unavailable"].map((group) => ({ group, items: [] }));
    releases.forEach((release, index) => {
      const { group } = describeSource(release);
      const kind = kindOf(release);
      const into = group === "unavailable" || kind === "game" ? group : kind;
      sections.find((section) => section.group === into).items.push({ release, index });
    });
    const links = ({ release }) => release.parts?.length ?? 1;
    sections.find((section) => section.group === "browser").items.sort((a, b) => links(a) - links(b));
    return sections.filter((section) => section.items.length);
  }

export { versionOf, access, captureStanding, copyFormat, copyName, copyNameIn, describeSource, fallbacks, isBackport, isCdnProvider, isDlc, isImage, isUpdate, kindWord, labelFirmware, preferredRelease, readyLinks, regionName, runsHere, sourceOrder, sourceSections, typeKey };
