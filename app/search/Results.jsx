// Jobee'sLair 1.0.2: the search's results, as on PS4: glass rows at the right of the page, each with its picture, its name,
// a line of facts and where it comes from. There can be thousands: only the rows near the screen are mounted
// (VirtualList), and a step along them redraws the slim bar beside them and nothing else.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FocusScope, ScrollView, Text, View, VirtualList, useFocusActions } from '@ps5-react/core';
import { HomebrewArt } from '../homebrew/HomebrewArt.jsx';
import { SEP, categoryOf, lightOf, standing, starsOf } from '../homebrew/words.js';
import { latin, useLocale, useT } from '../i18n/index.js';
import { filterGames, genreLabel, listedId, sortGames } from '../state/catalog.js';
import { idFirst } from '../state/catalog-index.js';
import { searchApps } from '../state/homebrew-index.js';
import { homebrew, useHomebrewStatus } from '../state/homebrew-store.js';
import { useNavActions } from '../state/nav.jsx';
import { useCardReadiness } from '../state/readiness-store.js';
import { formatSize } from '../state/size.js';
import { useWishlist } from '../state/store.jsx';
import { Cover } from '../ui/Cover.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { colors } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, GREEN, HAIRLINE, REGULAR, SEMIBOLD, SOURCE_WORDS, SourceSquare, line, sourceOf } from '../ui/joui.jsx';
import { lightGame, unlight } from '../ui/lightBar.js';
import { lightRoom } from '../ui/room.js';
import { logical } from '../ui/scale.js';
import { rememberSearch } from './history.js';
import { searchGames } from './match.js';

var WIDTH = 764, HEIGHT = 96, GAP = 12, ART = 72;
// Room round the rows for the frame of the one in focus, inside the scrolled box.
var BLEED = 12;
// The list and the slim bar beside it (which stands in the page's edge).
var LIST = 568, LIST_WIDTH = WIDTH + 2 * BLEED + 12, SHOWN = 5;
var NAME = line(SEMIBOLD, 30, colors.fg), FACTS = line(REGULAR, 22, colors.subtle), SAYS = line(SEMIBOLD, 22, colors.subtle);
var PICTURE = { width: ART, height: ART, borderRadius: 8 };
var TONES = { direct: GREEN, page: GREEN, debrid: "#6ea8ff" };

// The row in focus: what Square and Options act on (search/index.jsx), and where the bar stands.
var focused = null;
var follow = null;
var focusedResult = () => focused;
function focusRow(row) {
  focused = row;
  follow?.(row.index);
}
function blurRow(key) {
  if (focused?.key === key) focused = null;
}

var rowStyle = ({ focused: on }) => ({ width: WIDTH, height: HEIGHT, flexDirection: "row", alignItems: "center", gap: 20, borderRadius: 10, borderWidth: 1, borderColor: HAIRLINE, backgroundColor: on ? GLASS_STRONG : GLASS, paddingLeft: 11, paddingRight: 27 });
// (A function, not a component: a row is as few elements as it can be.)
var row = ({ focusKey, onPress, onFocus, onBlur, art, name, facts, right }) => jsxs(View, { focusKey, onPress, onFocus, onBlur, style: rowStyle, children: [
  jsx(FocusRing, { round: "md" }),
  art,
  jsxs(View, { style: { flex: 1, gap: 4 }, children: [
    jsx(Text, { style: NAME, children: name }),
    jsx(Text, { style: FACTS, children: facts })
  ] }),
  jsx(View, { style: { alignItems: "flex-end", gap: 6 }, children: right })
] });

