// Builds ps5/meta.jlx in the lists clone (tools/catalog/lists-dir.mjs): the details the PS5 catalog lacks, for the app's
// sorting, filters and pages (app/state/catalog-meta.js reads it). Added in 1.0.
//
//   node tools/catalog/meta.mjs          (from the repository root, Node 20+; JVK3R/JobeesLair-Lists' workflow runs it)
//
// It runs on GitHub's machines only. It asks Sony's store, and no Sony address may be asked from the maker's own network.
//
// For every game the app lists (the bundled catalog and the live one) whose publisher, release date, genres, summary
// or picture is missing:
//   1. the PlayStation Store's catalog API (the one tools/catalog/ratings.mjs asks), by title ID: publisher, release
//      date, genres (the store's own names, as the catalog's are), its short description, and its cover;
//   2. Steam, when the store doesn't know the game: by its exact name only (no near guesses), the same details plus the
//      developer and Steam's pictures.
// A cover only Sony serves can't show on a jailbroken console's network, and a console must never ask Sony for one
// anyway: the store's own resized copy is fetched here and handed to art.jobees.org (tools/art, a Worker and its R2
// bucket), when ART_KEY is set. The console then loads it from there.
//
// Answers are kept in ps5/meta-record.json and asked again after STALE_DAYS (NONE_DAYS for a game nobody knew), a slice
// a run, so the 3-hourly workflow keeps up without asking for everything each time. meta.jlx lists only what a game
// lacks, to stay small for the console to read.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STORE = (id) => `https://m.np.playstation.com/api/catalog/v2/titles/${id}_00/concepts?country=US&language=en&age=999`;
const STEAM_SEARCH = (name) => `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&l=english&cc=US`;
const STEAM_APP = (app) => `https://store.steampowered.com/api/appdetails?appids=${app}&l=english&cc=US`;
export const ART_BASE = 'https://art.jobees.org';
const STALE_DAYS = 30, NONE_DAYS = 14, STORE_PER_RUN = 800, STEAM_PER_RUN = 120, ART_PER_RUN = 1500, SUMMARY = 220;
const COVER_WIDTH = 440, HERO_WIDTH = 1280, SHOT_WIDTH = 960;
// 1.0.1: a game page's screenshots only Sony serves, at most SHOTS a game, copied as /ps5/<id>/shot0.. in the order first
// copied. The meta entry's `x` names each copy by its picture's key (shotKey), so the app matches a screenshot by its own
// address and a page whose screenshots change never shows a wrong one.
const SHOTS = 4;
// A picture's key: the last 24 letters and digits of its folder and file name (the store's hashed names, the older
// ".../FREE_CONTENT<id>/PREVIEW_SCREENSHOT1_49519.jpg" and ".../1.jpg" ones alike); a key only has to differ from the
// same game's other screenshots.
export function shotKey(url) {
  if (typeof url !== 'string' || !SONY.test(url)) return null;
  const key = url.split(/[?#]/)[0].split('/').slice(-2).join('').replace(/[^A-Za-z0-9]/g, '').slice(-24);
  return key.length >= 8 ? key : null;
}
const TITLE_ID = /^(?:CUSA|PPSA)\d{5}$/;
const SONY = /^https:\/\/(?:image\.api\.playstation\.com|[a-z0-9-]+\.dl\.playstation\.net)\//i;
const STORE_IMAGE = /^https:\/\/image\.api\.playstation\.com\/[^?#\s"]+$/;
const COVERS = ['MASTER', 'GAMEHUB_COVER_ART', 'PORTRAIT_BANNER'];
// Steam's genre names as the store's (the catalog's own); the rest (Free to Play, Early Access...) are not genres.
const STEAM_GENRES = { Action: 'Action', Adventure: 'Adventure', RPG: 'Role Playing Games', Racing: 'Driving/Racing', Simulation: 'Simulation', Strategy: 'Strategy', Sports: 'Sport', Casual: 'Casual', Indie: 'Indie' };
const DAY = 864e5;

const clean = (value) => String(value ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
/** A summary of at most SUMMARY characters, cut at a word. */
export function summaryOf(value) {
  const text = clean(value);
  if (text.length <= SUMMARY) return text;
  const cut = text.slice(0, SUMMARY - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), SUMMARY / 2)).replace(/[\s,.;:]+$/, '')}…`;
}
const day = (value) => /^(\d{4}-\d{2}-\d{2})/.exec(String(value ?? ''))?.[1] ?? '';

/** The details in a store answer (the concepts API's first concept), or { none: true }. */
export function fromConcept(body) {
  const concept = Array.isArray(body) ? body[0] : null;
  if (!concept || concept.errorCode) return { none: true };
  const out = {};
  if (concept.publisherName) out.p = clean(concept.publisherName).slice(0, 120);
  const date = day(concept.releaseDate?.date ?? concept.releaseDate);
  if (date && !date.startsWith('1970') && !date.startsWith('2099')) out.r = date;
  const genres = (concept.localizedGenres ?? []).map((genre) => clean(genre?.value)).filter(Boolean);
  if (genres.length) out.g = [...new Set(genres)].slice(0, 6);
  const descriptions = concept.descriptions ?? [];
  const text = descriptions.find((item) => item?.type === 'SHORT')?.desc || descriptions.find((item) => item?.type === 'LONG')?.desc;
  if (text) out.s = summaryOf(text);
  const images = concept.media?.images ?? [];
  const cover = COVERS.flatMap((type) => images.filter((image) => image?.type === type && STORE_IMAGE.test(image.url)).map((image) => image.url))[0];
  if (cover) out.storeCover = cover;
  return Object.keys(out).length ? out : { none: true };
}

const normal = (name) => String(name ?? '').toLowerCase().replace(/[™®©]/g, '').replace(/\b(ps4|ps5|playstation\s*[45]|edition|remastered|definitive|deluxe|standard)\b/g, '').replace(/[^a-z0-9]+/g, '');
/** Steam's app for this exact name, from a store search answer, or null. */
export function steamMatch(title, search) {
  const want = normal(title);
  if (want.length < 3) return null;
  return (search?.items ?? []).find((item) => item?.type === 'app' && normal(item.name) === want)?.id ?? null;
}
/** The details in a Steam appdetails answer for `app`, or { none: true }. */
export function fromSteam(app, body) {
  const data = body?.[app]?.success ? body[app].data : null;
  if (!data) return { none: true };
  const out = { steam: Number(app) };
  if (data.developers?.[0]) out.d = clean(data.developers[0]).slice(0, 120);
  if (data.publishers?.[0]) out.p = clean(data.publishers[0]).slice(0, 120);
  const released = Date.parse(data.release_date?.date ?? '');
  if (!data.release_date?.coming_soon && Number.isFinite(released)) out.r = new Date(released).toISOString().slice(0, 10);
  const genres = [...new Set((data.genres ?? []).map((genre) => STEAM_GENRES[genre?.description]).filter(Boolean))];
  if (genres.length) out.g = genres.slice(0, 6);
  if (data.short_description) out.s = summaryOf(data.short_description);
  out.c = `https://cdn.cloudflare.steamstatic.com/steam/apps/${app}/library_600x900.jpg`;
  out.h = `https://cdn.cloudflare.steamstatic.com/steam/apps/${app}/library_hero.jpg`;
  return out;
}

// A picture from a host that answers no more (the app's state/catalog-meta.js DEAD_PICTURE) is no picture.
const DEAD = /^https:\/\/(?:cover\.spectrumlibrary\.online\/|archive\.org\/download\/ps4-fpkg-collection-english-icons\/)/i;
const sure = (url) => Boolean(url) && !SONY.test(url) && !DEAD.test(url);
/** What a catalog game lacks: { p, r, g, s, c, h } flags. */
export function lacks(game, summary) {
  const art = game.art ?? {};
  return {
    p: !game.publisher, d: !game.developer, r: !game.releaseDate, g: !(game.genres ?? []).length, s: !summary,
    c: !sure(art.cover) && !(art.coverFallbacks ?? []).some(sure), h: !sure(art.hero),
  };
}

/** One game's meta entry: what it lacks, from its record (store first, Steam after; art.jobees.org's copy for a cover).
 *  `shots`: the keys of the game's Sony-only screenshots now; the copies of those listed in `x` by slot. */
export function entryFor(need, record, shots = []) {
  const store = record?.store && !record.store.none ? record.store : {}, steam = record?.steam && !record.steam.none ? record.steam : {};
  const out = {};
  for (const key of ['p', 'r', 'g', 's']) if (need[key] && (store[key] ?? steam[key])) out[key] = store[key] ?? steam[key];
  if (need.d && steam.d) out.d = steam.d;
  if (need.c) {
    const copy = record?.art?.cover && `${ART_BASE}/ps5/${record.art.cover.id}/cover`;
    if (copy || steam.c) out.c = copy || steam.c;
  }
  if (need.h) {
    const copy = record?.art?.hero && `${ART_BASE}/ps5/${record.art.hero.id}/hero`;
    if (steam.h || copy) out.h = steam.h || copy;
  }
  const slots = (record?.shots ?? []).map((shot) => shot?.key ?? null);
  if (shots.some((key) => slots.includes(key))) out.x = slots.map((key) => (key && shots.includes(key) ? key : ''));
  return out;
}

/** The keys of a page's screenshots that only Sony serves, in page order. */
export function sonyShots(shots) {
  return [...new Set((Array.isArray(shots) ? shots : []).map((shot) => shotKey(shot?.url ?? shot)).filter(Boolean))];
}

// ---- asking -------------------------------------------------------------------------------------------------------

async function getJson(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (response.status === 404) return { missing: true };
      // A refusal is respected: the source is skipped for this run, never worked around.
      if (response.status === 401 || response.status === 403) return { refused: response.status };
      if (response.status === 429 || response.status >= 500) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) return { failed: response.status };
      return { body: await response.json() };
    } catch (error) {
      if (attempt === 3) return { failed: error.message };
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

async function pool(items, workers, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: workers }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

/** A picture only Sony serves, resized by the store, handed to art.jobees.org as the game's cover or hero (backdrop).
 *  True when it is there. Run only on GitHub Actions (main's `offline`). */
async function copyPicture(id, kind, url, key) {
  const width = kind === 'hero' ? HERO_WIDTH : kind.startsWith('shot') ? SHOT_WIDTH : COVER_WIDTH;
  const response = await fetch(`${url.split('?')[0]}?w=${width}&thumb=false`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) return false;
  const bytes = new Uint8Array(await response.arrayBuffer());
  const png = bytes[0] === 0x89 && bytes[1] === 0x50, jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!(png || jpeg) || bytes.length > 3 * 1024 * 1024) return false;
  const put = await fetch(`${ART_BASE}/ps5/${id}/${kind}`, {
    method: 'PUT', body: bytes,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': png ? 'image/png' : 'image/jpeg', 'X-Source': url },
    signal: AbortSignal.timeout(30000),
  });
  return put.ok;
}

