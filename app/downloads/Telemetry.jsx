// The whole queue in one quiet line over its row (1.0.2; until then a band of four panels): the speed and what is left when
// more than one is on its way (the chosen one says its own above), the best it has done, its connections, the limit set
// in Settings; and each drive's free space at the other end, from the drive cache (state/drives.js; nothing here asks a
// drive itself). Its text is drawn once a second at most, written onto the line by the engine (ui/LiveText.jsx).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useState } from 'react';
import { Text, View } from '@ps5-react/core';
import { at } from './Parts.jsx';
import { formatDuration, formatSpeed, joinFacts } from './format.js';
import { createActivity } from './rates.js';
import { subscribe2 } from './useQueue.js';
import { formatNumber2 } from '../i18n/core.js';
import { fitBytes } from '../i18n/fit.js';
import { useLocale, useT } from '../i18n/index.js';
import { COMPLETE } from '../state/download-queue.js';
import { downloadQueue, driveName } from '../state/downloads.js';
import { useDrives } from '../state/drives.js';
import { formatBytes } from '../state/size.js';
import { useSpeedLimit } from '../state/speed-limit.js';
import { LiveText } from '../ui/LiveText.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, REGULAR, line } from '../ui/joui.jsx';
import { createStore } from '../ui/live-text.js';

var EVERY_MS = 1e3;
var EMPTY = { speed: 0, active: 0, peak: 0, connections: 0, written: 0, total: 0, left: 0, open: 0 };
var QUIET = line(REGULAR, 22, colors.subtle);
function awake() {
  try {
    return downloadQueue().awake;
  } catch {
    return false;
  }
}
// The queue reduced to the line's numbers, as a store the line follows by itself (ui/LiveText.jsx). What is left counts
// the unfinished jobs that know their size.
function telemetryStore() {
  return createStore((set) => {
    const measure = createActivity();
    let drawnAt = 0, active = -1, last = EMPTY;
    return subscribe2((jobs) => {
      const now = Date.now(), activity = measure(jobs, now);
      if (activity.active === active && now - drawnAt < EVERY_MS) return;
      active = activity.active;
      drawnAt = now;
      if (!active && !last.active) return;
      const open = jobs.filter((job) => !COMPLETE.includes(job.state) && job.total > 0);
      set(last = {
        speed: activity.speed,
        active,
        peak: activity.peak,
        connections: activity.connections,
        left: activity.left,
        open: open.length,
        written: open.reduce((sum, job) => sum + Math.min(job.written || 0, job.total), 0),
        total: open.reduce((sum, job) => sum + job.total, 0)
      });
    });
  }, () => EMPTY);
}
// 1.0.2: written onto its text by the engine once a second, not drawn again by React.
function Activity() {
  const t2 = useT();
  const { rtl } = useLocale();
  const [store] = useState(telemetryStore);
  const limit = useSpeedLimit();
  const text = (data) => {
    const sizes = { done: formatBytes(data.written), total: formatBytes(data.total) };
    const said = data.active ? joinFacts(rtl, [
      data.active > 1 && data.speed ? formatSpeed(data.speed) : "",
      data.open > 1 ? data.speed && data.left ? t2("downloads.dash.sizesLeft", { ...sizes, left: formatDuration(data.left / data.speed) }) : t2("downloads.dash.sizes", sizes) : "",
      data.peak ? t2("downloads.dash.peak", { peak: formatSpeed(data.peak), connections: formatNumber2(data.connections) }) : "",
      limit ? t2("downloads.dash.capped", { limit: t2("units.speed", { n: String(limit) }) }) : ""
    ]) : t2(awake() ? "downloads.panel.awake" : "downloads.dash.nothing");
    return fitBytes(said) || " ";
  };
  return jsx(LiveText, { store, text, style: [QUIET, { flex: 1 }] });
}
var Drives = memo(function Drives2() {
  const t2 = useT();
  const { rtl } = useLocale();
  const { roots, usage } = useDrives();
  const text = joinFacts(rtl, roots.slice(0, 3).filter((root) => usage[root]).map((root) => `${driveName(root)} ${t2("download.free", { size: formatBytes(usage[root].free) })}`));
  return jsx(Text, { style: [QUIET, { maxWidth: 800 }], children: fitBytes(text) });
});
var Telemetry = memo(function Telemetry2() {
  return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(752), width: 1920 - 2 * EDGE, flexDirection: "row", gap: 40 }, children: [jsx(Activity, {}), jsx(Drives, {})] });
});

export { Telemetry };
