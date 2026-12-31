// 1.0.2: why the page's best copy is the best, in one line on its "Best copy" card (Copies.jsx): it runs on this
// console's firmware, its region, the whole game in one file or in parts, its link answering when checked, and that
// it downloads in the app (no browser step). Only what is true of it is said; nothing when nothing can be.

import { access, labelFirmware } from './sources.js';
import { consoleFirmware } from '../state/firmware.js';

  /**
   * The reasons for `release` as i18n keys with their values: [[key, values]], best first, at most `most` of them.
   * `firmware` is the console's system software ("13.04") or null; `region` the copy's region's name or null.
   */
  function bestReasons(release, { firmware = null, region = null, viaDebrid = false, most = 3 } = {}) {
    if (!release) return [];
    const reasons = [];
    const need = labelFirmware(release);
    const here = consoleFirmware(firmware);
    if (need !== null && here && here[0] >= need) reasons.push(["best.firmware", { firmware: `${here[0]}.${String(here[1]).padStart(2, "0")}` }]);
    if (release.linkHealth?.status === "active") reasons.push(["best.linkWorks", {}]);
    const parts = release.parts?.length ?? 0;
    reasons.push(parts > 1 ? ["best.parts", { count: parts }] : ["best.oneFile", {}]);
    if (viaDebrid || release.debrid) reasons.push(["best.debrid", {}]);
    else if (access(release) === "direct") reasons.push(["best.direct", {}]);
    if (region) reasons.push(["best.region", { region }]);
    return reasons.slice(0, most);
  }
  /** The card's line: "Runs on 13.04 · Link checked · One file" in the player's words. */
  var bestLine = (t2, release, options) => bestReasons(release, options).map(([key, values]) => t2(key, values)).join(" \u00B7 ");

export { bestLine, bestReasons };
