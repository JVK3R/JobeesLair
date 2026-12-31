// Jobee'sLair 1.0.2: the line over a shelf: the shelf before, this one large with the player's place on it, then as many
// of the ones after as there is room for, between the keycaps that turn to them (L2 and R2).

import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { formatNumber2 } from '../i18n/core.js';
import { useLocale, useT } from '../i18n/index.js';
import { colors } from '../ui/colors.js';
import { EDGE, HEAVY, Keycap, REGULAR, SEMIBOLD, line, widthOf } from '../ui/joui.jsx';

var BEFORE = 320, HERE = 640, GAP = 36;
var NAME = line(SEMIBOLD, 30, colors.subtle), LARGE = line(HEAVY, 38, colors.fg), PLACE = line(REGULAR, 24, colors.subtle);
var ROW = { flexDirection: "row", alignItems: "center" };

// What changes only when the shelf does, apart from the place, which changes on every step.
var Names = memo(function Names2({ before, here, side }) {
  return jsxs(Fragment, { children: [
    jsx(Keycap, { label: "L2" }),
    before ? jsx(Text, { style: [NAME, { [side]: 24, maxWidth: BEFORE }], children: before }) : null,
    jsx(Text, { style: [LARGE, { [side]: before ? GAP : 24, maxWidth: HERE }], children: here })
  ] });
});
var After = memo(function After2({ names, on, note }) {
  const before = on > 0 ? Math.min(BEFORE, widthOf(names[on - 1], 30)) + GAP : 0;
  let room = 1920 - 2 * EDGE - 2 * 44 - 24 - before - Math.min(HERE, widthOf(names[on], 39)) - 150 - 64 - (note ? widthOf(note, 24) + 36 : 0);
  const after = [];
  for (let i = on + 1; i < names.length; i++) {
    room -= widthOf(names[i], 30) + GAP;
    if (room < 0) break;
    after.push(names[i]);
  }
  return jsxs(Fragment, { children: [
    jsx(View, { style: [ROW, { flex: 1, height: 50, marginHorizontal: 32, gap: GAP, overflow: "hidden" }], children: after.map((name) => jsx(Text, { style: [NAME, { flexShrink: 0 }], children: name }, name)) }),
    jsx(Keycap, { label: "R2" })
  ] });
});
// `names`: every shelf's, in order (the same array while they are the same); `on`: the one shown; `at` of `count`: the
// player's place on it; `note`: how it is sorted, when the player chose that.
function ShelfLine({ names, on, at, count, top, note }) {
  const t2 = useT();
  // (Margins do not mirror by themselves in a right-to-left language.)
  const side = useLocale().rtl ? "marginRight" : "marginLeft";
  const place = t2("browse.place", { at: formatNumber2(count ? at + 1 : 0), count: formatNumber2(count) });
  return jsxs(View, { style: [ROW, { position: "absolute", left: EDGE, top, right: EDGE, height: 50 }], children: [
    jsx(Names, { before: names[on - 1], here: names[on], side }),
    jsx(Text, { style: [PLACE, { [side]: 16, flexShrink: 0 }], children: note ? `${place}  \u00b7  ${note}` : place }),
    jsx(After, { names, on, note })
  ] });
}

export { ShelfLine };
