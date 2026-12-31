// Under the main button: what went wrong (a red dot), or what to know first (an ice one), as the PS4 app says it.

import '../assets/Exo2.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { Text, View } from '@ps5-react/core';
import { colors } from '../ui/colors.js';
import { RED, REGULAR, SEMIBOLD } from '../ui/joui.jsx';

  function ProblemNote({ title, action, bad = false }) {
    return jsxs(View, { style: { width: 448, flexDirection: "row", gap: 14 }, children: [
      jsx(View, { style: { marginTop: 10, width: 10, height: 10, borderRadius: 5, backgroundColor: bad ? RED : colors.accentHi } }),
      jsxs(View, { style: { flex: 1, gap: 2 }, children: [
        jsx(Text, { style: { fontFamily: SEMIBOLD, fontSize: 22, color: colors.fg, numberOfLines: 2, ellipsizeMode: "tail", lineHeight: 29 }, children: title }),
        action ? jsx(Text, { style: { fontFamily: REGULAR, fontSize: 21, color: colors.muted, numberOfLines: 4, ellipsizeMode: "tail", lineHeight: 27 }, children: action }) : null
      ] })
    ] });
  }

export { ProblemNote };
