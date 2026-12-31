// Whether this console needs a backport for the game (its param.json against the console's system software). The file is
// read once, a moment after the page or the sheet is up, never as focus moves; nothing is read for a game without one.

import { useEffect, useState } from 'react';
import { FileSystem } from '@ps5-react/core';
import { getGame } from '../state/catalog.js';
import { deviceFacts } from '../state/device.js';
import { downloadQueue } from '../state/downloads.js';
import { backportAdvice } from '../state/firmware.js';

  var SETTLE_MS = 500;
  function adviceFor(gameId) {
    try {
      let jobs = [];
      try {
        jobs = downloadQueue().snapshot();
      } catch {
      }
      return backportAdvice({ fs: FileSystem, titleId: getGame(gameId)?.titleId ?? gameId, firmware: deviceFacts().firmware, jobs });
    } catch {
      return null;
    }
  }
  function useBackportAdvice(gameId, wanted) {
    const [advice, setAdvice] = useState(null);
    useEffect(() => {
      if (!wanted) return void 0;
      const id = setTimeout(() => setAdvice(adviceFor(gameId)), SETTLE_MS);
      return () => clearTimeout(id);
    }, [gameId, wanted]);
    return advice;
  }

export { adviceFor, useBackportAdvice };
