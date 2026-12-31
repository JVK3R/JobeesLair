// Jobee'sLair 1.0.2: what a catalog file is (the game, an update, DLC, a backport) and which region's. Every release
// in the catalog has the category "game", so both are read from its label ("EUR 4.51 DLC (@someone) - Vikingfile
// part 2", "USA 9.xx Update 01.003 - 1fichier", "USA 7.xx Game (v01.000)(DLC) - Gofile"): the game's page lists its
// files by them, and only the game itself is ever downloaded as the game or counts it as installed.

  // The label without its host ("... - Vikingfile part 2") or what stands in for one, its part and its uploader.
  var words = (release) => String(release?.label ?? "").replace(/@\S+/g, " ");
  var DLC = /\b(?:DLCs?|add-?ons?|season\s*pass)\b/i;
  var UPDATE = /\b(?:updates?|patch(?:es)?|hotfix)\b/i;
  // The game itself is in it, whatever else is: named so, or a dump or a base of it.
  var GAME = /\b(?:game|full|base|dump)\b/i;
  // "+ DLC", "with all DLC", "incl. DLC", "DLCs merged": added to something, so not on its own.
  var ADDED = /(?:\+|\bwith|\bincl(?:\.|uding|udes)?|&|\band)\s*(?:the\s+|all\s+)?(?:DLCs?|add-?ons?|updates?|patch)\b|\b(?:DLCs?|updates?)\s+(?:merged|included|unlocked)\b/i;

  // Its region and firmware, then an update or DLC at once: that is what the file is.
  var EXTRA_FIRST = /^\W*(?:(?:USA?|EUR?|JPN?|JAP|ASIA|HKG?|KOR)\b\W*)?(?:v?[\dx.]+\s+)?(?:updates?|patch|DLCs?)\b/i;

  /** "game", "update", "dlc" or "backport". A category the catalog does give (a feed's "dlc", say) is believed. */
  function kindOf(release) {
    const label = words(release);
    const given = String(release?.category ?? "").toLowerCase();
    if (/^(?:dlc|addon|add-on)$/.test(given)) return "dlc";
    if (/^(?:update|patch)$/.test(given)) return "update";
    if (given === "backport") return "backport";
    // Any backport is one, "Game DUMP ... Backport 4.xx" too: the download queue puts what it holds over the game.
    if (/\bback\s*port\b/i.test(label)) return "backport";
    // "Game Update v1.03" and "DLC Pack for Full Game" name the game they are for, and "Update 1.05 + DLC" is no game.
    const own = label.replace(/\bgame\s+(?=(?:updates?|patch)\b)/gi, "").replace(/\bfor\s+(?:the\s+)?(?:full\s+|base\s+)?game\b/gi, "");
    const whole = GAME.test(own) || ADDED.test(own) && !EXTRA_FIRST.test(own);
    if (whole) return "game";
    // With both named, the one named first.
    const dlc = label.search(DLC), update = label.search(UPDATE);
    if (dlc >= 0 && (update < 0 || dlc < update)) return "dlc";
    if (update >= 0) return "update";
    // 12-30: a label that names nothing but its host ("Mediafire", "Viki") says nothing: the file name in its link
    // may ("All_30DLCs_Psykzhack.rar", Mortal Kombat 1's, listed with the whole game's size: the queue took it for the
    // game and every console that picked it failed).
    if (!/\b(?:back\s*port|base|game|full|dump|update|patch)\b/i.test(label)) {
      const name = linkName(release);
      if (NAMED_DLC.test(name) && !GAME.test(name)) return "dlc";
      if (NAMED_UPDATE.test(name) && !GAME.test(name)) return "update";
    }
    return "game";
  }
  // The file name a link ends in, its separators read as spaces ("All_30DLCs_Psykzhack.rar" -> "All 30DLCs Psykzhack rar").
  function linkName(release) {
    const url = String(release?.url ?? "");
    const path = url.replace(/^[a-z]+:\/\/[^/]*/i, "").split(/[?#]/)[0];
    const last = path.split("/").filter((part) => part && !/^(?:file|f|d|download|view)$/i.test(part)).pop() ?? "";
    let name = last;
    try {
      name = decodeURIComponent(last);
    } catch {
    }
    return /\.[a-z0-9]{2,5}$/i.test(name) ? name.replace(/[_.+\-\[\]()]+/g, " ") : "";
  }
  // In a file name a count may run into the word ("30DLCs"), so only letters around it count.
  var NAMED_DLC = /(?<![a-z])(?:DLCs?|add-?ons?|season\s*pass)(?![a-z])/i;
  var NAMED_UPDATE = /(?<![a-z])(?:updates?|patch(?:es)?|hotfix)(?![a-z])/i;
  /** What a copy of the game has in it besides the game. */
  function includes(release) {
    if (kindOf(release) !== "game") return { dlc: false, update: false };
    const label = words(release);
    return { dlc: DLC.test(label), update: UPDATE.test(label) };
  }

  var REGIONS = { us: "USA?", eu: "EU(?:R|ROPE)?|PAL", jp: "JPN?|JAP(?:AN)?", asia: "ASIA|ASA", kr: "KOR(?:EA)?|KR", hk: "HKG?", cn: "CHN|CN", uk: "UK", world: "WORLD|GLOBAL" };
  // In capitals, on its own, before the host: "Among Us" is a name and "USA" a region.
  var TAGS = Object.entries(REGIONS).map(([region, tag]) => [region, new RegExp(`(?:^|[^A-Za-z])(?:${tag})(?![A-Za-z])`)]);
  /** The region a label names ("us", "eu", "jp", ...), or null. */
  function regionOf(release) {
    const label = words(release);
    let first = null, at = Infinity;
    for (const [region, tag] of TAGS) {
      const match = tag.exec(label);
      if (match && match.index < at) [first, at] = [region, match.index];
    }
    return first;
  }
  /**
   * The region of each of a game's files: its label's, or, for one that names none, the game's when every file that
   * does names the same one (a title ID is one region's), else null.
   */
  function regionIn(releases) {
    const named = new Set((releases ?? []).map(regionOf).filter(Boolean));
    const only = named.size === 1 ? [...named][0] : null;
    return (release) => regionOf(release) ?? only;
  }

export { includes, kindOf, regionIn, regionOf };
