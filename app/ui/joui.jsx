// Jobee'sLair 1.0.2: the pieces every page is built from, the PS4 app's own look (its measurements, on the same
// 1920 x 1080 canvas): keycaps, source squares, tags, and the heavy title that shrinks until it fits.

import '../assets/Exo2.ttf';
import '../assets/Exo2-SemiBold.ttf';
import '../assets/Exo2-ExtraBold.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { colors } from './colors.js';

var REGULAR = "Exo2", SEMIBOLD = "Exo2-SemiBold", HEAVY = "Exo2-ExtraBold";
// The page's edges, and the foot's line of hints.
var EDGE = 96, FOOT = 1014;
var GLASS = "#ffffff16", GLASS_STRONG = "#ffffff22", HAIRLINE = "#ffffff22";
var GREEN = "#3ddc84", RED = "#ff1e27";

// One line of text, its box as tall as the type so it can be placed by its middle.
var line = (fontFamily, fontSize, color, extra) => ({ fontFamily, fontSize, color, lineHeight: Math.round(fontSize * 1.3), numberOfLines: 1, ellipsizeMode: "tail", ...extra });

var CAP = { height: 36, borderRadius: 6, borderWidth: 2, borderColor: "#f3f6fb3c", backgroundColor: GLASS, paddingHorizontal: 11, alignItems: "center", justifyContent: "center" };
var CAP_TEXT = line(SEMIBOLD, 20, colors.fg);
var Keycap = memo(function Keycap2({ label }) {
  return jsx(View, { style: CAP, children: jsx(Text, { style: CAP_TEXT, children: label }) });
});

// Where a game's file comes from, one look along a row: filled green downloads at once, an outlined one is read from
// the host's page first, blue needs a debrid service.
var sourceOf = (game) => game.direct ? "direct" : game.providers?.length && game.providers.every((name) => name === "torrent") ? "debrid" : "page";
var SQUARES = { direct: { backgroundColor: GREEN }, page: { borderWidth: 3, borderColor: GREEN, backgroundColor: colors.canvas }, debrid: { backgroundColor: "#3a86ff" } };
var SOURCE_WORDS = { direct: "filters.access.direct", page: "sources.section.page", debrid: "sources.section.torrent" };
function SourceSquare({ source, size = 16, style }) {
  return jsx(View, { style: [{ width: size, height: size, borderRadius: 3 }, SQUARES[source], style] });
}

// A fact a player decides by, on glass.
function Tag({ label, source, lit }) {
  return jsxs(View, { style: { height: 50, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 6, backgroundColor: lit ? "#4cc9f028" : GLASS, paddingHorizontal: 16 }, children: [
    source ? jsx(SourceSquare, { source }) : null,
    jsx(Text, { style: line(SEMIBOLD, 24, lit ? colors.accentHi : colors.fg), children: label })
  ] });
}

// Exo 2 ExtraBold's advance widths from space to "~", in thousandths of the size.
var ADVANCE = [213,316,384,728,588,915,763,213,369,369,455,529,249,395,252,572,646,451,591,573,649,561,600,536,632,600,268,268,511,574,508,529,782,669,651,597,693,588,566,659,704,308,390,657,547,935,731,698,633,698,663,599,613,696,656,991,662,635,596,355,572,355,481,448,375,581,607,519,609,578,416,594,612,291,292,586,344,883,612,601,611,607,440,543,425,605,585,864,588,585,534,350,269,350,506];
// (Another script's letters are counted wide: a title in Japanese gets the size it needs, never one too big.)
var advance = (text) => {
  let sum = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    sum += ADVANCE[code - 32] ?? (code < 0x250 ? 640 : 1000);
  }
  return sum / 1000;
};
// About how wide a line of SemiBold is (a little under ExtraBold's own widths): what still fits a row of names.
var widthOf = (text, size) => advance(text) * size * 0.97;
// The sizes the font is baked at (assets.config.js), largest first.
var TITLE_SIZES = [84, 72, 62, 52];
var titleSize = (text, width) => {
  const wide = advance(text);
  // (24 px kept back: the widths are the letters' own, without the pairs the font draws closer or wider.)
  return TITLE_SIZES.find((size) => wide * size - 1.5 * text.length <= width - 24) ?? TITLE_SIZES[TITLE_SIZES.length - 1];
};
function Title({ children, width, style }) {
  const size = titleSize(children, width);
  return jsx(Text, { style: [line(HEAVY, size, colors.fg, { width, letterSpacing: -1.5 }), style, { marginTop: ((style?.marginTop ?? 0) + (84 - size) * 0.6) | 0 }], children });
}

export { EDGE, FOOT, GLASS, GLASS_STRONG, GREEN, HAIRLINE, HEAVY, Keycap, RED, REGULAR, SEMIBOLD, SOURCE_WORDS, SourceSquare, Tag, Title, line, sourceOf, titleSize, widthOf };
