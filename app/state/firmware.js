// The system software a game asks for (its sce_sys/param.json requiredSystemSoftwareVersion) against the
// console's own, for the backport tag in the source picker and the folder checks in the queue.
// 1.0.2: and what a game's files say they need in their labels ("USA 10.xx Base"), for the catalog's "Runs on my
// firmware" filter (state/catalog.js, data/firmware.js).

import { t } from '../i18n/core.js';
import { kindOf } from './release-kind.js';

  // "0x1270000000000000" as [12, 70], or null.
  function requiredFirmware(value) {
    const match = /^0x([0-9]{2})([0-9]{2})[0-9a-f]{12}$/i.exec(typeof value === "string" ? value.trim() : "");
    return match ? [Number(match[1]), Number(match[2])] : null;
  }
  // The console's system software ("13.60", "13.6", "13.600") as [13, 60], or null.
  function consoleFirmware(text) {
    const match = /(\d+)\.(\d+)/.exec(typeof text === "string" ? text : "");
    return match ? [Number(match[1]), Number(match[2].padEnd(2, "0").slice(0, 2))] : null;
  }
  var firmwareText = ([major, minor]) => `${major}.${String(minor).padStart(2, "0")}`;
  // Whether `required` is newer than `current`.
  var newerFirmware = (required, current) => (required[0] - current[0] || required[1] - current[1]) > 0;
  // What a title asks for, from the files Jobee'sLair can read: the copy of sce_sys ShadowMount keeps for
  // every title it installed (/user/app/<TITLE_ID>/sce_sys), else a downloaded game folder of it.
  function titleRequirement(fs, titleId, jobs = []) {
    const candidates = [
      `/user/app/${titleId}/sce_sys/param.json`,
      ...jobs.filter((job2) => (job2.installedTitleId ?? job2.consoleTitleId ?? job2.titleId) === titleId && job2.role !== "backport" && job2.artifact?.destination).map((job2) => `${job2.artifact.destination}/sce_sys/param.json`)
    ];
    for (const path of candidates) {
      try {
        const required = requiredFirmware(JSON.parse(fs.readFile(path)).requiredSystemSoftwareVersion);
        if (required) return required;
      } catch {
      }
    }
    return null;
  }
  /**
   * The backport tag for a game: "notNeeded" when the console's system software is at least what the game
   * asks for, "recommended" when it is older, "unknown" when either is unknown (the game is not installed
   * or downloaded yet, or the console did not say). `text` is the tag's sentence.
   */
  function backportAdvice({ fs, titleId, firmware, jobs }) {
    const required = titleRequirement(fs, titleId, jobs);
    const current = consoleFirmware(firmware);
    const key = !required || !current ? "unknown" : newerFirmware(required, current) ? "recommended" : "notNeeded";
    const params = { required: required ? firmwareText(required) : "", current: current ? firmwareText(current) : "" };
    return { key, ...params, text: t(`sources.backport.${key}`, params) };
  }

  /**
   * The firmware a file's label names, as its major number ("USA 10.xx Base" 10): the highest it names, a backport's
   * lowest. null when it names none. The game page's rule for its firmware tip (game/sources.js labelFirmware).
   */
  function labelFirmware(release) {
    const named = [...String(release?.label || "").matchAll(/\b(\d{1,2})\.xx\b/gi)].map((match) => Number(match[1]));
    if (!named.length) return null;
    return kindOf(release) === "backport" ? Math.min(...named) : Math.max(...named);
  }
  /**
   * The lowest firmware a game's files need, by their labels: over its game files and backports that can still be had
   * (updates and add-ons run nothing by themselves). null when it is not known (a file names none); undefined when
   * there is no such file.
   */
  function gameFirmware(releases) {
    let lowest;
    for (const release of releases ?? []) {
      if (!release || release.unavailableReason) continue;
      const kind = kindOf(release);
      if (kind !== "game" && kind !== "backport") continue;
      const need = labelFirmware(release);
      if (need === null) return null;
      lowest = lowest === void 0 ? need : Math.min(lowest, need);
    }
    return lowest;
  }
  /** Two lists' needs as one (gameFirmware's values): unknown if either is, the lower else; a missing one adds nothing. */
  var bothFirmware = (a, b) => a === void 0 ? b : b === void 0 ? a : a === null || b === null ? null : Math.min(a, b);
  /**
   * Whether a game that needs firmware `need` (a major number, or null when unknown) runs on firmware `current`
   * ([major, minor], or null when unknown): as the game page says, it needs newer only when the console's major is
   * lower. Unknown on either side runs.
   */
  var runsOnFirmware = (need, current) => need == null || !current || current[0] >= need;

export { backportAdvice, bothFirmware, consoleFirmware, firmwareText, gameFirmware, labelFirmware, newerFirmware, requiredFirmware, runsOnFirmware, titleRequirement };
