// ../pub-game-store/native/ui/ButtonHints.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): the PS4 app's hints: each button a keycap with its name, then what it does, from the page's left edge.

import '../assets/Exo2.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { Text, View } from '@ps5-react/core';
import { useT } from '../i18n/index.js';
import { colors } from './colors.js';
import { EDGE, Keycap, REGULAR, SourceSquare, SOURCE_WORDS, line } from './joui.jsx';

  var CAPS = { cross: ["X"], circle: ["O"], l1: ["L1"], r1: ["R1"], l2: ["L2"], r2: ["R2"], l1r1: ["L1", "R1"], l2r2: ["L2", "R2"] };
  var NAMED = { triangle: "hints.key.triangle", square: "hints.key.square", options: "hints.key.options" };
  function ButtonGlyph({ button }) {
    const t2 = useT();
    if (NAMED[button]) return jsx(Keycap, { label: t2(NAMED[button]) });
    return jsx(View, { style: { flexDirection: "row", gap: 8 }, children: CAPS[button].map((cap) => jsx(Keycap, { label: cap }, cap)) });
  }
  var SAYS = line(REGULAR, 22, colors.subtle);
  function ButtonHints({ hints, sources = false }) {
    const t2 = useT();
    return jsxs(View, { style: { height: 66, flexDirection: "row", alignItems: "center", gap: 40, paddingHorizontal: EDGE }, children: [
      ...hints.map(({ button, label }) => jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 12 }, children: [
        jsx(ButtonGlyph, { button }),
        jsx(Text, { style: SAYS, children: t2(label) })
      ] }, button)),
      // Browse: what the squares on the covers say.
      ...sources ? ["direct", "page", "debrid"].map((source) => jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 10 }, children: [
        jsx(SourceSquare, { source }),
        jsx(Text, { style: SAYS, children: t2(SOURCE_WORDS[source]) })
      ] }, source)) : []
    ] });
  }

export { ButtonGlyph, ButtonHints };
