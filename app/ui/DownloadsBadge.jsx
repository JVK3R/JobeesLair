// ../pub-game-store/native/ui/DownloadsBadge.jsx
// reconstructed from the esbuild bundle in eboot.bin

import { useEffect, useState } from 'react';
import { BUSY } from '../state/download-queue.js';
import { downloadQueue } from '../state/downloads.js';

  var IDLE = { count: 0, percent: null };
  function summary3(jobs) {
    const busy = jobs.filter((job2) => BUSY.includes(job2.state));
    if (!busy.length) return IDLE;
    const sized = busy.filter((job2) => job2.total > 0);
    const total = sized.reduce((sum, job2) => sum + job2.total, 0);
    const written = sized.reduce((sum, job2) => sum + Math.min(job2.written, job2.total), 0);
    return { count: busy.length, percent: total ? Math.floor(written / total * 100) : null };
  }
  // How many downloads are on their way, for the bar's count beside My PS5 (Bar.jsx); 0 while `wanted` is false.
  function useDownloadsCount(wanted = true) {
    const [count, setCount] = useState(0);
    useEffect(() => {
      if (!wanted) return void 0;
      try {
        return downloadQueue().subscribe((jobs) => setCount(summary3(jobs).count));
      } catch (error2) {
        console.log(`[downloads] queue unavailable: ${error2.message}`);
        return void 0;
      }
    }, [wanted]);
    return count;
  }

export { useDownloadsCount };
