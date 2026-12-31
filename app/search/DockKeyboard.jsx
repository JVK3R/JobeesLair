// The search page's own keys (0.5.0 Pre Release 3), for a console where the PS5's keyboard does not open and players who
// pick them in Settings: the results follow as you type. 1.0.2: glass keys at the left of the page as on PS4 (ten to a
// row, as on a keyboard), with the results beside them in reach of Right; they were a sheet over the results before.
// Every key has a focus key ("key:a"), so the page can come back to them. What the buttons do while they are up is the
// page's (search/index.jsx).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { useT } from '../i18n/index.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { colors } from '../ui/colors.js';
import { GLASS, HAIRLINE, SEMIBOLD, line } from '../ui/joui.jsx';

var KEY = 80, GAP = 10, KEYS_WIDTH = 10 * KEY + 9 * GAP;
var ROWS = ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm,.-"].map((row) => row.split(""));
var FIRST_KEY = "key:q";
var LETTER = line(SEMIBOLD, 30, colors.fg), WORD = line(SEMIBOLD, 24, colors.fg);
// The keys stay in a keyboard's order in a right-to-left language.
var ROW = { flexDirection: "row", gap: GAP, direction: "ltr" };
var FOCUSED = "#ffffff44";

var Key = memo(function Key2({ label, value, onKey, width = KEY, id = value }) {
  const word = width > KEY;
  return jsxs(View, { focusKey: `key:${id}`, autoFocus: id === "q", onPress: () => onKey(value), style: ({ focused, pressed }) => ({ width, height: KEY, alignItems: "center", justifyContent: "center", borderRadius: 8, borderWidth: 1, borderColor: HAIRLINE, backgroundColor: pressed ? "#ffffff66" : focused ? FOCUSED : GLASS }), children: [
    jsx(FocusRing, { round: "sm" }),
    jsx(Text, { style: word ? WORD : LETTER, children: label })
  ] });
});
// `onKey` is told the letter, " ", "delete", "clear" or "done".
var Keys = memo(function Keys2({ onKey }) {
  const t2 = useT();
  const two = KEY * 2 + GAP;
  return jsxs(View, { style: { width: KEYS_WIDTH, gap: GAP }, children: [
    ...ROWS.map((row, at) => jsx(View, { style: ROW, children: row.map((letter) => jsx(Key, { label: letter, value: letter, onKey }, letter)) }, at)),
    jsxs(View, { style: ROW, children: [
      jsx(Key, { label: t2("keyboard.space"), value: " ", id: "space", onKey, width: two * 2 + GAP }, "space"),
      jsx(Key, { label: t2("keyboard.delete"), value: "delete", onKey, width: two }, "delete"),
      jsx(Key, { label: t2("keyboard.clear"), value: "clear", onKey, width: two }, "clear"),
      jsx(Key, { label: t2("hints.search"), value: "done", onKey, width: two }, "done")
    ] }, "foot")
  ] });
});

export { FIRST_KEY, KEYS_WIDTH, Keys };
