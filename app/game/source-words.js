// What a source's row says besides its name, on the page (Copies.jsx) and in the full list (SourcePicker.jsx): the
// groups' names and notes, how its link stands, and why one can't be had.

import { captureStanding } from './sources.js';
import { heldByTorBox } from '../state/debrid.js';
import { colors } from '../ui/colors.js';
import { GREEN } from '../ui/joui.jsx';

  var SECTION = {
    direct: { title: "sources.section.direct", icon: "download" },
    page: { title: "sources.section.page", icon: "download", note: "sources.section.pageNote" },
    // 0.5.1: magnet links, through the debrid service (its note says to add a key when there is none).
    torrent: { title: "sources.section.torrent", icon: "zap", note: "sources.section.torrentNote" },
    browser: { title: "sources.section.browser", icon: "external" },
    update: { title: "kind.update", icon: "download", note: "tips.dlc.action" },
    dlc: { title: "sources.section.dlc", icon: "download", note: "sources.section.dlcNote" },
    backport: { title: "sources.section.backport", icon: "layers", note: "sources.section.backportNote" },
    unavailable: { title: "links.section.dead", icon: "alert", note: "links.section.deadNote" }
  };
  // Red enough to read as a fault on the dark room, soft enough for small words.
  var BAD = "#ff6b72";
  // A source's link tag (state/link-health.js): "Offline" while its host does not answer, "Broken link" in red when the
  // check found it gone (still listed, last, and can still be picked).
  function linkBadge(t2, release) {
    if (release.linkHealth?.status === "dead") return { text: t2("links.badge.dead"), ink: BAD, line: BAD };
    if (release.linkHealth?.status === "unreachable") return { text: t2("links.badge.unreachable"), ink: colors.fg, line: colors.subtle };
    return null;
  }
  // Why an unavailable source is: what its link answered (which part, in a set), or the catalog's own reason.
  function deadDetail(t2, release, host) {
    const health = release.linkHealth;
    if (health?.status === "dead") {
      const part = health.part ? String(health.part) : null;
      if (health.code === "removed") return part ? t2("links.dead.partRemoved", { host, part }) : t2("links.dead.removed", { host });
      // 0.5.5: found gone by other players' downloads (state/shared-links.js), not by this console.
      if (health.code === "shared") return part ? t2("links.dead.partShared", { host, part }) : t2("links.dead.shared", { host });
      // 1.0.2: the link's first bytes are a web page, or not the file its name says (state/link-health.js contentVerdict).
      if (health.code === "page") return part ? t2("links.dead.partPage", { host, part }) : t2("links.dead.page", { host });
      if (health.code === "fake") return part ? t2("links.dead.partFake", { host, part }) : t2("links.dead.fake", { host });
      return part ? t2("links.dead.part", { host, part, code: String(health.code) }) : t2("links.dead.code", { host, code: String(health.code) });
    }
    return [host, release.unavailableReason].filter(Boolean).join(" \xB7 ");
  }
  // "TorBox Instant": TorBox holds this source's file already, so it starts at once (state/debrid.js).
  var instantBadge = (t2, release) => heldByTorBox(release) === true ? { text: t2("debrid.instant"), ink: colors.accentHi, line: colors.accentHi } : null;
  // A browser source's host on this console (state/capture-hosts.js): green when its captures finish, red when they
  // fail; nothing while it is untried.
  function captureBadge(t2, release) {
    const standing = captureStanding(release);
    if (standing === "works") return { text: t2("capture.badge.works"), ink: GREEN, line: GREEN };
    if (standing === "hard") return { text: t2("capture.badge.hard"), ink: BAD, line: BAD };
    return null;
  }
  // A row's second line: where from, or why to think twice (gone, not answering).
  function rowDetail(t2, release, detail, host) {
    if (release.linkHealth?.status === "dead") return deadDetail(t2, release, host);
    if (release.linkHealth?.status === "unreachable") {
      const part = release.linkHealth.part;
      return part ? t2("links.unreachable.partDetail", { host, part: String(part) }) : t2("links.unreachable.detail", { host });
    }
    return detail;
  }
  // What "Check link health" says under its name: what it does, how far it got, or what it found.
  function checkDetail(t2, progress) {
    if (!progress?.manual) return t2("links.check.detail");
    if (progress.state === "waiting") return t2("links.check.waiting");
    if (progress.state === "checking") return t2("links.check.checking", { done: Math.min(progress.done + 1, Math.max(progress.total, 1)), total: Math.max(progress.total, 1) });
    const summary = progress.summary;
    if (!summary) return t2("links.check.failed");
    const unchecked = summary.skipped + summary.unknown;
    if (!summary.active && !summary.unreachable && !summary.dead && !unchecked) return t2("links.check.nothing");
    return [t2("links.check.summary", summary), unchecked ? t2("links.check.skipped", { count: unchecked }) : null].filter(Boolean).join(" \xB7 ");
  }
  var checking = (progress) => Boolean(progress?.manual) && (progress.state === "waiting" || progress.state === "checking");

export { BAD, SECTION, captureBadge, checkDetail, checking, deadDetail, instantBadge, linkBadge, rowDetail };
