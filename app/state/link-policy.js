// 1.0.2: how the download queue treats a file link, in one place: how many connections and how big a byte range each
// asks for, when a server's "come back later" (HTTP 429/503 with Retry-After) is honoured, and when a captured or
// resolved link has run out (signed links say so in their own address).

import { webURL } from './download-sources.js';

  var MiB = 1024 ** 2;
  // 0.5.8 (GitHub #13): TorBox's download servers (a host with a "tb-cdn" label, whatever its ending, or torbox.app)
  // stop answering a console that opens too many connections at once: 64 had a node refuse the console for over an
  // hour. 1.0.2: 8 connections of 128 MiB ranges (Overdrive's numbers, TorBox's 16 an address kept clear): a 50 GB game
  // is about 400 requests instead of 3,200 at 4 x 16 MiB, well under the ~550 after which tb-cdn starts answering 429.
  // AllDebrid's servers refuse ranges past 16 at once (HTTP 416), and an unlock may name fewer (max_chunks). Every
  // other host keeps 64.
  var CONNECTIONS = 64, TORBOX_CONNECTIONS = 8, ALLDEBRID_CONNECTIONS = 16;
  var RANGE_BYTES = 16 * MiB, TORBOX_RANGE_BYTES = 128 * MiB;
  function torboxCdn(url) {
    let host;
    try {
      host = webURL(url).host.toLowerCase();
    } catch {
      return false;
    }
    return host.split(".").some((label, i, all) => label === "tb-cdn" && i < all.length - 1) || host === "torbox.app" || host.endsWith(".torbox.app");
  }
  /**
   * The connections a download of `url` opens: its host's number, no more than the debrid answer's own cap
   * (`options.maxConnections`) or the player's choice in Settings (`limit`, null for Auto).
   */
  function connectionsFor(url, options = {}, limit = null) {
    let count = torboxCdn(url) ? TORBOX_CONNECTIONS : options?.debridService === "alldebrid" ? ALLDEBRID_CONNECTIONS : CONNECTIONS;
    const cap = Math.floor(Number(options?.maxConnections));
    if (cap >= 1) count = Math.min(count, cap);
    if (limit >= 1) count = Math.min(count, limit);
    return Math.max(1, count);
  }
  /** The byte range each connection asks for at a time. */
  var rangeBytesFor = (url) => torboxCdn(url) ? TORBOX_RANGE_BYTES : RANGE_BYTES;
  // The engine's own range size (network.hpp range_bytes), what a part of a set got before 1.0.2 Pre Release 4: the
  // queue passed no size for parts.
  var ENGINE_RANGE_BYTES = 32 * MiB;
  // The engine resumes a partial only with the range size its checkpoint was saved with (network.cpp: the .resume
  // file starts "P5RDL001", then the total and the range size as little-endian 64-bit numbers at 8 and 16). The
  // range size a partial at `destination` was saved with, or null when there is no readable checkpoint.
  var CHECKPOINT_MAGIC = "P5RDL001", CHECKPOINT_RANGE_AT = 16;
  function checkpointRangeBytes(fs, destination) {
    if (typeof fs?.readBytes !== "function" || !destination) return null;
    let head;
    try {
      head = fs.readBytes(`${destination}.resume`, 0, CHECKPOINT_RANGE_AT + 8);
    } catch {
      return null;
    }
    if (typeof head !== "string" || head.length < CHECKPOINT_RANGE_AT + 8 || head.slice(0, 8) !== CHECKPOINT_MAGIC) return null;
    let value = 0;
    for (let i = 7; i >= 0; i--) value = value * 256 + (head.charCodeAt(CHECKPOINT_RANGE_AT + i) & 255);
    // The engine takes 1 MiB to 256 MiB (network_api.cpp); anything else is not a size it wrote.
    return value >= MiB && value <= 256 * MiB ? value : null;
  }

  // 0.5.5 (GitHub issue #2): a server busy for a moment gets two more tries by itself, 3 then 10 minutes apart. 1.0.2: a
  // server that says when to come back (Retry-After, which the engine words "retry after N s", and TorBox's API) is
  // asked then instead, at least 5 seconds on, at most 5 minutes for a debrid service's servers (they say a minute or
  // two; longer means a stuck answer) and an hour for any other; with a time named, up to four tries.
  var RETRY_AFTER_MS = [3 * 6e4, 10 * 6e4];
  var NAMED_TRIES = 4;
  var DEBRID_WAIT_S = 300, MOST_WAIT_S = 3600, LEAST_WAIT_S = 5;
  /** The seconds a failure's server asked to wait, or null when it named none. */
  function retryAfterSeconds(error) {
    const own = Number(error?.retryAfter);
    if (Number.isFinite(own) && own > 0) return own;
    const named = /\bretry after (\d{1,6}) ?s\b/i.exec(String(error?.message ?? error ?? ""));
    return named ? Number(named[1]) : null;
  }
  /** How long before try number `tries` (0 first), or null when no more tries are due. */
  function retryWaitMs(tries, askedSeconds, debrid = false) {
    if (askedSeconds > 0) return tries < NAMED_TRIES ? Math.min(Math.max(askedSeconds, LEAST_WAIT_S), debrid ? DEBRID_WAIT_S : MOST_WAIT_S) * 1e3 : null;
    return tries < RETRY_AFTER_MS.length ? RETRY_AFTER_MS[tries] : null;
  }

  // Days since 1970-01-01 of a calendar date (the console's engine has no Date objects; state/clock.js works the same way).
  function daysFromCivil(year, month, day) {
    const y = month <= 2 ? year - 1 : year;
    const era = Math.floor(y / 400);
    const yoe = y - era * 400;
    const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  // "20261229T010203Z" (AWS and Google signatures) in ms, or null.
  function signedStamp(value) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value || "");
    if (!m) return null;
    const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 60) return null;
    return ((daysFromCivil(year, month, day) * 24 + hour) * 60 + minute) * 6e4 + second * 1e3;
  }
  function queryOf(url) {
    const at = url.indexOf("?");
    const params = /* @__PURE__ */ new Map();
    if (at < 0) return params;
    for (const pair of url.slice(at + 1).split("#")[0].split("&")) {
      const eq = pair.indexOf("=");
      const name = (eq < 0 ? pair : pair.slice(0, eq)).toLowerCase();
      let value = eq < 0 ? "" : pair.slice(eq + 1);
      try {
        value = decodeURIComponent(value);
      } catch {
      }
      if (name && !params.has(name)) params.set(name, value);
    }
    return params;
  }
  /**
   * When a signed link stops working, in ms, or null when its address doesn't say: S3-style X-Amz-Date + X-Amz-Expires
   * (R2, OVH, Wasabi, Backblaze), Google's X-Goog-Date + X-Goog-Expires, or an absolute Unix time in Expires / expires /
   * exp / e (CloudFront, many CDNs).
   */
  function linkExpiresAt(url) {
    if (typeof url !== "string") return null;
    const params = queryOf(url);
    for (const vendor of ["amz", "goog"]) {
      const signed = signedStamp(params.get(`x-${vendor}-date`));
      const life = Number(params.get(`x-${vendor}-expires`));
      if (signed !== null && Number.isFinite(life) && life > 0) return signed + life * 1e3;
    }
    for (const name of ["expires", "exp", "e"]) {
      const value = params.get(name);
      if (!/^\d{10}$/.test(value || "")) continue;
      const seconds = Number(value);
      if (seconds > 1.5e9 && seconds < 4e9) return seconds * 1e3;
    }
    return null;
  }
  // A link with less than a minute left counts as run out: a range asked for now could be refused halfway.
  var EXPIRY_MARGIN_MS = 6e4;
  var linkExpired = (url, now = Date.now()) => {
    const at = linkExpiresAt(url);
    return at !== null && at - EXPIRY_MARGIN_MS <= now;
  };

export { ALLDEBRID_CONNECTIONS, CONNECTIONS, ENGINE_RANGE_BYTES, RANGE_BYTES, RETRY_AFTER_MS, TORBOX_CONNECTIONS, TORBOX_RANGE_BYTES, checkpointRangeBytes, connectionsFor, linkExpired, linkExpiresAt, rangeBytesFor, retryAfterSeconds, retryWaitMs, torboxCdn };
