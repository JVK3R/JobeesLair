// ../pub-game-store/native/downloads/errors.js
// reconstructed from the esbuild bundle in eboot.bin

import { t } from '../i18n/core.js';

  // 0.5.6: a finished file the engine can't vouch for any more ("no matching completion receipt") too.
  var STALE_PARTIAL = /partial file|checkpoint|completion receipt/i;
  var TASK = /^\w+\.\w+ \/.*?: /;
  var cause = (message) => message.replace(TASK, "");
  // A set's volume to download again: cut short, or (0.5.0 Pre Release 3) a copy of another part, which a
  // link captured for the wrong part gives (the RAR worker names both).
  var INCOMPLETE_PART = /Volume (\d+) of \d+ (?:looks incomplete|is a copy of part \d+)/;
  var COPIED_PART = /Volume (\d+) of \d+ is a copy of part (\d+)/;
  var SHORTFALL = /^Not enough space on (\S+): needs (.+?), (.+?) free(?:( after queued downloads)(?:: (.+))?)?$/;
  // 1.0.1: a package the console refused while its storage is short (state/download-queue.js roomFor).
  var INSTALL_SHORTFALL = /^Not enough space to install: needs (.+?), (.+?) free\b/;
  var CASES = [
    // 1.0.1: renamed or moved over FTP before Install (state/download-queue.js install); before every word below, as
    // the game's name never comes into it.
    [/^The package was moved or renamed\b/, "packageMoved", "installFromFiles"],
    // Cycle 2: the connection dropped again after the queue's own tries (state/download-queue.js NETWORK_DROP).
    [/^The connection kept dropping\b/, "connectionDrops", "checkThenResume"],
    // Cycle 2: the host's stand-in (state/download-queue.js NOT_GAME), and a server file whose size is far from its
    // listing's, which the engine refuses in its own words.
    [/^Not a game file\b/, "notGameFile", "otherSource"],
    // 12-30: a step that failed with nothing (state/download-queue.js): Retry takes it.
    [/^The download stopped without saying why\b/, "stoppedNoReason", "retryOrOtherSource"],
    [/expectedBytes does not match the server file size/, "sizeMismatch", "otherSource"],
    // 1.0.2: the console's own "no room" for an install (0x80B21104, PlayGo's NO_FREE_SPACE; 0x80A30002, the app
    // installer's NOSPACE), refused by its path and then by 127.0.0.1 (pkg_installer.c), with more free than the
    // package's size: the console wants more than that. Its code stays in the message for reports.
    [/\(0x(?:80b21104|80a30002)\)/i, "installNoRoom", "freeOrUsbInstall"],
    // 1.0.2: the console's other install refusals, by the code pkg_installer.c names (its English words stay in the log).
    [/\(0x(?:80b2100d|80b2100e|80b2116f)\)/i, "installBusy", "installAgain"],
    [/\(0x80b21121\)/i, "installOnline", "installAgain"],
    [/\(0x(?:80b21164|80b21167)\)/i, "installContentId", "otherSource"],
    [/\(0x80b2116a\)/i, "installNeedsBase", "installBaseFirst"],
    [/\(0x(?:80b2116e|80b21170)\)/i, "installVersion", "otherSource"],
    [/\(0x80a3000[13]\)/i, "installRefused", "retryOrOtherSource"],
    // Before STALE_PARTIAL: a full disk fails "write partial file".
    [/no space left|ENOSPC/i, "noSpace", "freeThenResume"],
    [/partial files were deleted/i, "partialDeleted", "restart"],
    [STALE_PARTIAL, "staleProgress", "restart"],
    [/file changed since this partial/i, "fileChanged", "restart"],
    [/needs more memory to extract/i, "archiveTooLarge", "otherSource"],
    // The engine's heap had no room for the extraction; a fresh launch frees it.
    [/not enough memory to extract/i, "noMemory", "reopenApp"],
    [/archive password/i, "archivePassword", "otherSource"],
    // A set's last volume ends where the archive goes on, or its first is not where it starts: the source lists
    // too few volumes, and downloading them again fails the same way. A lone archive the worker cannot open
    // fails with the same words; that one is downloaded again.
    [/^(?:Incomplete RAR archive or missing volume|Missing first RAR volume)\.$/, "missingParts", "otherSource", "set"],
    [/missing volume|damaged RAR|cannot read the RAR/i, "damaged", "restartFromZero"],
    [/browser verification/i, "needsBrowser", "openSource"],
    [/interrupted/i, "interrupted", "resume"],
    [/space/i, "noSpace", "freeThenRetry"],
    [/storage (disconnected|changed|identity)|reconnect|original storage root/i, "driveDisconnected", "reconnect"],
    // 0.5.5: TorBox's server failing (services/torbox.js MESSAGES) says so, not "server is busy".
    [/TorBox had a server error/, "torboxServer", "retryLater"],
    // 1.0.2: TorBox's 429 (services/torbox.js), which the queue tries again after the wait it named.
    [/TorBox asked to slow down/, "serverBusy", "retryLater"],
    // 1.0.2: Pixeldrain's captcha or free limit (state/download-sources.js HostRefused): another copy, never a retry.
    [/^Pixeldrain won't hand this file/, "hostRefused", "otherSource"],
    [/HTTP (404|410|403|401)\b/, "linkGone", "otherSource"],
    [/HTTP (429|5\d\d)\b/, "serverBusy", "retryLater"],
    // 1.0.1: a host the console can't look up is most often its DNS (a player's DNS blocker kept the GTA VI host away while
    // everything else worked, and "check the internet connection" sent him the wrong way); said as a may, since a console
    // with no network at all can't look anything up either.
    [/Could not resolve host/i, "dnsBlocked", "checkDns"],
    [/resolve|connect|timeout|timed out|unreachable|receiving data|SSL|network/i, "noConnection", "checkConnection"],
    [/SHA|hash|verification|mismatch|changed the resource|truncated/i, "damaged", "restartFromZero"]
  ];
  var PLAIN = /ShadowMount|from another source holds this name/;
  // 0.5.4: refusals a retry only meets again (the same bytes give the same answer), so the way on is another
  // source: the card and the game page offer that in place of Retry.
  var FINAL = ["archiveTooLarge", "archivePassword", "missingParts"];
  function explainError(error2, set = false) {
    const message = cause(error2);
    if (PLAIN.test(message)) return { title: message, action: "" };
    const copied = COPIED_PART.exec(message);
    if (copied) return { title: t("errors.partCopy", { part: copied[1], copy: copied[2] }), action: t("errors.action.retryPart") };
    const part = INCOMPLETE_PART.exec(message);
    if (part) return { title: t("errors.partIncomplete", { part: part[1] }), action: t("errors.action.retryPart") };
    const shortfall = SHORTFALL.exec(message);
    if (shortfall) {
      const [, root2, need, free, queued, holders] = shortfall;
      const action = t("errors.action.freeOrOtherDrive");
      return {
        title: t("errors.noSpaceOn", { root: root2, need, free, queued: queued ? "yes" : "no" }),
        action: holders ? `${action} ${holders}` : action
      };
    }
    const room = INSTALL_SHORTFALL.exec(message);
    if (room) return { title: t("errors.installNoSpace", { need: room[1], free: room[2] }), action: t("errors.action.freeThenInstall") };
    const known = CASES.find(([pattern, , , only]) => (!only || set) && pattern.test(message));
    // 0.5.6: without its own full stop, which downloads.problem puts between it and the action ("package.. Retry").
    if (!known) return { title: message.replace(/[.。।]\s*$/, ""), action: t("errors.action.retryOrOtherSource") };
    return { title: t(`errors.${known[1]}`), action: t(`errors.action.${known[2]}`), final: FINAL.includes(known[1]) };
  }
  var finalError = (error2, set = false) => Boolean(error2) && explainError(error2, set).final === true;

export { INCOMPLETE_PART, STALE_PARTIAL, cause, explainError, finalError };
