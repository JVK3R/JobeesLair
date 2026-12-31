// Jobee'sLair 1.0.2: over a game's copies, one line saying how the chosen one comes (its source's square, and words), the
// game's other versions (PS5, PS4, another region) to turn to, and how many links work. With no copies at all, the
// game's story takes their place.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { access, readyLinks } from './sources.js';
import { latin, useLocale, useT } from '../i18n/index.js';
import { activeService, serviceName } from '../state/debrid.js';
import { summaryOf } from '../state/catalog.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { colors, radius } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, REGULAR, SEMIBOLD, SOURCE_WORDS, SourceSquare, line } from '../ui/joui.jsx';

  function howOf(t2, release, listed) {
    if (!release) return { source: null, words: t2(listed ? "sources.title" : "download.button.unavailable") };
    const kind = release.debrid ? "torrent" : access(release);
    const source = kind === "direct" ? "direct" : kind === "torrent" ? "debrid" : "page";
    const service = release.debrid?.service ?? activeService();
    const words = kind === "torrent" && service ? t2("debrid.via").replace("TorBox", serviceName(service)) : t2(SOURCE_WORDS[source]);
    return { source, words: [words, release.provider?.replace(/^www\./, "")].filter(Boolean).join(" \xB7 ") };
  }
  function Version({ edition, here, name, onPress, focusKey }) {
    return jsxs(View, { focusKey, onPress, style: ({ focused }) => ({ height: 44, justifyContent: "center", borderRadius: radius.sm, backgroundColor: here ? colors.fg : focused ? GLASS_STRONG : GLASS, paddingHorizontal: 18 }), children: [
      jsx(FocusRing, { round: "sm" }),
      jsx(Text, { style: line(SEMIBOLD, 22, here ? colors.canvas : colors.fg), children: name })
    ] });
  }
  var HowItComes = memo(function HowItComes2({ game, release, releases, editions, onEdition }) {
    const t2 = useT();
    const { source, words } = howOf(t2, release, releases.length > 0);
    const ready = readyLinks(releases);
    // Two of one console's are told apart by their region, else by title ID.
    const nameOf = (edition) => [edition.platform.toUpperCase(), editions.some((other) => other !== edition && other.platform === edition.platform) ? edition.region || edition.titleId : null].filter(Boolean).join(" ");
    return jsxs(View, { style: { height: 70, flexDirection: "row", alignItems: "flex-start", gap: 12 }, children: [
      jsxs(View, { style: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: 14 }, children: [
        source ? jsx(SourceSquare, { source, size: 18 }) : null,
        jsx(Text, { style: line(SEMIBOLD, 30, colors.fg, { flex: 1 }), children: words })
      ] }),
      ...editions.length > 1 ? editions.map((edition) => jsx(Version, { focusKey: `download-version:${edition.id}`, here: edition.id === game.id, name: nameOf(edition), onPress: () => {
        if (edition.id !== game.id) onEdition(edition.id);
      } }, edition.id)) : [],
      ready ? jsx(View, { style: { height: 44, justifyContent: "center", marginLeft: 12 }, children: jsx(Text, { style: line(REGULAR, 24, colors.muted), children: t2("game.links", { count: ready }) }) }) : null
    ] });
  }, (a, b) => a.game === b.game && a.release === b.release && a.releases === b.releases);
  function NoCopies({ game }) {
    const { rtl } = useLocale();
    return jsx(Text, { style: { width: 1060, fontFamily: REGULAR, fontSize: 30, lineHeight: 44, color: colors.muted, numberOfLines: 7, ellipsizeMode: "tail" }, children: latin(rtl, summaryOf(game) ?? "") });
  }

export { HowItComes, NoCopies };
