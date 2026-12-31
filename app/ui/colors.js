// ../pub-game-store/native/ui/colors.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: Jobee'sLair stealth black: pitch-black canvas (#050811), near-black bands (#0A0E17) and
// graphite glass panels (#121824) with graphite edges. Electric #3A86FF and ice #4CC9F0 are kept for
// focus borders, active marks and text glows. The canvas stays one solid color so scrolled pages keep
// the engine's copy-scrolling (a gradient under a viewport makes every scroll a full repaint).
// The renderer has no backdrop blur, so "glass" is translucent graphite with a defined edge.
// MODIFIED: theme profiles (themes.js). The accent family (accent, accentHi, accentDeep, accentFg, glow)
// comes from the foreground user's preset; the black foundation is fixed. Components read the tokens
// as they render, so a retint takes effect when the store redraws (useThemeEpoch remounts it).

import { useEffect, useState } from 'react';
import { activeTheme, presetOf, saveTheme } from './themes.js';

  var accentOf = (preset) => ({ accent: preset.accent, accentHi: preset.hi, accentDeep: preset.deep, accentFg: preset.fg, glow: preset.hi });
  var colors = {
    canvas: "#05070d",
    canvas2: "#0a0d15",
    surface: "#10141d",
    surface2: "#181d28",
    surface3: "#242a37",
    line: "#ffffff22",
    fg: "#f3f6fb",
    muted: "#c3ccda", // 1.0.2: the PS4 app's two greys
    subtle: "#8a96aa",
    glass: "#0f1520f2", // nearly opaque; the renderer has no blur
    glassEdge: "#ffffff3c",
    ...accentOf(presetOf(activeTheme()))
  };
  // The shape scale. Small tags, controls and rows, cards, panels and sheets, and the full round of a pill
  // (a radius past half the height draws a pill). Everything rounded in the interface takes one of these.
  var radius = { xs: 6, sm: 8, md: 10, lg: 16, xl: 20, pill: 999 };
  // The store is drawn again in the new accent once Settings closes (commitTheme), not while it is open:
  // a redraw remounts the store, which would close Settings under the player's hands.
  var epoch = 0, pending = false;
  var epochListeners = /* @__PURE__ */ new Set();
  function chooseTheme(id) {
    if (!saveTheme(id)) return;
    Object.assign(colors, accentOf(presetOf(id)));
    pending = true;
  }
  function commitTheme() {
    if (!pending) return;
    pending = false;
    epoch += 1;
    for (const listener of epochListeners) listener(epoch);
  }
  function useThemeEpoch() {
    const [value, setValue] = (0, useState)(epoch);
    (0, useEffect)(() => {
      epochListeners.add(setValue);
      return () => {
        epochListeners.delete(setValue);
      };
    }, []);
    return value;
  }

export { chooseTheme, colors, commitTheme, radius, useThemeEpoch };
