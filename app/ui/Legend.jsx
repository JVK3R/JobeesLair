// ../pub-game-store/native/ui/Legend.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (0.5.0 Pre Release 2): the bar's left end says which side of the store this is, the game store or
// Homebrew, each in its own color; and the hints for sorting the Homebrew section's grids.

import { jsx } from 'react/jsx-runtime';
import { memo, useEffect, useState } from 'react';
import { View } from '@ps5-react/core';
import { ButtonHints } from './ButtonHints.jsx';

  var HINT = {
    select: { button: "cross", label: "hints.select" },
    back: { button: "circle", label: "hints.back" },
    top: { button: "circle", label: "hints.top" },
    menu: { button: "circle", label: "hints.menu" },
    preview: { button: "options", label: "hints.preview" },
    clear: { button: "l2", label: "hints.clear" },
    favorite: { button: "square", label: "hints.favorite" },
    sections: { button: "l1r1", label: "hints.sections" },
    close: { button: "circle", label: "hints.close" },
    sort: { button: "square", label: "hints.sort" },
    toTop: { button: "triangle", label: "hints.top" }
  };
  // (L1 and R1 are on the bar itself since 1.0.2.)
  var HINTS = {
    browse: [{ button: "cross", label: "hints.open" }, { button: "l2r2", label: "hints.shelves" }, { button: "triangle", label: "hints.sortFilter" }, HINT.favorite, HINT.preview],
    game: [HINT.select, HINT.back, HINT.favorite],
    search: [HINT.select, HINT.favorite, HINT.clear, HINT.back],
    homebrew: [HINT.select, HINT.sort, HINT.toTop, HINT.menu],
    "homebrew-app": [HINT.select, HINT.back],
    settings: [HINT.select, HINT.back]
  };
  var registered2 = [];
  var listeners3 = /* @__PURE__ */ new Set();
  var notify = () => listeners3.forEach((listener) => listener(registered2.at(-1)?.hints ?? null));
  function useHints(hints) {
    (0, useEffect)(() => {
      if (!hints) return void 0;
      const entry2 = { hints };
      registered2.push(entry2);
      notify();
      return () => {
        registered2.splice(registered2.indexOf(entry2), 1);
        notify();
      };
    }, [hints]);
  }
  var Hints = memo(ButtonHints);
  function Legend({ screen: screen2 }) {
    const [hints, setHints] = useState(() => registered2.at(-1)?.hints ?? null);
    useEffect(() => {
      listeners3.add(setHints);
      setHints(registered2.at(-1)?.hints ?? null);
      return () => listeners3.delete(setHints);
    }, []);
    // A screen with no line of its own shows what its page asks for (useHints), or nothing.
    if (!hints && !HINTS[screen2]) return null;
    return jsx(View, { style: { position: "absolute", left: 0, right: 0, bottom: 15 }, children: jsx(Hints, { hints: hints ?? HINTS[screen2], sources: screen2 === "browse" && !hints }) });
  }

export { HINT, Legend, useHints };
