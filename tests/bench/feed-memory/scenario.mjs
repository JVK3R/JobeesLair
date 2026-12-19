// Runs under peak-heap (QuickJS with a counting allocator), next to app/state's modules staged by run.mjs.
// 1. refresh:   a launch with no cache: the live catalog is fetched, decoded, parsed, checked, hashed and written.
// 2. reload:    the cache read back as a launch reads it (loadFeedGames); the games it gives are kept, as the catalog keeps them.
// 3. refresh:   with those games held, the feed is refreshed again (no ETag, so the whole path runs): the case in #17.
// Prints one JSON line: each step's peak above the heap before it, and the heap left after it.
import * as os from 'qjs:os';
import { loadFeedGames, refreshFeeds, feedsSnapshot, LIVE_FEED } from './feeds.js';

globalThis.setTimeout = os.setTimeout;
const heap = () => __heap()[0];

async function step(run) {
  __gc();
  const before = heap();
  __resetPeak();
  const value = await run();
  const peak = __heap()[1];
  __gc();
  return { value, before, peak: peak - before, after: heap() - before };
}

const out = {};
const first = await step(() => refreshFeeds());
const state = feedsSnapshot([LIVE_FEED])[0];
if (state.state !== 'ok') throw new Error(`refresh failed: ${state.error}`);
out.refresh = { peak: first.peak, retained: first.after, games: state.games };
const reload = await step(() => loadFeedGames());
const games = reload.value;
out.reload = { peak: reload.peak, retained: reload.after, games: games.length };
const second = await step(() => refreshFeeds());
if (feedsSnapshot([LIVE_FEED])[0].state !== 'ok') throw new Error('second refresh failed');
out.refreshWithCatalog = { peak: second.peak, retained: second.after, heldBefore: second.before };
out.games = games.length;
console.log(JSON.stringify(out));
