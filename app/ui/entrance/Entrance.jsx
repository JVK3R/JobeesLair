// Jobee'sLair 1.0.2 Pre Release 8: the way in, on every launch. The boot shot (shaders.js) plays, its camera comes to rest beside the
// mark, and the terms stand next to it: free, only what's yours, as is. Nothing of the store is mounted until the
// player accepts; then the lights go out, the store is built in the dark, and the camera goes through the mark into it.
// Back does nothing here: the only way on is Accept. Without a GPU scene the same page stands on the plain canvas.

import '../../assets/Exo2.ttf';
import '../../assets/Exo2-SemiBold.ttf';
import '../../assets/Exo2-ExtraBold.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useRef, useState } from 'react';
import { FocusScope, SceneBackdrop, Text, View, motion } from '@ps5-react/core';
import { getLocale, t, tWhole } from '../../i18n/core.js';
import { latin } from '../../i18n/index.js';
import { isRTL } from '../../i18n/locales.js';
import { CREATOR, VERSION_LABEL } from '../../version.js';
import { FocusRing } from '../FocusRing.jsx';
import { JLMark } from '../JLMark.jsx';
import { LongText } from '../LongText.jsx';
import { colors, radius } from '../colors.js';
import { EASE_OUT } from '../ease.js';
import { HAIRLINE, HEAVY, REGULAR, SEMIBOLD, line } from '../joui.jsx';
import { logical } from '../scale.js';
import { begin, follow, hurry, leave } from './lair.js';

var ACCEPT_KEY = "notice:accept", FILM_KEY = "notice:film";
var FULL = { position: "absolute", left: 0, top: 0, width: 1920, height: 1080 };
// The words' column, on the side the mark leaves free.
var SIDE = 96, WIDTH = 768, LABEL = 196;
// A press meant for the film doesn't accept anything.
var SETTLE_MS = 400;

// One piece of the page, coming up into place after the ones above it.
function Rise({ order, children }) {
  return jsx(motion.View, { initial: { y: logical(22), opacity: 0 }, animate: { y: 0, opacity: 1 }, transition: { type: "tween", duration: 0.5, delay: 0.07 * order, ease: EASE_OUT }, children });
}
function Term({ order, name, children }) {
  return jsx(Rise, { order, children: jsxs(View, { style: { flexDirection: "row", borderTopWidth: 2, borderColor: HAIRLINE, paddingVertical: 24 }, children: [
    jsx(Text, { style: line(SEMIBOLD, 26, colors.fg, { width: LABEL, numberOfLines: 2, lineHeight: 34 }), children: name }),
    jsx(LongText, { style: { fontFamily: REGULAR, fontSize: 24, lineHeight: 34, color: colors.muted, width: WIDTH - LABEL }, box: { width: WIDTH - LABEL }, children })
  ] }) });
}
// The app's main button: white, dark words, the ring around it. The cap says which button.
function Accept({ onPress }) {
  return jsxs(View, { focusKey: ACCEPT_KEY, autoFocus: true, onPress, style: { width: WIDTH, height: 104, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 20, borderRadius: radius.md, backgroundColor: colors.fg }, children: [
    jsx(View, { style: { width: 44, height: 44, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas }, children: jsx(Text, { style: line(SEMIBOLD, 26, colors.fg), children: "X" }) }),
    jsx(Text, { style: line(SEMIBOLD, 30, colors.canvas), children: t("notice.enter") }),
    jsx(FocusRing, {})
  ] });
}
function Words({ rtl, onPress }) {
  return jsxs(View, { style: { position: "absolute", top: 0, height: 1080, width: WIDTH, ...rtl ? { left: SIDE } : { left: 1920 - SIDE - WIDTH }, justifyContent: "center" }, children: [
    jsx(Rise, { order: 0, children: jsx(Text, { style: line(SEMIBOLD, 30, colors.muted, { width: WIDTH }), children: "Jobee'sLair" }) }),
    jsx(Rise, { order: 1, children: jsx(Text, { style: { fontFamily: HEAVY, fontSize: 62, lineHeight: 74, letterSpacing: -1, color: colors.fg, width: WIDTH, marginTop: 4, marginBottom: 34 }, children: t("notice.title") }) }),
    jsx(Term, { order: 2, name: t("notice.free"), children: tWhole("notice.termsText", { creator: CREATOR }) }),
    jsx(Term, { order: 3, name: t("notice.yours"), children: tWhole("notice.strictText") }),
    jsx(Term, { order: 4, name: t("notice.asIs"), children: tWhole("notice.disclaimerText") }),
    jsx(Rise, { order: 5, children: jsxs(View, { style: { borderTopWidth: 2, borderColor: HAIRLINE, paddingTop: 34, gap: 22 }, children: [
      jsx(Accept, { onPress }),
      jsxs(View, { style: { flexDirection: "row", justifyContent: "space-between", gap: 24 }, children: [
        jsx(Text, { style: line(REGULAR, 21, colors.muted, { flexShrink: 1, numberOfLines: 2 }), children: t("notice.agreement") }),
        jsx(Text, { style: line(REGULAR, 21, colors.subtle), children: latin(rtl, VERSION_LABEL) })
      ] })
    ] }) })
  ] });
}
function Entrance({ onDone }) {
  const [rtl] = useState(() => isRTL(getLocale()));
  // "film" while the shot plays, then "words" over the scene or "plain" without one.
  const [page, setPage] = useState(() => begin(rtl) ? "film" : "plain");
  const ready = useRef(0), done = useRef(false);
  useEffect(() => {
    if (page !== "film") {
      ready.current = Date.now() + SETTLE_MS;
      return void 0;
    }
    return follow((drawn) => setPage(drawn ? "words" : "plain"));
  }, [page]);
  const accept = () => {
    if (done.current || Date.now() < ready.current) return;
    done.current = true;
    leave(onDone);
  };
  return jsxs(View, { style: [{ width: 1920, height: 1080 }, { direction: rtl ? "rtl" : "ltr" }], children: [
    page === "plain" ? jsx(View, { style: [FULL, { backgroundColor: colors.canvas }], children: jsx(View, { style: { position: "absolute", top: 390, ...rtl ? { left: 1160 } : { left: 260 } }, children: jsx(JLMark, { height: 300 }) }) }, "plain") : jsx(SceneBackdrop, {}, "scene"),
    jsx(FocusScope, { trap: true, autoFocus: true, onBack: () => true, children: page === "film"
      ? jsx(View, { focusKey: FILM_KEY, autoFocus: true, onPress: hurry, style: FULL })
      : jsx(Words, { rtl, onPress: accept }) }, page === "film" ? "film" : "words")
  ] });
}

export { ACCEPT_KEY, Entrance };
