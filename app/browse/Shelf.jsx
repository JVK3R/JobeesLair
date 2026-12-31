// Jobee'sLair 1.0.2: a shelf, as on PS4: square covers in one row, the one in focus held at the left while the row slides
// under it. The whole row is one focusable element that moves its own selection (`onMove`), so a step redraws the tile it
// leaves and the tile it lands on, however long the list; only the tiles near the screen are mounted. What a tile shows
// is its `look`: a game's here, an app's in the Homebrew section (homebrew/HomebrewTile.jsx).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useLayoutEffect, useRef } from 'react';
import { Animated, Easing, FocusScope, View, motion, useAnimatedValue, useIsFocused } from '@ps5-react/core';
import { useCardReadiness } from '../state/readiness-store.js';
import { Cover } from '../ui/Cover.jsx';
import { Icon } from '../ui/Icon.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, GREEN, SourceSquare, sourceOf } from '../ui/joui.jsx';

var TILE = 164, GAP = 22, STEP = TILE + GAP, ROUND = 15, RING = 8;
var ROOM = 1920 - 2 * EDGE;
// The engine lays out in 16-bit coordinates, and a shelf can hold every game: positions count from the start of the
// block of tiles the selection is in, and the row's offset with them.
var BLOCK = 64;
var BEFORE = 2, AHEAD = 12;
var SLIDE_MS = 220;
var scrollFor = (at, count) => Math.max(0, Math.min(at * STEP, count * STEP - GAP - ROOM));

var BOX = TILE + 2 * RING;
var ART = { width: TILE, height: TILE, borderRadius: ROUND };
var ring = (inset, color) => jsx(View, { style: { position: "absolute", left: inset, top: inset, right: inset, bottom: inset, borderRadius: ROUND + RING - inset, borderWidth: 4, borderColor: color } }, color);
var REST = { scale: 1, y: 0 }, LIFT = { scale: 1.05, y: -4 };
var MOVE = { type: "spring", stiffness: 260, damping: 24 };

// Where the item stands on this console, in the tile's corner.
var badge = (tone, icon) => jsx(View, { style: { position: "absolute", right: RING + 8, bottom: RING + 8, width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 16, backgroundColor: tone === "bad" ? "#ff6b72" : tone === "good" ? GREEN : colors.accent }, children: jsx(Icon, { name: icon, size: 14, color: colors.canvas }) });
function Mark({ id }) {
  const ready = useCardReadiness(id);
  return ready ? badge(ready.tone, ready.icon) : null;
}
var GAME = {
  art: (game, style) => jsx(Cover, { game, style }),
  source: (game) => jsx(SourceSquare, { source: sourceOf(game), size: 18, style: { position: "absolute", left: RING + 12, bottom: RING + 12 } }),
  mark: (game) => jsx(Mark, { id: game.id })
};
// One tile. `on`: the one in focus; `live`: focus is on the shelf (its ring dims while it is in the bar).
var Tile = memo(function Tile2({ item, look, left, on, live }) {
  return jsx(View, { style: { position: "absolute", left: left - RING, top: 0, width: BOX, height: BOX, zIndex: on ? 1 : 0 }, children: jsxs(motion.View, { initial: false, animate: on ? LIFT : REST, transition: MOVE, style: { width: BOX, height: BOX }, children: [
    look.art(item, [ART, { position: "absolute", left: RING, top: RING }]),
    on ? null : jsx(View, { style: [ART, { position: "absolute", left: RING, top: RING, backgroundColor: "#05070d2e" }] }),
    look.source ? look.source(item) : null,
    look.mark(item),
    on ? ring(4, colors.canvas) : null,
    on ? ring(0, live ? colors.accentHi : "#4cc9f05a") : null
  ] }) });
});

function Tiles({ list, at, look }) {
  const live = useIsFocused();
  const scroll = scrollFor(at, list.length);
  const base = Math.floor(at / BLOCK) * BLOCK;
  const x = useAnimatedValue(base * STEP - scroll);
  const last = useRef({ base, to: base * STEP - scroll });
  useLayoutEffect(() => {
    const to = base * STEP - scroll;
    // Into another block: the row is where it was, counted from the new start.
    if (last.current.base !== base) x.setValue(x.__getValue() + (base - last.current.base) * STEP);
    if (last.current.base === base && last.current.to === to) return;
    last.current = { base, to };
    Animated.timing(x, { toValue: to, duration: SLIDE_MS, easing: Easing.cubicOut }).start();
  }, [base, scroll]);
  const first = Math.max(0, Math.floor(scroll / STEP) - BEFORE);
  const shown = list.slice(first, first + BEFORE + AHEAD);
  return jsx(Animated.View, { style: { position: "absolute", left: EDGE, top: 0, width: 1920, height: BOX, transform: [{ translateX: x }] }, children: shown.map((item, k) =>
    jsx(Tile, { item, look, left: (first + k - base) * STEP, on: first + k === at, live: live || first + k !== at }, item.id)) });
}

// `top` is the tiles' own top edge. Left and Right move along the row; Up and Down go to `onTurn` (the shelf before or
// after), which answers false where there is none, and focus leaves the row that way.
function Shelf({ list, at, top, focusKey, look = GAME, onMove, onTurn, onPress, onFocus, onBlur }) {
  const move = (direction) => {
    if (direction === "left" || direction === "right") {
      const next = at + (direction === "right" ? 1 : -1);
      if (next < 0 || next >= list.length) return false;
      onMove(next);
      return true;
    }
    return onTurn(direction === "down");
  };
  return jsx(FocusScope, { row: true, children: jsx(View, { focusKey, autoFocus: true, onMove: move, onPress, onFocus, onBlur, style: { position: "absolute", left: 0, top: top - RING, width: 1920, height: BOX }, children: jsx(Tiles, { list, at, look }) }) });
}

export { ROUND, STEP, Shelf, TILE, badge, scrollFor };
