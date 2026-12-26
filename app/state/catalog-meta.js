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
//                                        c: cover URL, h: backdrop URL } } }

var META_PATH = "ps5/meta.jlx";
var NO_META = Object.freeze({ games: new Map() });
var TITLE_ID = /^(?:CUSA|PPSA)\d{5}$/;
var DATE = /^\d{4}-\d{2}-\d{2}$/;
// The hosts a picture of the builder's may come from: its own copies, Steam's and archive.org's.
var PICTURE_HOSTS = ["art.jobees.org", "cdn.cloudflare.steamstatic.com", "shared.akamai.steamstatic.com", "archive.org"];
var MAX_GAMES = 20000;

var text = (value, limit) => typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
function picture(value) {
  if (typeof value !== "string" || value.length > 1024) return "";
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || !PICTURE_HOSTS.some((name) => host === name || host.endsWith(`.${name}`))) return "";
    return url.href;
  } catch {
    return "";
  }
}

/** The document's games as id -> { publisher, developer, releaseDate, genres, summary, cover, hero }; anything else is dropped. */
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
    if (Object.keys(entry).length) games.set(id, entry);
  }
  return { games };
}

// A picture the console can't be sure to draw: Sony's (blocked on a jailbroken console's network, and never asked
// from it), or none.
var SONY_PICTURE = /^https:\/\/(?:image\.api\.playstation\.com|[a-z0-9-]+\.dl\.playstation\.net)\//i;
var unsure = (url) => !url || SONY_PICTURE.test(url);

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
  return game;
}

export { META_PATH, NO_META, applyMeta, parseMeta };
