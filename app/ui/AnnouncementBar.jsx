// Announcements from the maker (state/online.js), as the PS4 app shows them (1.0.2): one line on glass under the bar, a
// red dot for a warning and an ice one for the rest, taking turns when there are more. It stands clear of every page, so
// nothing moves when it comes or goes (until 1.0.2 the pages made room for it).

import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';
import { AnimatePresence, Text, View, motion } from '@ps5-react/core';
import { latin, useLocale } from '../i18n/index.js';
import { useNavState } from '../state/nav.jsx';
import { useOnline } from '../state/online.js';
import { colors } from './colors.js';
import { EDGE, GLASS, RED, SEMIBOLD, line } from './joui.jsx';

  // How long one stays: longer for more to read.
  var turnOf = (note) => Math.max(6e3, 2500 + note.text.length * 60);
  var FADE = { type: "tween", duration: 0.35, ease: "easeOut" };
  function AnnouncementBar() {
    const { rtl } = useLocale();
    const { announcements } = useOnline();
    const [index, setIndex] = useState(0);
    const count = announcements.length;
    const at = count ? index % count : 0;
    // My PS5 has its parts on that line (downloads/Parts.jsx), as on PS4.
    const { top } = useNavState();
    const note = top?.name === "downloads" || top?.name === "storage" ? void 0 : announcements[at];
    useEffect(() => {
      if (count < 2 || !note) return void 0;
      const id = setTimeout(() => setIndex(at + 1), turnOf(note));
      return () => clearTimeout(id);
    }, [count, at, note?.id]);
    return jsx(AnimatePresence, { mode: "wait", children: note ? jsxs(motion.View, { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: FADE }, transition: FADE, style: { position: "absolute", ...rtl ? { right: EDGE } : { left: EDGE }, top: 106, height: 36, maxWidth: 1190, zIndex: 30, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, backgroundColor: GLASS, paddingHorizontal: 18 }, children: [
      jsx(View, { style: { width: 10, height: 10, borderRadius: 5, backgroundColor: note.level === "warning" ? RED : colors.accentHi } }),
      jsx(Text, { style: line(SEMIBOLD, 20, colors.fg, { flexShrink: 1 }), children: latin(rtl, note.text) })
    ] }, note.id) : null });
  }

export { AnnouncementBar };
