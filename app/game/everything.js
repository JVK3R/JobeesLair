// 1.0.2: "Get everything": the game, its newest update and each of its add-ons in one press, queued in that order (the
// queue downloads one at a time, so the game is in before its update and add-ons; the console's installer needs the
// base game first). One copy of each: the newest update by its version, and for each add-on (told apart by its name)
// the best copy, best as the page orders them. Copies that need the console's browser come only when no other copy of
// that item can be had without it.

// 1.0.2 Pre Release 4: only what goes with the base copy and this console: an update or add-on whose files name another
// title ID than the base copy's (another edition) or another region, or system software newer than the console's, is
// left out (an install of it fails after the whole download), and the page says why in one line (`skipped`).

import { access, copyName, labelFirmware, sourceOrder, versionOf } from './sources.js';
import { kindOf, regionIn } from '../state/release-kind.js';
import { compareVersions } from '../state/installed-titles.js';
import { consoleFirmware } from '../state/firmware.js';

  var usable = (release) => release && !release.unavailableReason && release.linkHealth?.status !== "dead";
  var nameKey = (release) => copyName(release).toLowerCase().replace(/\bv\d+(?:\.\d+)*\b/g, "").replace(/\s+/g, " ").trim();
  // The title ID a file names in its label, name or link ("PPSA01234", "CUSA01234"), or null.
  var TITLE_ID = /(?:^|[^A-Za-z0-9])((?:PPSA|CUSA)\d{5})(?![0-9])/i;
  function titleIdOf(release) {
    const named = [release?.label, release?.filename, release?.url, ...(release?.parts ?? []).flatMap((part) => (part?.sources ?? []).flatMap((source2) => [source2?.filename, source2?.url]))];
    for (const text of named) {
      const match = TITLE_ID.exec(typeof text === "string" ? text : "");
      if (match) return match[1].toUpperCase();
    }
    return null;
  }
  /**
   * Why `release` can't go with the base copy on this console: ["title", {title}], ["region", {region}],
   * ["firmware", {firmware}], or null when nothing says it can't (unknown on either side goes).
   */
  function mismatch(release, { title, region, regionFor, here }) {
    const its = titleIdOf(release);
    if (title && its && its !== title) return ["title", { title: its }];
    const where = regionFor(release);
    if (region && where && where !== region && where !== "world" && region !== "world") return ["region", { region: where }];
    const need = labelFirmware(release);
    if (need !== null && need !== void 0 && here && here[0] < need) return ["firmware", { firmware: `${need}.xx` }];
    return null;
  }
  /**
   * What to queue after `base` (the game's copy the button would download), in order: the update, then the add-ons, as
   * { items: [{ release, index }], skipped: [{ release, reason: [kind, values] }] }. `titleId` is the game's (for a base
   * copy that names none), `firmware` the console's system software ("13.04") or null.
   */
  function everythingPlan(releases, base, { titleId = null, firmware = null } = {}) {
    const order = sourceOrder(releases);
    const regionFor = regionIn(releases);
    const fits = { title: titleIdOf(base) ?? (typeof titleId === "string" && titleId ? titleId.toUpperCase() : null), region: base ? regionFor(base) : null, regionFor, here: consoleFirmware(firmware) };
    const ranked = order.map((index) => ({ release: releases[index], index })).filter(({ release }) => usable(release) && release !== base);
    // Copies the app downloads itself first, then the browser's, each group in the page's order.
    const easy = (entry) => access(entry.release) === "browser" ? 1 : 0;
    ranked.sort((a, b) => easy(a) - easy(b));
    for (const entry of ranked) entry.reason = mismatch(entry.release, fits);
    let update = null, newest = null;
    for (const entry of ranked) {
      if (kindOf(entry.release) !== "update") continue;
      if (!newest || compareVersions(versionOf(entry.release), versionOf(newest.release)) === 1) newest = entry;
      if (entry.reason) continue;
      if (!update || compareVersions(versionOf(entry.release), versionOf(update.release)) === 1) update = entry;
    }
    const skipped = [];
    // A newer update that can't go is said, even when an older one that can is taken.
    if (newest?.reason && (!update || compareVersions(versionOf(newest.release), versionOf(update.release)) === 1)) skipped.push({ release: newest.release, reason: newest.reason });
    const addOns = /* @__PURE__ */ new Map(), refused = /* @__PURE__ */ new Map();
    for (const entry of ranked) {
      if (kindOf(entry.release) !== "dlc") continue;
      const key = nameKey(entry.release);
      if (entry.reason) {
        if (!refused.has(key)) refused.set(key, entry);
      } else if (!addOns.has(key)) addOns.set(key, entry);
    }
    for (const [key, entry] of refused) if (!addOns.has(key)) skipped.push({ release: entry.release, reason: entry.reason });
    const items = [...update ? [update] : [], ...addOns.values()].map(({ release, index }) => ({ release, index }));
    return { items, skipped };
  }
  /** The page's line for what was left out: "1 file left out: needs system software 13.xx or newer.", or "". */
  function skippedLine(t2, skipped, regionName = (region) => region) {
    if (!skipped?.length) return "";
    const [kind, values] = skipped[0].reason;
    const reason = t2(`download.everythingSkip.${kind}`, kind === "region" ? { region: regionName(values.region) ?? values.region } : values);
    return t2("download.everythingSkipped", { count: skipped.length, reason });
  }

export { everythingPlan, skippedLine, titleIdOf };
