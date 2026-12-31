// Jobee'sLair 1.0.2: the game in focus, over its shelf, as the PS4 app shows it: the cover large and sharp, and beside it
// what a player decides by. Its first lines come from its page's file, read once the selection rests on it: a held
// direction reads nothing.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useState } from 'react';
import { Image, Text, View } from '@ps5-react/core';
import { latin, useLocale, useT } from '../i18n/index.js';
import { formatNumber2 } from '../i18n/core.js';
import { genreLabel, summaryOf } from '../state/catalog.js';
import { useCardReadiness } from '../state/readiness-store.js';
import { formatSize } from '../state/size.js';
import { Cover } from '../ui/Cover.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, REGULAR, SEMIBOLD, SOURCE_WORDS, Tag, Title, line, sourceOf } from '../ui/joui.jsx';

var COVER = 508, TOP = 146, LEFT = EDGE + COVER + 64, WIDTH = 1920 - EDGE - LEFT;
var REST_MS = 140;
var SEP = "  \u00b7  ";
var ART = { width: COVER, height: COVER, borderRadius: 16 };

// The story's first lines for the game the selection rests on, and its neighbours' covers made ready.
function useRested(game, near) {
  const [rested, setRested] = useState(null);
  useEffect(() => {
    const id = setTimeout(() => {
      let story = "";
      try {
        story = summaryOf(game) ?? "";
      } catch {
      }
      setRested({ id: game.id, story });
      for (const other of near) if (other?.art.cover) Image.prefetch(other.art.cover, { width: COVER, height: COVER }).catch(() => {});
    }, REST_MS);
    return () => clearTimeout(id);
  }, [game.id]);
  return rested?.id === game.id ? rested.story : "";
}
function facts(game, t2) {
  return [
    ...game.genres.slice(0, 2).map(genreLabel),
    game.year ? String(game.year) : null,
    game.sizeGb != null ? formatSize(game.sizeGb) : null,
    game.ratingCount >= 50 ? `${game.stars.toFixed(1)} (${t2("game.ratings", { count: formatNumber2(game.ratingCount) })})` : null
  ].filter(Boolean).join(SEP);
}
var Hero = memo(function Hero2({ game, label, near }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const ready = useCardReadiness(game.id);
  const story = useRested(game, near);
  const source = sourceOf(game);
  const maker = game.developer || game.publisher;
  return jsxs(View, { style: { position: "absolute", left: 0, top: 0, width: 1920, height: 700 }, children: [
    jsxs(View, { style: [ART, { position: "absolute", left: EDGE, top: TOP }], children: [
      jsx(Cover, { game, style: ART }, game.id),
      jsx(View, { style: [ART, { position: "absolute", left: 0, top: 0, borderWidth: 1, borderColor: "#ffffff2e" }] })
    ] }),
    jsxs(View, { style: { position: "absolute", left: LEFT, top: 156, width: WIDTH }, children: [
      jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: latin(rtl, [label, maker].filter(Boolean).join(SEP)) }),
      jsx(View, { style: { height: 112 }, children: jsx(Title, { width: WIDTH, children: game.title }) }),
      jsx(Text, { style: line(REGULAR, 30, colors.muted), children: facts(game, t2) }),
      jsxs(View, { style: { marginTop: 24, flexDirection: "row", gap: 12 }, children: [
        jsx(Tag, { label: t2(SOURCE_WORDS[source]), source }),
        ready ? jsx(Tag, { label: t2(`ready.stage.${ready.stage}`), lit: true }) : null,
        jsx(Tag, { label: (game.platforms ?? [game.platform]).map((name) => name.toUpperCase()).join(" / ") })
      ] }),
      jsx(Text, { style: { marginTop: 32, width: 1060, fontFamily: REGULAR, fontSize: 30, lineHeight: 44, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: latin(rtl, story) })
    ] })
  ] });
});

export { Hero };