async function main() {
  const { readJlx, encodeJlx } = await import(new URL('../../app/state/jlx.js', import.meta.url).href);
  const { LISTS_DIR, PS5_LIVE, PS5_META: OUT, PS5_META_RECORD: RECORD } = await import(new URL('./lists-dir.mjs', import.meta.url).href);
  const { games: bundled, twins } = await import(new URL('../../app/data/catalog.js', import.meta.url).href);
  const today = new Date().toISOString().slice(0, 10), now = Date.parse(today);
  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};

  // Every game the app lists, and what each lacks.
  const listed = new Map();
  const pageOf = (id) => {
    try {
      return JSON.parse(readFileSync(join(ROOT, 'app', 'data', 'pages', `${encodeURIComponent(id)}.json`), 'utf8'));
    } catch {
      return {};
    }
  };
  for (const game of [...bundled, ...twins]) {
    if (!TITLE_ID.test(game.id)) continue;
    const page = pageOf(game.id);
    listed.set(game.id, { game, need: lacks(game, page.summary || ''), shots: sonyShots(page.shots) });
  }
  try {
    for (const game of JSON.parse(readJlx(readFileSync(PS5_LIVE, 'utf8'))).games) {
      if (!TITLE_ID.test(game.id) || listed.has(game.id)) continue;
      listed.set(game.id, { game, need: lacks(game, game.summary || game.page?.summary || ''), shots: sonyShots(game.page?.shots ?? game.shots) });
    }
  } catch (error) {
    console.log(`the live catalog not read: ${error.message}`);
  }
  // The maker's own games in the catalog's edits (ps5/edits.jlx), like a game only the edits add.
  try {
    const editsPath = join(LISTS_DIR, 'ps5', 'edits.jlx');
    if (existsSync(editsPath)) for (const game of JSON.parse(readJlx(readFileSync(editsPath, 'utf8'))).games ?? []) {
      if (!TITLE_ID.test(game?.id) || listed.has(game.id)) continue;
      listed.set(game.id, { game, need: lacks(game, game.summary || game.page?.summary || ''), shots: sonyShots(game.page?.shots ?? game.shots) });
    }
  } catch (error) {
    console.log(`the edits not read: ${error.message}`);
  }
  const wanting = [...listed].filter(([, { need }]) => need.p || need.r || need.g || need.s || need.c || need.h);
  console.log(`${listed.size} games listed, ${wanting.length} lack something`);

  const stale = (entry, days) => !entry || (now - Date.parse(entry.at || 0)) / DAY >= days;
  // JL_META_OFFLINE=1: nothing asked (a dry run of the document from the record, as on the maker's PC). The store and
  // Steam are only asked from GitHub Actions; anywhere else this runs offline whatever it is told.
  const offline = process.env.JL_META_OFFLINE === '1' || process.env.GITHUB_ACTIONS !== 'true';
  if (offline && process.env.JL_META_OFFLINE !== '1') console.log('meta: not on GitHub Actions, so nothing is asked online (offline run)');
  // 1. The store.
  let refused = null;
  const storeQueue = offline ? [] : wanting.filter(([id]) => stale(record[id]?.store, record[id]?.store?.none ? NONE_DAYS : STALE_DAYS)).slice(0, STORE_PER_RUN);
  await pool(storeQueue, 4, async ([id]) => {
    if (refused) return;
    const answer = await getJson(STORE(id));
    if (answer.refused) { refused = `the store refused (HTTP ${answer.refused})`; return; }
    if (answer.failed) return;
    (record[id] ??= {}).store = { ...(answer.missing ? { none: true } : fromConcept(answer.body)), at: today };
  });
  console.log(`store: ${storeQueue.length} asked${refused ? `, stopped: ${refused}` : ''}`);

  // 2. Steam, for the games the store doesn't know or left short of a date or genres.
  let steamRefused = null;
  const steamQueue = offline ? [] : wanting.filter(([id, { need }]) => {
    const store = record[id]?.store;
    if (!store) return false;
    const short = store.none || (need.r && !store.r) || (need.g && !store.g) || (need.c && !store.storeCover);
    return short && stale(record[id].steam, record[id].steam?.none ? NONE_DAYS : STALE_DAYS);
  }).slice(0, STEAM_PER_RUN);
  await pool(steamQueue, 2, async ([id, { game }]) => {
    if (steamRefused) return;
    const search = await getJson(STEAM_SEARCH(game.title));
    if (search.refused) { steamRefused = `Steam refused (HTTP ${search.refused})`; return; }
    if (search.failed) return;
    const app = steamMatch(game.title, search.body);
    if (!app) { record[id].steam = { none: true, at: today }; return; }
    const details = await getJson(STEAM_APP(app));
    if (details.refused) { steamRefused = `Steam refused (HTTP ${details.refused})`; return; }
    if (details.failed) return;
    record[id].steam = { ...fromSteam(app, details.body), at: today };
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  console.log(`steam: ${steamQueue.length} asked${steamRefused ? `, stopped: ${steamRefused}` : ''}`);

  // 3. Pictures only Sony serves, copied to art.jobees.org: a cover (the store's, else the game's own) and a backdrop
  //    (the game's own, when Steam has none), so they show on a network that blocks Sony.
  const key = process.env.ART_KEY;
  if (key && !offline) {
    const sonyOf = (url) => (typeof url === 'string' && SONY.test(url) ? url : null);
    const jobs = [];
    for (const [id, { game, need }] of wanting) {
      const art = game.art ?? {}, have = record[id]?.art ?? {};
      const cover = need.c && (record[id]?.store?.storeCover || sonyOf(art.cover));
      if (cover && have.cover?.src !== cover) jobs.push([id, 'cover', cover]);
      const steamHero = record[id]?.steam && !record[id].steam.none && record[id].steam.h;
      const hero = need.h && !steamHero && sonyOf(art.hero);
      if (hero && have.hero?.src !== hero) jobs.push([id, 'hero', hero]);
    }
    // 1.0.1: screenshots after every cover and backdrop; a game's free slots in page order, SHOTS at most.
    for (const [id, { game, shots }] of listed) {
      const taken = (record[id]?.shots ?? []).map((shot) => shot?.key);
      const page = game.page?.shots ?? game.shots ?? [];
      const urls = new Map();
      for (const shot of Array.isArray(page) && page.length ? page : []) { const url = shot?.url ?? shot; const key = shotKey(url); if (key && !urls.has(key)) urls.set(key, url); }
      if (!urls.size) {
        try {
          for (const shot of JSON.parse(readFileSync(join(ROOT, 'app', 'data', 'pages', `${encodeURIComponent(id)}.json`), 'utf8')).shots ?? []) { const key = shotKey(shot?.url); if (key && !urls.has(key)) urls.set(key, shot.url); }
        } catch {}
      }
      const free = [...Array(SHOTS).keys()].filter((slot) => !taken[slot]);
      for (const key of shots) {
        if (taken.includes(key) || !free.length || !urls.has(key)) continue;
        jobs.push([id, `shot${free.shift()}`, urls.get(key), key]);
      }
    }
    const artQueue = jobs.slice(0, ART_PER_RUN);
    let copied = 0;
    await pool(artQueue, 4, async ([id, kind, src, shot]) => {
      try {
        if (await copyPicture(id, kind, src, key)) {
          record[id] ??= {};
          if (shot) {
            const slots = record[id].shots ??= [];
            slots[Number(kind.slice(4))] = { key: shot, src, at: today };
          } else record[id].art = { ...record[id].art ?? {}, [kind]: { id, src, at: today } };
          copied++;
        }
      } catch {}
    });
    console.log(`art: ${copied} of ${artQueue.length} pictures copied (${jobs.length} wanted)`);
  } else {
    console.log('art: no ART_KEY or offline, no pictures copied');
  }

  // The document: what each game lacks and its record has.
  const games = {};
  for (const [id, { need, shots }] of [...listed].sort(([a], [b]) => a.localeCompare(b))) {
    const entry = entryFor(need, record[id], shots);
    if (Object.keys(entry).length) games[id] = entry;
  }
  const text = encodeJlx({ version: 1, games });
  writeFileSync(RECORD, `${JSON.stringify(record)}\n`);
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) writeFileSync(OUT, text);
  console.log(`meta.jlx: ${Object.keys(games).length} games, ${text.length} characters`);
  if (text.length > 1.8 * 1024 * 1024) console.log('warning: meta.jlx is close to the app\'s 2 MiB limit');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
