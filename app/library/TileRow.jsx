// Jobee'sLair 1.0.2: a row of square tiles that works as Browse's shelf does (browse/Shelf.jsx, whose steps it shares): the
// one in focus held at the left while the row slides under it, one focusable element that moves its own selection, and
// only the tiles near the screen mounted. What a tile shows is the page's (`Face`): a download filling in, a game on a drive.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useLayoutEffect, useRef } from 'react';
import { Animated, Easing, FocusScope, View, motion, useAnimatedValue, useIsFocused } from '@ps5-react/core';
import { STEP, TILE, scrollFor } from '../browse/Shelf.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, GREEN } from '../ui/joui.jsx';
import { Icon } from '../ui/Icon.jsx';

var ROUND = 15, RING = 8, BOX = TILE + 2 * RING;
var BLOCK = 64, BEFORE = 2, AHEAD = 12, SLIDE_MS = 220;
var ART = { position: "absolute", left: RING, top: RING, width: TILE, height: TILE, borderRadius: ROUND };
var REST = { scale: 1, y: 0 }, LIFT = { scale: 1.05, y: -4 };
var MOVE = { type: "spring", stiffness: 260, damping: 24 };
var ring = (inset, color) => jsx(View, { style: { position: "absolute", left: inset, top: inset, right: inset, bottom: inset, borderRadius: ROUND + RING - inset, borderWidth: 4, borderColor: color } }, color);

// How it stands, in the tile's corner (state/readiness.js tones).
var TONES = { good: GREEN, bad: "#ff6b72", accent: "#f3f6fb" };
var Mark = memo(function Mark2({ icon, tone }) {
  return jsx(View, { style: { position: "absolute", right: RING + 8, bottom: RING + 8, width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 16, backgroundColor: TONES[tone] ?? TONES.accent }, children: jsx(Icon, { name: icon, size: 14, color: colors.canvas }) });
});

// `on`: the one in focus; `live`: focus is on the row (its ring dims while it is on a button).
var Tile = memo(function Tile2({ item, Face, left, on, live }) {
  return jsx(View, { style: { position: "absolute", left: left - RING, top: 0, width: BOX, height: BOX, zIndex: on ? 1 : 0 }, children: jsxs(motion.View, { initial: false, animate: on ? LIFT : REST, transition: MOVE, style: { width: BOX, height: BOX }, children: [
    jsx(Face, { item, on }),
    on ? ring(4, colors.canvas) : null,
    on ? ring(0, live ? colors.accentHi : "#4cc9f05a") : null
  ] }) });
});
function Tiles({ list, at, keyOf, Face }) {
  const live = useIsFocused();
  const scroll = scrollFor(at, list.length);
  // The engine lays out in 16-bit coordinates: positions count from the start of the block the selection is in.
  const base = Math.floor(at / BLOCK) * BLOCK;
  const x = useAnimatedValue(base * STEP - scroll);
  const last = useRef({ base, to: base * STEP - scroll });
  useLayoutEffect(() => {
    const to = base * STEP - scroll;
    if (last.current.base !== base) x.setValue(x.__getValue() + (base - last.current.base) * STEP);
    if (last.current.base === base && last.current.to === to) return;
    last.current = { base, to };
    Animated.timing(x, { toValue: to, duration: SLIDE_MS, easing: Easing.cubicOut }).start();
  }, [base, scroll]);
  const first = Math.max(0, Math.floor(scroll / STEP) - BEFORE);
  return jsx(Animated.View, { style: { position: "absolute", left: EDGE, top: 0, width: 1920, height: BOX, transform: [{ translateX: x }] }, children: list.slice(first, first + BEFORE + AHEAD).map((item, k) =>
    jsx(Tile, { item, Face, left: (first + k - base) * STEP, on: first + k === at, live: live || first + k !== at }, keyOf(item))) });
}

/**
 * `top` is the tiles' own top edge. Left and Right move along the row; Up and Down go to `onTurn(down)`, which answers
 * false where it has nowhere to turn: focus then leaves for `up` (a focusKey), or by position.
 */
function TileRow({ list, at, top, focusKey, up, keyOf, Face, onMove, onTurn, onPress, onFocus, onBlur }) {
  const move = (direction) => {
    if (direction === "left" || direction === "right") {
      const next = at + (direction === "right" ? 1 : -1);
      if (next < 0 || next >= list.length) return false;
      onMove(next);
      return true;
    }
    return onTurn?.(direction === "down") ?? false;
  };
  return jsx(FocusScope, { row: true, children: jsx(View, { focusKey, autoFocus: true, nextFocusUp: up, onMove: move, onPress, onFocus, onBlur, style: { position: "absolute", left: 0, top: top - RING, width: 1920, height: BOX }, children: jsx(Tiles, { list, at, keyOf, Face }) }) });
}

export { ART, Mark, RING, ROUND, TileRow };