// Where the game stands on this console, or that it is a favorite: under where it comes from.
function Standing({ id }) {
  const t2 = useT();
  const ready = useCardReadiness(id);
  const wished = useWishlist().includes(listedId(id));
  if (!ready && !wished) return null;
  return jsx(Text, { style: [SAYS, { color: colors.accentHi }], children: [ready ? t2(`ready.stage.${ready.stage}`) : null, wished ? t2("browse.favorited") : null].filter(Boolean).join(SEP) });
}
var GameRow = memo(function GameRow2({ game, index, onOpen }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const key = `card:${game.id}`;
  const source = sourceOf(game);
  return row({
    focusKey: key,
    onPress: () => onOpen(game, key, index),
    onFocus: () => {
      focusRow({ key, index, game });
      lightGame(key, game);
    },
    onBlur: () => {
      blurRow(key);
      unlight(key);
    },
    art: jsx(Cover, { game, style: PICTURE, label: false }),
    name: latin(rtl, game.title),
    facts: latin(rtl, [game.platform.toUpperCase(), game.genres[0] ? genreLabel(game.genres[0]) : null, game.developer || game.publisher, game.sizeGb != null ? formatSize(game.sizeGb) : null].filter(Boolean).join(SEP)),
    right: [
      jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 10 }, children: [
        jsx(SourceSquare, { source }),
        jsx(Text, { style: [SAYS, { color: TONES[source] }], children: t2(SOURCE_WORDS[source]) })
      ] }, "source"),
      jsx(Standing, { id: game.id }, "standing")
    ]
  });
});
function AppStanding({ id }) {
  const t2 = useT();
  const here = standing(t2, useHomebrewStatus(id));
  return here ? jsx(Text, { style: [SAYS, { maxWidth: 260 }, here.lit ? { color: colors.accentHi } : null], children: here.label }) : null;
}
var AppRow = memo(function AppRow2({ app, index, onOpen }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const key = `hb:search:${app.id}`;
  return row({
    focusKey: key,
    onPress: () => onOpen(app, key, index),
    onFocus: () => {
      focusRow({ key, index });
      lightRoom(lightOf(app));
    },
    onBlur: () => blurRow(key),
    art: jsx(HomebrewArt, { app, size: ART, round: 8 }),
    name: latin(rtl, app.name),
    facts: latin(rtl, [categoryOf(t2, homebrew().index, app), app.author].filter(Boolean).join(SEP)),
    right: [
      jsx(Text, { style: SAYS, children: starsOf(t2, app)[0] }, "stars"),
      jsx(AppStanding, { id: app.id }, "standing")
    ]
  });
});

