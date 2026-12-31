// Browse, 1.0.2: the PS4 app's page. The game in focus large over one shelf of covers; L2 and R2 (or Up and Down) turn
// to the shelf before or after, each kept where the player left it. Until 1.0.2 this was Discover's lanes over the
// catalog's grid, ten sections of one long page.

import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useState } from 'react';
import { FocusScope, Text, View } from '@ps5-react/core';
import { FilterDrawer } from './FilterDrawer.jsx';
import { Hero } from './Hero.jsx';
import { Shelf } from './Shelf.jsx';
import { ShelfLine } from './ShelfLine.jsx';
import { moveOnShelf, onShelf, openShelf, placeOn, shelfState } from './shelf-state.js';
import { shelvesFor } from './shelves.js';
import { formatNumber2 } from '../i18n/core.js';
import { useLocale, useT } from '../i18n/index.js';
import { activeCount, genreLabel, sortLabel } from '../state/catalog.js';
import { useNavActions, useNavState } from '../state/nav.jsx';
import { useRecent } from '../state/recent.js';
import { useStore } from '../state/store.jsx';
import { openPreview } from '../ui/QuickPreview.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, HEAVY, SEMIBOLD, line } from '../ui/joui.jsx';
import { lightGame, unlight } from '../ui/lightBar.js';
import { lightRoom } from '../ui/room.js';

var LINE_Y = 740, TILES_Y = 806;
var ROW = "shelf:row";
var nameOf = (shelf, t2) => shelf.name ? shelf.name() : t2(shelf.title);
function Empty({ onClear }) {
  const t2 = useT();
  return jsxs(View, { style: { position: "absolute", left: EDGE, top: 260, width: 1100, gap: 24 }, children: [
    jsx(Text, { style: line(HEAVY, 62, colors.fg), children: t2("catalog.empty.filtersTitle") }),
    jsx(View, { focusKey: ROW, autoFocus: true, onPress: onClear, style: ({ focused }) => ({ alignSelf: "flex-start", height: 66, justifyContent: "center", borderRadius: 10, borderWidth: 4, borderColor: focused ? colors.accentHi : "#00000000", backgroundColor: colors.fg, paddingHorizontal: 40 }), children: jsx(Text, { style: line(SEMIBOLD, 26, colors.canvas), children: t2("catalog.empty.browseAll") }) })
  ] });
}

// Browse stays mounted under the other pages: back on it, the room is its own game's again, not the last page's.
function Relight({ game }) {
  const shown = useNavState().top.name === "browse";
  useEffect(() => {
    if (shown) lightRoom(game.art.cover);
  }, [shown, game.id]);
  return null;
}
function Shelves({ onFilters }) {
  const t2 = useT();
  const { locale } = useLocale();
  const { openGame } = useNavActions();
  const store = useStore();
  const recent = useRecent();
  const [state, setState] = useState(shelfState);
  useEffect(() => onShelf(setState), []);
  const { wishlist, filters, sort, query } = store;
  const shelves = useMemo(() => shelvesFor({ wishlist, recent, store: { wishlist, filters, sort, query } }), [wishlist, recent, filters, sort, query]);
  const names = useMemo(() => shelves.map((shelf) => nameOf(shelf, t2)), [shelves, locale]);
  const on = Math.max(0, shelves.findIndex((shelf) => shelf.id === state.shelf));
  const shelf = shelves[on];
  const list = shelf.list();
  const at = placeOn(shelf.id, list);
  // Every game: how it is sorted, and by how many filters it is cut down, said beside the place.
  const filtered = activeCount(filters);
  const note = shelf.id === "all" ? [sortLabel(sort), filtered ? `${t2("filters.title")} ${formatNumber2(filtered)}` : null].filter(Boolean).join("  \u00b7  ") : void 0;
  const game = list[at];
  useEffect(() => {
    if (game) lightGame("shelf", game);
    return () => unlight("shelf");
  }, [game?.id]);
  const turn = (forward) => {
    const next = shelves[on + (forward ? 1 : -1)];
    if (!next) return false;
    openShelf(next.id);
    return true;
  };
  const onAction = (action) => {
    if (action === "l2" || action === "r2") {
      turn(action === "r2");
      return true;
    }
    if (action === "triangle") {
      onFilters();
      return true;
    }
    if (!game) return false;
    if (action === "square") store.toggleWish(game.id);
    else if (action === "options") openPreview(game, ROW);
    else return false;
    return true;
  };
  const label = shelf.ranked ? t2("browse.rank", { at: formatNumber2(at + 1), shelf: nameOf(shelf, t2) }) : game?.genres[0] ? genreLabel(game.genres[0]) : game?.platform.toUpperCase();
  return jsxs(FocusScope, { onAction, children: [
    game ? jsx(Relight, { game }) : null,
    game ? jsx(Hero, { game, label, near: [list[at + 1], list[at - 1]] }) : jsx(Empty, { onClear: store.clearFilters }),
    jsx(ShelfLine, { names, on, at, count: list.length, top: LINE_Y - 4, note }),
    game ? jsx(Shelf, { list, at, top: TILES_Y, focusKey: ROW, onMove: (next) => moveOnShelf(shelf.id, next, list[next].id), onTurn: turn, onPress: () => {
      moveOnShelf(shelf.id, at, game.id);
      openGame(game.id, ROW);
    } }, shelf.id) : null
  ] });
}
var ShelvesShown = memo(Shelves);
var BrowsePage = memo(function BrowsePage2() {
  const [open, setOpen] = useState(false);
  const { focusLater } = useNavActions();
  const [drawer] = useState(() => ({
    open: () => setOpen(true),
    close: (changed) => {
      setOpen(false);
      if (changed) openShelf("all", 0);
      focusLater(ROW);
    }
  }));
  return jsxs(Fragment, { children: [
    jsx(ShelvesShown, { onFilters: drawer.open }),
    // Between the bar and the hints, which stay in view over it.
    jsx(View, { pointerEvents: "box-none", style: { position: "absolute", left: 0, right: 0, top: 116, bottom: 84, zIndex: open ? 30 : 0 }, children: jsx(FilterDrawer, { open, onClose: drawer.close }) })
  ] });
});

export { BrowsePage };
