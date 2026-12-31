// Jobee'sLair 1.0.2: a game's page above the fold, as the PS4 app lays it out: the cover large and sharp with the main
// button under it, and at its side the game's name, its facts and its copies. The room behind it is lit by the cover
// (ui/Room.jsx); until 1.0.2 the page drew its own backdrop and logo.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { DownloadButton } from './DownloadButton.jsx';
import { COVER } from './art.js';
import { canDownload } from './releases.js';
import { latin, useLocale, useT } from '../i18n/index.js';
import { formatNumber2 } from '../i18n/core.js';
import { genreLabel, listedId } from '../state/catalog.js';
import { formatSize } from '../state/size.js';
import { useStoreActions, useWishlist } from '../state/store.jsx';
import { Button2 } from '../ui/Button.jsx';
import { Cover } from '../ui/Cover.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, REGULAR, SEMIBOLD, Title, line } from '../ui/joui.jsx';

  var WIDTH = 1920 - 2 * EDGE - COVER.width - 72;
  var SEP = "  \xB7  ";
  var Art = memo(function Art2({ game }) {
    return jsxs(View, { style: COVER, children: [
      jsx(Cover, { game, style: COVER }),
      jsx(View, { style: [COVER, { position: "absolute", left: 0, top: 0, borderWidth: 1, borderColor: "#ffffff2e" }] })
    ] });
  });
  // (Right to left, a mark on each side of the dots keeps a number from joining the Latin word before it.)
  function facts(game, t2, rtl) {
    return [
      ...game.genres.slice(0, 3).map(genreLabel),
      game.year ? String(game.year) : null,
      game.sizeGb != null ? formatSize(game.sizeGb) : null,
      game.ratingCount ? `${game.stars.toFixed(1)} (${t2("game.ratings", { count: formatNumber2(game.ratingCount) })})` : null,
      game.metacritic ? `${t2("game.metacritic")} ${game.metacritic}` : null
    ].filter(Boolean).join(rtl ? `\u200F${SEP}\u200F` : SEP);
  }
  // Square does the same from anywhere on the page; the button is there to be seen, and pressed where nothing else can be.
  function Favorite({ game }) {
    const t2 = useT();
    const { toggleWish } = useStoreActions();
    const wished = useWishlist().includes(listedId(game.id));
    return jsx(Button2, {
      variant: "outline",
      size: "sm",
      icon: wished ? "check" : null,
      label: t2(wished ? "game.favorite" : "game.addToFavorites"),
      onPress: () => toggleWish(game.id),
      autoFocus: !canDownload(game),
      focusKey: `favorite:${game.id}`,
      nextFocusUp: "nav:current",
      style: { marginTop: -8 }
    });
  }
  // (The title is sized for a little less than its room: its width is worked out, not measured.)
  var Head = memo(function Head2({ game }) {
    const t2 = useT();
    const { rtl } = useLocale();
    return jsxs(View, { style: { height: 200 }, children: [
      jsxs(View, { style: { height: 40, flexDirection: "row", justifyContent: "space-between", gap: 24 }, children: [
        jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi, { flexShrink: 1 }), children: latin(rtl, [game.genres[0] ? genreLabel(game.genres[0]) : null, game.developer || game.publisher].filter(Boolean).join(SEP)) }),
        jsx(Favorite, { game })
      ] }),
      jsx(View, { style: { height: 108 }, children: jsx(Title, { width: WIDTH, children: game.title }) }),
      jsx(Text, { style: line(REGULAR, 30, colors.muted, { width: WIDTH }), children: facts(game, t2, rtl) })
    ] });
  });
  // It fills the page's frame, but for the top edge of the pictures where there are some: the page goes on below.
  // `below`: where Down goes from the last thing here.
  function GameHero({ game, download, onDownloaded, onRequestDialog, below }) {
    return jsx(View, { scrollAnchor: true, style: { minHeight: game.shots.length ? 830 : 868, paddingHorizontal: EDGE, paddingTop: 18, paddingBottom: 24 }, children:
      jsx(DownloadButton, { onRequestDialog, game, start: download, onDownloaded, nextDown: below, cover: jsx(Art, { game }), head: jsx(Head, { game }) }, game.id) });
  }

export { GameHero };