// Where the row in focus is among them all.
function Place({ count, start }) {
  const [at, setAt] = useState(start);
  const { rtl } = useLocale();
  useEffect(() => {
    follow = setAt;
    return () => {
      if (follow === setAt) follow = null;
    };
  }, []);
  const track = LIST - 24, thumb = Math.max(48, Math.round(track * SHOWN / count));
  return jsx(View, { style: { position: "absolute", [rtl ? "left" : "right"]: 0, top: BLEED, width: 6, height: track, borderRadius: 3, backgroundColor: GLASS }, children: jsx(View, { style: { position: "absolute", left: 0, top: Math.round((track - thumb) * Math.min(1, at / (count - 1))), width: 6, height: thumb, borderRadius: 3, backgroundColor: colors.subtle } }) });
}
// `start`: the row Back returns to. It can be far down, where a focus request by key finds nothing mounted yet: the list is
// asked to go to it.
function Rows({ list, keyOf, renderItem, start }) {
  const rows = useRef(null);
  const { focus } = useFocusActions();
  useEffect(() => {
    if (!start) return void 0;
    let tries = 0, id = 0, asked = false;
    const attempt = () => {
      if (focus(keyOf(list[start])) || ++tries > 30) return;
      if (!asked) asked = Boolean(rows.current?.focusIndex?.(start));
      id = setTimeout(attempt, 50);
    };
    id = setTimeout(attempt, 0);
    return () => clearTimeout(id);
  }, []);
  return jsxs(View, { style: { marginTop: 8, width: LIST_WIDTH, height: LIST }, children: [
    jsx(ScrollView, { style: { width: WIDTH + 2 * BLEED, height: LIST, padding: BLEED }, children: jsx(VirtualList, {
      ref: rows,
      data: list,
      itemHeight: logical(HEIGHT),
      rowGap: logical(GAP),
      initialNumRows: SHOWN,
      keyExtractor: keyOf,
      renderItem
    }) }),
    list.length > SHOWN ? jsx(Place, { count: list.length, start }) : null
  ] });
}
// (Two texts: one line of both puts the count in the middle of the query in a right-to-left language.)
function Heading({ title, count }) {
  return jsxs(View, { style: { marginHorizontal: BLEED, width: WIDTH, flexDirection: "row", gap: 12 }, children: [
    jsx(Text, { style: line(SEMIBOLD, 24, colors.subtle, { flexShrink: 1 }), children: title }),
    jsx(Text, { style: line(REGULAR, 24, colors.subtle, { flexShrink: 0 }), children: count })
  ] });
}
function Nothing({ title, hint }) {
  return jsxs(View, { style: { marginTop: 24, marginHorizontal: BLEED, width: WIDTH, gap: 12 }, children: [
    jsx(Text, { style: { fontFamily: SEMIBOLD, fontSize: 30, lineHeight: 40, color: colors.fg, numberOfLines: 3 }, children: title }),
    jsx(Text, { style: { fontFamily: REGULAR, fontSize: 24, lineHeight: 34, color: colors.subtle }, children: hint })
  ] });
}
var gameKey = (game) => `card:${game.id}`, appKey = (app) => `hb:search:${app.id}`;
// `left`: the place in the list of the row to come back to; `onLeave` is told the one that is opened.
var GameResults = memo(function GameResults2({ query, filters, wishlist, sort, left, onLeave }) {
  const t2 = useT();
  const { openGame } = useNavActions();
  const trimmed = query.trim();
  const list = useMemo(() => {
    const passing = filterGames({ filters, query: "", wishlist });
    if (!trimmed) return sortGames(passing, sort);
    const passed = new Set(passing);
    // Cycle 2: an exact title ID (PPSA20635) puts its game first, whatever the sort.
    return idFirst(sortGames(searchGames(trimmed).filter((game) => passed.has(game)), sort), trimmed);
  }, [trimmed, filters, filters.wishlist && wishlist, sort]);
  const onOpen = useCallback((game, key, index) => {
    rememberSearch(trimmed);
    onLeave(index);
    openGame(game.id, key);
  }, [trimmed]);
  const renderItem = useCallback(({ item, index }) => jsx(GameRow, { game: item, index, onOpen }), [onOpen]);
  const title = trimmed ? t2("search.resultsFor", { query: trimmed }) : filters.wishlist ? t2("catalog.favorites") : t2("catalog.library");
  return jsxs(View, { children: [
    jsx(Heading, { title, count: t2("catalog.gameCount", { count: list.length }) }),
    list.length ? jsx(Rows, { list, keyOf: gameKey, renderItem, start: Math.min(left, list.length - 1) }, JSON.stringify([trimmed, filters, sort])) : trimmed ? jsx(Nothing, { title: t2("search.noMatch", { query: trimmed }), hint: t2("catalog.empty.queryHint") }) : jsx(Nothing, { title: t2("search.noneFiltered"), hint: t2("catalog.empty.filtersHint") })
  ] });
});
var AppResults = memo(function AppResults2({ query, left, onLeave }) {
  const t2 = useT();
  const { push } = useNavActions();
  const trimmed = query.trim();
  const list = useMemo(() => {
    const { index } = homebrew();
    // A category's name in the player's language as well as the index's English one.
    return trimmed ? searchApps(index.apps, trimmed, (app) => categoryOf(t2, index, app)) : [...index.apps].sort((a, b) => b.stars - a.stars);
  }, [trimmed, t2]);
  const onOpen = useCallback((app, key, index) => {
    rememberSearch(trimmed);
    onLeave(index);
    push({ name: "homebrew-app", id: app.id }, key);
  }, [trimmed]);
  const renderItem = useCallback(({ item, index }) => jsx(AppRow, { app: item, index, onOpen }), [onOpen]);
  const title = trimmed ? t2("search.resultsFor", { query: trimmed }) : t2("homebrew.rail.popular");
  return jsxs(View, { children: [
    jsx(Heading, { title, count: t2("homebrew.results", { count: list.length }) }),
    list.length ? jsx(Rows, { list, keyOf: appKey, renderItem, start: Math.min(left, list.length - 1) }, trimmed) : jsx(Nothing, { title: trimmed ? t2("catalog.empty.queryTitle", { query: trimmed }) : t2("homebrew.empty"), hint: trimmed ? t2("catalog.empty.queryHint") : "" })
  ] });
});
// The results' own scope, by a key the page sends focus to once a search is typed.
var DOWN = ["down"];
var Results = ({ children }) => jsx(FocusScope, { focusKey: "search:results", ends: DOWN, children });

export { AppResults, GameResults, LIST_WIDTH, Results, focusedResult };
