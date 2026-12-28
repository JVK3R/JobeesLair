// 1.0: the details the catalog lacks, from ps5/meta.jlx under the lists' home (JVK3R/JobeesLair-Lists). Its builder
// (tools/catalog/meta.mjs, run by that repository's workflow, never on a player's console or the maker's PC) asks the
// PlayStation Store and then Steam for the games whose publisher, release date, genres, summary or picture are
// missing, and lists only what is missing. Its pictures are the builder's own copies on art.jobees.org (a Store
// picture) or Steam's: a console never asks Sony for one.
//
// It fills; it never replaces. What the bundled catalog, a feed or the catalog's edits say stays; the edits apply
// after it (state/catalog.js), so a correction always wins.
//
//   { version: 1, games: { PPSA01234: { p: publisher, d: developer, r: "YYYY-MM-DD", g: [genres], s: summary,
//                                        c: cover URL, h: backdrop URL, x: [screenshot keys] } } }
//
// 1.0.1: `x` names the builder's copies of a game page's screenshots only Sony serves: slot n is
// art.jobees.org/ps5/<id>/shot<n>, the copy of the screenshot whose picture's key (shotKey) is x[n] ("" = none).

var META_PATH = "ps5/meta.jlx";
var NO_META = Object.freeze({ games: new Map() });
var TITLE_ID = /^(?:CUSA|PPSA)\d{5}$/;
var DATE = /^\d{4}-\d{2}-\d{2}$/;
// The hosts a picture of the builder's may come from: its own copies, Steam's and archive.org's.
var PICTURE_HOSTS = ["art.jobees.org", "cdn.cloudflare.steamstatic.com", "shared.akamai.steamstatic.com", "archive.org"];
var MAX_GAMES = 20000;
var SHOT_SLOTS = 4;
var ART_BASE = "https://art.jobees.org";

var text = (value, limit) => typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
// 1.0.1: read without URL, which the console's JavaScript does not have: 1.0's `new URL` threw there, so every copied
// cover and backdrop was dropped and players saw Sony's (blocked) instead.
var HTTPS_HOST = /^https:\/\/([a-z0-9.-]+)(?::\d{1,5})?(?:[/?#]|$)/i;
function picture(value) {
  if (typeof value !== "string" || value.length > 1024 || /[\s"<>\\\x00-\x1f\x7f]/.test(value)) return "";
  const host = HTTPS_HOST.exec(value)?.[1]?.toLowerCase();
  if (!host || !PICTURE_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return "";
  return value;
}

/** A Sony picture's key: the last 24 letters and digits of its folder and file name (the builder's tools/catalog/meta.mjs shotKey). */
function shotKey(url) {
  if (typeof url !== "string" || !SONY_PICTURE.test(url)) return null;
  const key = url.split(/[?#]/)[0].split("/").slice(-2).join("").replace(/[^A-Za-z0-9]/g, "").slice(-24);
  return key.length >= 8 ? key : null;
}

/** The document's games as id -> { publisher, developer, releaseDate, genres, summary, cover, hero, shots }; anything else is dropped. */
function parseMeta(document) {
  if (!document || document.version !== 1 || !document.games || typeof document.games !== "object") return NO_META;
  const games = new Map();
  for (const [id, raw] of Object.entries(document.games)) {
    if (games.size >= MAX_GAMES) break;
    if (!TITLE_ID.test(id) || !raw || typeof raw !== "object") continue;
    const entry = {};
    const publisher = text(raw.p, 120), developer = text(raw.d, 120), summary = text(raw.s, 600);
    if (publisher) entry.publisher = publisher;
    if (developer) entry.developer = developer;
    if (typeof raw.r === "string" && DATE.test(raw.r)) entry.releaseDate = raw.r;
    const genres = Array.isArray(raw.g) ? [...new Set(raw.g.map((genre) => text(genre, 40)).filter(Boolean))].slice(0, 8) : [];
    if (genres.length) entry.genres = genres;
    if (summary) entry.summary = summary;
    const cover = picture(raw.c), hero = picture(raw.h);
    if (cover) entry.cover = cover;
    if (hero) entry.hero = hero;
    const shots = Array.isArray(raw.x) ? raw.x.slice(0, SHOT_SLOTS).map((key) => (typeof key === "string" && /^[A-Za-z0-9]{8,24}$/.test(key) ? key : "")) : [];
    if (shots.some(Boolean)) entry.shots = shots;
    if (Object.keys(entry).length) games.set(id, entry);
  }
  return { games };
}

// A picture the console can't be sure to draw: Sony's (blocked on a jailbroken console's network, and never asked
// from it), or none.
var SONY_PICTURE = /^https:\/\/(?:image\.api\.playstation\.com|[a-z0-9-]+\.dl\.playstation\.net)\//i;
// 1.0.1: hosts that answer no more, which the catalog still names: the spectrum library's covers (gone) and
// archive.org's PS4 icon set (403 since late December). A cover from them counts as none (tools/catalog/meta.mjs too).
var DEAD_PICTURE = /^https:\/\/(?:cover\.spectrumlibrary\.online\/|archive\.org\/download\/ps4-fpkg-collection-english-icons\/)/i;
var unsure = (url) => !url || SONY_PICTURE.test(url) || DEAD_PICTURE.test(url);

/** Fills what `game` lacks from its meta entry; returns the game. Its own values stay. */
function applyMeta(game, entry) {
  if (!entry) return game;
  for (const key of ["publisher", "developer"]) if (entry[key] && !game[key]) game[key] = entry[key];
  if (entry.releaseDate && !game.releaseDate) {
    game.releaseDate = entry.releaseDate;
    game.year = Number(entry.releaseDate.slice(0, 4));
  }
  if (entry.genres && !game.genres?.length) game.genres = [...entry.genres];
  if (entry.cover || entry.hero) {
    const art = { ...game.art ?? {} };
    // A cover only Sony serves gives way to the builder's copy; the store's stays behind it, for a network that
    // reaches Sony.
    if (entry.cover && unsure(art.cover) && (art.coverFallbacks ?? []).every(unsure)) {
      art.coverFallbacks = [...new Set([art.cover, ...art.coverFallbacks ?? []].filter(Boolean))].slice(0, 2);
      if (!art.coverFallbacks.length) delete art.coverFallbacks;
      art.cover = entry.cover;
    }
    if (entry.hero && unsure(art.hero)) art.hero = entry.hero;
    game.art = art;
  }
  if (entry.summary) game.metaSummary = entry.summary;
  if (entry.shots) game.shotCopies = entry.shots;
  return game;
}

/** A page's screenshots with each one only Sony serves swapped for the builder's copy, when there is one. */
function withShotCopies(game, shots) {
  const copies = game?.shotCopies;
  if (!copies?.length || !Array.isArray(shots)) return shots;
  return shots.map((shot) => {
    // A feed's or the edits' page may list its screenshots as plain addresses.
    const slot = copies.indexOf(shotKey(typeof shot === "string" ? shot : shot?.url));
    if (slot < 0) return shot;
    const url = `${ART_BASE}/ps5/${game.id}/shot${slot}`;
    return typeof shot === "string" ? url : { ...shot, url, thumb: url };
  });
}

export { META_PATH, NO_META, applyMeta, parseMeta, shotKey, withShotCopies };
