// ../pub-game-store/native/game/About.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): folded, the story shows its first paragraphs whole instead of fading into a band of the canvas's
// color, which drew a slab over the room.

import { jsx, jsxs } from 'react/jsx-runtime';
import { useState } from 'react';
import { LayoutAnimation, Text, View } from '@ps5-react/core';
import { Heading } from './Heading.jsx';
import { LATIN_IN_RTL, useLocale, useT } from '../i18n/index.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { colors, radius } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';
import { LIGHT } from '../ui/light-motion.js';

  var WIDTH = 1060, FOLDED = 520;
  var isHeading = (text) => text.length < 70 && text === text.toUpperCase() && text !== text.toLowerCase();
  // The paragraphs shown folded: the first ones, up to about FOLDED letters, never ending on a heading.
  function firstOf(paragraphs) {
    let count = 0, letters = 0;
    while (count < paragraphs.length && (count === 0 || letters + paragraphs[count].length <= FOLDED)) letters += paragraphs[count++].length;
    while (count > 1 && count < paragraphs.length && isHeading(paragraphs[count - 1])) count--;
    return paragraphs.slice(0, count);
  }
  var toggleBox = ({ focused }) => ({ marginTop: 24, alignSelf: "flex-start", height: 52, justifyContent: "center", borderRadius: radius.md, backgroundColor: focused ? GLASS_STRONG : GLASS, paddingHorizontal: 24 });
  function About({ paragraphs }) {
    const t2 = useT();
    const { rtl } = useLocale();
    const latin2 = rtl ? LATIN_IN_RTL : void 0;
    const [expanded, setExpanded] = useState(false);
    const first = firstOf(paragraphs);
    const more = first.length < paragraphs.length;
    const toggle = () => {
      if (!LIGHT) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setExpanded((value) => !value);
    };
    const story = jsx(View, { style: { marginTop: 18, width: WIDTH, gap: 16 }, children: (expanded ? paragraphs : first).map((paragraph, i) => isHeading(paragraph)
      ? jsx(Text, { style: [line(SEMIBOLD, 24, colors.fg, { width: WIDTH, marginTop: i ? 12 : 0 }), latin2], children: paragraph }, i)
      : jsx(Text, { style: [{ width: WIDTH, fontFamily: REGULAR, fontSize: 24, color: colors.muted, lineHeight: 37 }, latin2], children: paragraph }, i)) });
    // A story that is all in view is one thing to land on, so the page scrolls to it with the d-pad.
    if (!more) return jsxs(View, { scrollAnchor: true, focusKey: "game:about", focusable: true, style: { width: WIDTH + 40, marginHorizontal: -20, marginVertical: -12, borderRadius: radius.md, paddingHorizontal: 20, paddingVertical: 12 }, children: [jsx(FocusRing, {}), jsx(Heading, { children: t2("game.about") }), story] });
    return jsxs(View, { scrollAnchor: true, children: [
      jsx(Heading, { children: t2("game.about") }),
      story,
      jsxs(View, { focusKey: "game:about", onPress: toggle, style: toggleBox, children: [
        jsx(FocusRing, {}),
        jsx(Text, { style: line(SEMIBOLD, 22, colors.fg), children: t2(expanded ? "game.showLess" : "game.showMore") })
      ] })
    ] });
  }

export { About };
