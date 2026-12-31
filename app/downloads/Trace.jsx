// A download's bar, made of its own speed, as on PS4: each stretch of it as tall as it was fast, a hairline for what is
// still to come, white where it has got to. Where no speed is known (what came before the app was opened) it runs low.

import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { View } from '@ps5-react/core';
import { SLICES, TALL, barsOf, sliceOf, tallOf, traceOf } from './trace.js';
import { colors } from '../ui/colors.js';

var WIDTH = 960, STEP = WIDTH / SLICES;
// A stretch from `at` as wide as `count` slices, standing on the line.
var Bar = memo(function Bar2({ at, count = 1, tall, color }) {
  return jsx(View, { style: { position: "absolute", start: at * STEP, bottom: 0, width: count * STEP - 2, height: tall, backgroundColor: color } });
});
function Trace({ id, written, total, held }) {
  const head = total ? sliceOf(written, total) : 0;
  const { bars, plain, head: now } = barsOf(traceOf(id), head);
  const blue = held ? `${colors.accent}73` : colors.accent;
  return jsxs(View, { style: { width: WIDTH, height: TALL }, children: [
    jsx(Fragment, { children: plain.map(({ from, count }) => jsx(Bar, { at: from, count, tall: tallOf(0.1), color: held ? "#ffffff30" : "#ffffff60" }, from)) }),
    jsx(Fragment, { children: bars.map(({ at, height }) => jsx(Bar, { at, tall: tallOf(height), color: blue }, at)) }),
    jsx(Bar, { at: head, tall: tallOf(now.height), color: held ? "#f3f6fb80" : colors.fg }),
    head < SLICES - 1 ? jsx(Bar, { at: head + 1, count: SLICES - 1 - head, tall: 2, color: "#ffffff2e" }) : null
  ] });
}

export { Trace };
