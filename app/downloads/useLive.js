// One download's moving numbers, for the few lines that show them (JobHero.jsx): at most once a second while it runs, and
// at once when what it is doing changes (live.js followJob).
// 1.0.2: as a store (liveOf), which those lines follow by themselves (ui/LiveText.jsx): the numbers are written onto
// their text, and the chosen download's part of the page is not drawn again for them.

import { useEffect, useState } from 'react';
import { createLiveStores, followJob, readJob } from './live.js';
import { subscribe2 } from './useQueue.js';
import { downloadQueue } from '../state/downloads.js';

function first(id) {
  try {
    const job = downloadQueue().snapshot().find((item) => item.id === id);
    return job ? readJob(job) : null;
  } catch {
    return null;
  }
}

/** Job `id`'s numbers as a store ({ get, subscribe }): null while the queue has no such job. */
var liveOf = createLiveStores(subscribe2, first);

function useLive(id) {
  const [live, setLive] = useState(() => first(id));
  useEffect(() => followJob(id, setLive, subscribe2), [id]);
  return live?.id === id ? live : first(id);
}

export { liveOf, useLive };
