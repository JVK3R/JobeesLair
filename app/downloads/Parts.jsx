// Jobee'sLair 1.0.2: My PS5's two parts, as the PS4 app has them: a line right under the bar, L2 and R2 at its ends, the
// part shown in white with an ice line under it. Turning takes the other's place, so Circle leaves My PS5 at once. And
// the page's word on what was just done, at the other end of that line.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { fitBytes } from '../i18n/fit.js';
import { useT } from '../i18n/index.js';
import { colors } from '../ui/colors.js';
import { EDGE, Keycap, RED, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';

// Where a page's own frame starts on the screen (index.jsx PAGE_TOP): places here are the screen's, as on PS4.
var PAGE_TOP = 128;
var at = (y) => y - PAGE_TOP;
var PARTS = [["downloads", "downloads.title"], ["storage", "nav.files"]];
var HERE = line(SEMIBOLD, 24, colors.fg), THERE = line(SEMIBOLD, 24, colors.subtle);
var ICE = { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, borderRadius: 2, backgroundColor: colors.accentHi };

var Parts = memo(function Parts2({ on }) {
  const t2 = useT();
  return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(108), height: 41, flexDirection: "row", alignItems: "center", gap: 30 }, children: [
    jsx(Keycap, { label: "L2" }),
    ...PARTS.map(([name, label]) => jsxs(View, { style: { height: 41, justifyContent: "center" }, children: [
      jsx(Text, { style: name === on ? HERE : THERE, children: t2(label) }),
      name === on ? jsx(View, { style: ICE }) : null
    ] }, name)),
    jsx(Keycap, { label: "R2" })
  ] });
});

/** L2 and R2 on part `on`. With no part on that side it is not taken: a toast's own R2 (ui/Header.jsx) hears it. */
function turnPart(nav, on, action) {
  if (action !== "l2" && action !== "r2") return false;
  const next = PARTS[PARTS.findIndex(([name]) => name === on) + (action === "r2" ? 1 : -1)];
  if (!next) return false;
  nav.home();
  nav.push({ name: next[0] }, "nav:downloads");
  return true;
}

var Notice = memo(function Notice2({ text, bad = false }) {
  if (!text) return null;
  return jsxs(View, { style: { position: "absolute", end: EDGE, top: at(110), width: 1130, flexDirection: "row", justifyContent: "flex-end", gap: 14 }, children: [
    jsx(View, { style: { width: 10, height: 10, marginTop: 10, borderRadius: 5, backgroundColor: bad ? RED : colors.accentHi } }),
    jsx(Text, { style: { flexShrink: 1, fontFamily: REGULAR, fontSize: 22, lineHeight: 30, color: bad ? colors.fg : colors.muted, numberOfLines: 2, ellipsizeMode: "tail" }, children: fitBytes(text) })
  ] });
});

export { Notice, Parts, at, turnPart };
