// ../pub-game-store/native/search/Keyboard.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): the keys a link or an API key is typed with (downloads/URLDialog.jsx) where the PS5's own keyboard does
// not open: glass keys, as the search page's (DockKeyboard.jsx), which has its own.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useCallback, useState } from 'react';
import { useT } from '../i18n/index.js';
import { edit } from './edit.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { colors } from '../ui/colors.js';
import { GLASS, HAIRLINE, SEMIBOLD, line } from '../ui/joui.jsx';
import { FocusScope, Text, View } from '@ps5-react/core';

  var MAX_LINK = 8192;
  var CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:/._-?=&%+#@~".split("");
  var HINTS = [{ button: "cross", label: "hints.type" }, { button: "square", label: "hints.delete" }, { button: "r2", label: "hints.confirm" }, HINT.back];
  var LETTER = line(SEMIBOLD, 27, colors.fg), WORD = line(SEMIBOLD, 22, colors.fg);
  var Key = memo(function Key2({ label, wide, value, onKey }) {
    return jsxs(View, { onPress: () => onKey(value), style: ({ focused, pressed }) => ({ width: wide ? 276 : 84, height: 60, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: HAIRLINE, backgroundColor: pressed ? "#ffffff66" : focused ? "#ffffff44" : GLASS }), children: [
      jsx(FocusRing, { round: "sm" }),
      jsx(Text, { style: wide ? WORD : LETTER, children: label })
    ] });
  });
  var Keyboard = memo(function Keyboard2({ onChange, onSubmit }) {
    const t2 = useT();
    useHints(HINTS);
    const [upper, setUpper] = useState(false);
    const onKey = useCallback((value) => value === "case" ? setUpper((now) => !now) : value === "done" ? onSubmit() : onChange((typed) => edit(typed, value, MAX_LINK)), [onChange, onSubmit]);
    const onAction = (action) => {
      if (action !== "square") return false;
      onKey("delete");
      return true;
    };
    return jsx(FocusScope, { wrap: true, onAction, children: jsxs(View, { style: { width: 564, flexDirection: "row", flexWrap: "wrap", gap: 12, direction: "ltr" }, children: [
      ...CHARACTERS.map((character) => {
        const typed = upper ? character : character.toLowerCase();
        return jsx(Key, { label: typed, value: typed, onKey }, character);
      }),
      jsx(Key, { wide: true, label: t2(upper ? "keyboard.lowercase" : "keyboard.uppercase"), value: "case", onKey }, "case"),
      jsx(Key, { wide: true, label: t2("keyboard.delete"), value: "delete", onKey }, "delete"),
      jsx(Key, { wide: true, label: t2("keyboard.clear"), value: "clear", onKey }, "clear"),
      jsx(Key, { wide: true, label: t2("keyboard.done"), value: "done", onKey }, "done")
    ] }) });
  });

export { Keyboard };
