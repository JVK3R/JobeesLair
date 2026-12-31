// ../pub-game-store/native/downloads/useQueue.js
// reconstructed from the esbuild bundle in eboot.bin

import { useEffect, useState } from 'react';
import { downloadQueue } from '../state/downloads.js';
import { shapeOf } from './shape.js';

  function subscribe2(listener) {
    try {
      return downloadQueue().subscribe(listener);
    } catch {
      return void 0;
    }
  }
  var fractionOf = (progress) => progress?.total ? Math.min(1, progress.written / progress.total) : 0;
  // Redraws only when a job's shape changes (downloads/shape.js): what is shown besides progress.
  // 1.0.2: the first drawing has the queue in it. It came a frame later, so a page with downloads drew its empty self first.
  var shapesOf = (jobs) => jobs.map(shapeOf).join("\n");
  function firstJobs() {
    try {
      const jobs = downloadQueue().snapshot();
      return { jobs, shape: shapesOf(jobs), error: "" };
    } catch (failure) {
      return { jobs: [], shape: "", error: failure.message };
    }
  }
  function useJobs() {
    const [state, setState] = (0, useState)(firstJobs);
    (0, useEffect)(() => {
      let last = state.shape;
      try {
        return downloadQueue().subscribe((jobs) => {
          const shape = shapesOf(jobs);
          if (shape === last) return;
          last = shape;
          setState({ jobs, shape, error: "" });
        });
      } catch (failure) {
        setState({ jobs: [], shape: "", error: failure.message });
        return void 0;
      }
    }, []);
    return state;
  }

export { fractionOf, shapeOf, subscribe2, useJobs };
