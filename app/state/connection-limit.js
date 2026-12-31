// 1.0.2: the most connections one download may open at once, chosen in Settings: Auto (0, each host's own number:
// 64 for most, 8 for TorBox's servers, 16 for AllDebrid's), or 32, 16 or 8 for a router or line that struggles with
// many at once. Kept in settings.json beside the speed limit; the download queue reads it as each download starts,
// so a change applies from the next download (or the next Resume) on.

import { useEffect, useState } from 'react';
import { loadList, saveList } from './saved.js';
import { log } from '../services/logger.js';

  var CONNECTION_LIMITS = [0, 32, 16, 8];
  var SETTINGS = "settings.json";
  var chosen = null;
  function current() {
    if (chosen === null) {
      const saved = loadList(SETTINGS, "settings").maxConnections;
      chosen = CONNECTION_LIMITS.includes(saved) ? saved : 0;
    }
    return chosen;
  }
  var listeners = /* @__PURE__ */ new Set();
  /** Sets the limit (one of CONNECTION_LIMITS; 0 for Auto) and saves it. */
  function setConnectionLimit(limit) {
    if (!CONNECTION_LIMITS.includes(limit)) return;
    chosen = limit;
    const { maxConnections: _old, ...settings } = loadList(SETTINGS, "settings");
    saveList(SETTINGS, "settings", limit ? { ...settings, maxConnections: limit } : settings);
    log("speed", limit ? `at most ${limit} connections a download` : "connections: Auto");
    for (const listener of listeners) listener(limit);
  }
  function useConnectionLimit() {
    const [limit, setLimit] = (0, useState)(current);
    (0, useEffect)(() => {
      listeners.add(setLimit);
      return () => {
        listeners.delete(setLimit);
      };
    }, []);
    return limit;
  }
  /** The cap now, or null for Auto (the queue's own number per host). */
  var connectionLimitNow = () => current() || null;

export { CONNECTION_LIMITS, connectionLimitNow, setConnectionLimit, useConnectionLimit };
