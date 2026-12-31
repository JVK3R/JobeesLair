// "What's new" (0.5.0 Pre Release 4): shown once, a moment after the store first comes up on a release that has
// one (state/whats-new.js), so what it brings is found. Two buttons: open the Homebrew section, or close it.
// Circle closes it too.

import '../assets/Exo2.ttf';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useRef, useState } from 'react';
import { FocusScope, Text, View, motion } from '@ps5-react/core';
import { tWhole, useT } from '../i18n/index.js';
import { useNavActions } from '../state/nav.jsx';
import { lastWhatsNewSeen, markWhatsNewSeen, shouldShowWhatsNew } from '../state/whats-new.js';
import { FocusRing } from './FocusRing.jsx';
import { JLMark } from './JLMark.jsx';
import { LongText } from './LongText.jsx';
import { colors, radius } from './colors.js';
import { HAIRLINE, HEAVY, SEMIBOLD, line } from './joui.jsx';

  // After the store's reveal (index.jsx CURTAIN_MS) has finished.
  var DELAY_MS = 4500;
  // 1.0.2's: the new look, Get everything, steadier downloads, what is installed.
  var ITEMS = ["whatsNew.look", "whatsNew.everything", "whatsNew.steady", "whatsNew.installed"];
  // A player who saw none of the panels since 0.5.2 (a new install, or an update from 0.5.1 or earlier) still learns there
  // that the anonymous stats are on and where they turn off: 0.5.2's online item takes the last place.
  var SAW_ONLINE = ["0.5.2", "0.5.3", "0.5.4", "0.5.5", "0.5.6"];
  var itemsFor = (seen) => SAW_ONLINE.includes(seen) ? ITEMS : [...ITEMS.slice(0, 3), "whatsNew.online"];
  var text = (size, color, extra) => ({ fontFamily: "Exo2", fontSize: size, lineHeight: Math.round(size * 1.35), color, ...extra });
  function ButtonFace({ label, primary }) {
    return jsxs(Fragment, { children: [
      jsx(FocusRing, { round: "md" }),
      jsx(Text, { style: { fontFamily: "Exo2-SemiBold", fontSize: 24, lineHeight: 31, color: primary ? colors.canvas : colors.fg }, children: label })
    ] });
  }
  function WhatsNew() {
    const t2 = useT();
    const { push } = useNavActions();
    const [open, setOpen] = useState(false);
    // Read before closing marks this release seen.
    const [items] = useState(() => itemsFor(lastWhatsNewSeen()));
    const done = useRef(false);
    useEffect(() => {
      if (!shouldShowWhatsNew()) return void 0;
      const id = setTimeout(() => setOpen(true), DELAY_MS);
      return () => clearTimeout(id);
    }, []);
    if (!open) return null;
    const close = (then) => {
      if (done.current) return;
      done.current = true;
      markWhatsNewSeen();
      setOpen(false);
      then?.();
    };
    return jsx(View, { style: { position: "absolute", top: 0, left: 0, width: 1920, height: 1080, zIndex: 90, alignItems: "center", justifyContent: "center", backgroundColor: "#000000b3" }, children: jsx(FocusScope, { trap: true, autoFocus: true, onBack: () => (close(), true), children: jsxs(motion.View, { initial: { y: 24, opacity: 0 }, animate: { y: 0, opacity: 1 }, transition: { type: "tween", duration: 0.3, ease: [0.22, 1, 0.36, 1] }, style: { width: 1120, gap: 30, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas2, paddingHorizontal: 56, paddingVertical: 48 }, children: [
      jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 24 }, children: [
        jsx(JLMark, { height: 44 }),
        jsx(Text, { style: line(HEAVY, 52, colors.fg, { letterSpacing: -1 }), children: t2("whatsNew.title") })
      ] }),
      // Ruled rows, as the terms on the way in: what it is, then what it does.
      jsx(View, { style: { borderBottomWidth: 2, borderColor: HAIRLINE }, children: items.map((item) => jsxs(View, { style: { flexDirection: "row", gap: 28, borderTopWidth: 2, borderColor: HAIRLINE, paddingVertical: 20 }, children: [
        jsx(Text, { style: line(SEMIBOLD, 26, colors.fg, { width: 290, numberOfLines: 2, lineHeight: 34 }), children: t2(item) }),
        jsx(LongText, { style: text(24, colors.muted, { lineHeight: 34 }), box: { flex: 1 }, children: tWhole(`${item}Detail`) })
      ] }, item)) }),
      jsxs(View, { style: { flexDirection: "row", justifyContent: "flex-end", gap: 16 }, children: [
        jsx(View, { focusKey: "whatsnew:homebrew", onPress: () => close(() => push({ name: "homebrew" }, "nav:homebrew")), style: (state) => [{ position: "relative", height: 60, justifyContent: "center", borderRadius: radius.md, paddingHorizontal: 28, backgroundColor: state.focused ? colors.surface3 : colors.surface2 }], children: jsx(ButtonFace, { label: t2("whatsNew.openHomebrew") }) }),
        jsx(View, { focusKey: "whatsnew:done", autoFocus: true, onPress: () => close(), style: (state) => [{ position: "relative", height: 60, justifyContent: "center", borderRadius: radius.md, paddingHorizontal: 34, backgroundColor: colors.fg }], children: jsx(ButtonFace, { label: t2("whatsNew.done"), primary: true }) })
      ] })
    ] }) }) });
  }

export { WhatsNew };
