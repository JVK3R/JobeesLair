// One download's moving numbers as they are shown (useLive.js, JobHero.jsx): at most once a second while it runs, and
// at once when what it is doing changes, so a queue that speaks four times a second redraws the text once. Kept apart
// from the queue (it is handed the queue's subscribe) so a test can load it under plain Node.

import { createStore } from '../ui/live-text.js';

var EVERY_MS = 1e3;
var readJob = (job) => ({ id: job.id, state: job.state, written: job.written || 0, total: job.total || 0, speed: job.bytesPerSecond || 0 });
var same = (a, b) => a.id === b.id && a.state === b.state && a.written === b.written && a.total === b.total && a.speed === b.speed;

/**
 * Follows job `id` in the queue's words (`subscribe`, the queue's subscribe), calling `show(next)` with its numbers when
 * they are to be shown again: at most once a second, at once when its state or size changes. The speed shown is the
 * second's mean, not the last word of it. Returns the unsubscribe.
 */
function followJob(id, show, subscribe, now = Date.now) {
  let shown = null, at = 0, heard = 0, count = 0;
  return subscribe((jobs) => {
    const job = jobs.find((item) => item.id === id);
    if (!job) return;
    const time = now();
    heard += job.bytesPerSecond || 0;
    count += 1;
    if (shown && shown.state === job.state && shown.total === (job.total || 0) && time - at < EVERY_MS) return;
    const next = { ...readJob(job), speed: heard / count };
    at = time;
    heard = count = 0;
    if (shown && same(shown, next)) return;
    shown = next;
    show(next);
  });
}

/**
 * One store a download ({ get, subscribe }, ui/live-text.js createStore), kept while the page may ask for it again:
 * `subscribe` is the queue's, `peek(id)` the job's numbers now (or null). Past `keep` stores, the ones nobody follows go.
 */
function createLiveStores(subscribe, peek, keep = 24) {
  const stores = new Map();
  return (id) => {
    let store = stores.get(id);
    if (store) return store;
    if (stores.size >= keep) for (const [key, kept] of stores) if (!kept.listening) stores.delete(key);
    store = createStore((set) => followJob(id, set, subscribe), () => peek(id));
    stores.set(id, store);
    return store;
  };
}

export { createLiveStores, followJob, readJob };
