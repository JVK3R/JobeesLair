// The search page. MODIFIED (0.5.0 Pre Release 3): the store's own catalog grid with the keyboard as a sheet.
// Under the island, the query in a wide field, with Games and Homebrew tabs (one search for both sides, each in
// its own color). Under it a row of chips: each kind of download (state/formats.js; 1.0: no firmware chip any more),
// favorites, the filter sheet (genres, hosts, sizes ...) and
// the sort. Then the results as the store's cover grid. The keyboard (DockKeyboard.jsx) pops up over the
// bottom of the grid when the page opens and whenever the field or Triangle asks for it, and closes when you
// search (R2) or press Circle, so the results get the whole screen.
// The page searches with the store's filters (state/store.jsx); it starts with none and hands back the ones the
// store had when it closes. Square favorites the focused game, L2 clears the query.
// MODIFIED (0.5.3): opened from the Homebrew section, it searches homebrew only (no Games tab, no game chips), and
// from the top menu while in that section it opens on Homebrew. Back from a result's page brings the page back
// as it was left: its side, its chips, the keyboard down. It came back on Games with the chips cleared and the
// keyboard up, so a homebrew search's results were gone.
// MODIFIED (0.5.4): typing opens the PS5's own keyboard (state/system-keyboard.js), in the player's language; its
// Search key searches. The sheet of keys is for consoles where it does not open, or players who pick it. While the
// page is open, the phone companion can type the search too (state/phone-typing.js).
// MODIFIED (1.0.2): the PS4 app's search page: what is typed as large as a title, the results at the right as rows
// (Results.jsx), and at the left the store's own keys while they are up, else what narrows the search: Games or
// Homebrew, each kind of download, favorites, the filter sheet, the sort, and the searches before.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useRef, useState } from 'react';
import { FilterDrawer } from '../browse/FilterDrawer.jsx';
import { SortSelect } from '../browse/SortSelect.jsx';
import { useLocale, useT } from '../i18n/index.js';
import { FIRST_KEY, KEYS_WIDTH, Keys } from './DockKeyboard.jsx';
import { AppResults, GameResults, LIST_WIDTH, Results, focusedResult } from './Results.jsx';
import { edit } from './edit.js';
import { forgetSearch, rememberSearch, useSearchHistory } from './history.js';
import { FACETS, NO_FILTERS, activeCount, optionLabel } from '../state/catalog.js';
import { closeForPhone, systemKeyboardOn, typeOnSystemKeyboard } from '../state/system-keyboard.js';
import { askPhone } from '../state/phone-typing.js';
import { useNavActions, useNavState } from '../state/nav.jsx';
import { useStore, useStoreActions } from '../state/store.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { openPreview } from '../ui/QuickPreview.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, GLASS, GLASS_STRONG, HEAVY, SEMIBOLD, line, titleSize } from '../ui/joui.jsx';
import { FocusScope, Text, View, motion, useIsFocused } from '@ps5-react/core';

  var SETTLE_MS = 150;
  var MAX_QUERY = 40;
  var DOWN = ["down"];
  // 0.5.3: the page as it was left for a result's page ({side, before, only, at}), for when Back brings it back (a page
  // is mounted anew each time it is shown). `at`: the row that was opened. Null once the page is closed.
  var kept = null;
  var TYPE = { button: "triangle", label: "hints.type" };
  var GAME_HINTS = [HINT.select, TYPE, HINT.favorite, HINT.preview, HINT.clear, HINT.back];
  // Homebrew results: nothing to favorite (Square is the games' Favorite).
  var APP_HINTS = [HINT.select, TYPE, HINT.clear, HINT.back];
  var KEY_HINTS = [
    { button: "cross", label: "hints.type" },
    { button: "square", label: "hints.delete" },
    { button: "triangle", label: "hints.space" },
    { button: "r2", label: "hints.search" },
    HINT.clear,
    HINT.close
  ];
  var RECENT_HINTS = [HINT.select, { button: "square", label: "hints.remove" }, TYPE, HINT.back];
  var FORMAT = FACETS.find((facet) => facet.key === "format");
  var blink = { duration: 0.5, ease: "easeInOut", repeat: Infinity, repeatType: "reverse" };
  // A query typed one letter at a time is searched once typing pauses; a pasted or cleared one at once.
  function useSettled(query) {
    const [settled, setSettled] = useState(query);
    const typed = Math.abs(query.length - settled.length) === 1;
    useEffect(() => {
      const id = setTimeout(() => setSettled(query), typed ? SETTLE_MS : 0);
      return () => clearTimeout(id);
    }, [query]);
    return typed ? settled : query;
  }
  // ---- What is typed, as large as a title -------------------------------------------------------------------------
  var FIELD_WIDTH = 1920 - 2 * EDGE;
  var CARET = { width: 6, height: 84, borderRadius: 3, backgroundColor: colors.fg };
  function Caret({ live }) {
    return live ? jsx(motion.View, { style: CARET, initial: { opacity: 1 }, animate: { opacity: 0.1 }, transition: blink }) : jsx(View, { style: [CARET, { opacity: 0.3 }] });
  }
  function Field({ query, side, typing, onPress }) {
    const t2 = useT();
    const prompt = t2(side === "homebrew" ? "homebrew.searchPlaceholder" : "search.placeholder");
    const size = titleSize(query || prompt, FIELD_WIDTH - 80);
    const words = jsx(Text, { style: line(HEAVY, size, query ? colors.fg : colors.subtle, { letterSpacing: -1.5, maxWidth: FIELD_WIDTH - 40, ...query ? { writingDirection: "ltr" } : null }), children: query || prompt });
    return jsxs(View, { focusKey: "search:field", onPress, style: ({ focused }) => ({ marginTop: 18, marginHorizontal: -16, height: 112, flexDirection: "row", alignItems: "center", gap: 18, borderRadius: 10, backgroundColor: focused ? GLASS : "#00000000", paddingHorizontal: 16 }), children: [
      jsx(FocusRing, { round: "md" }),
      ...query ? [words, typing ? jsx(Caret, { live: true }, "caret") : null] : [jsx(Caret, { live: typing }, "caret"), words]
    ] });
  }
  // ---- What narrows it ----------------------------------------------------------------------------------------------
  function Chip({ focusKey, label, selected, count, onPress }) {
    const ink = selected ? colors.canvas : colors.fg;
    return jsxs(View, { focusKey, onPress, style: ({ focused }) => ({ height: 60, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 10, paddingHorizontal: 22, backgroundColor: selected ? colors.fg : focused ? GLASS_STRONG : GLASS }), children: [
      jsx(FocusRing, { round: "md" }),
      jsx(Text, { style: line(SEMIBOLD, 24, ink), children: label }),
      count ? jsx(View, { style: { height: 32, minWidth: 32, alignItems: "center", justifyContent: "center", borderRadius: 16, backgroundColor: colors.fg, paddingHorizontal: 9 }, children: jsx(Text, { style: line(SEMIBOLD, 20, colors.canvas), children: String(count) }) }) : null
    ] });
  }
  var ROW = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14 };
  function Group({ title, children }) {
    return jsxs(View, { style: { gap: 14 }, children: [
      title ? jsx(Text, { style: line(SEMIBOLD, 24, colors.subtle), children: title }) : null,
      jsx(View, { style: ROW, children })
    ] });
  }
  function RecentFace({ term }) {
    const focused = useIsFocused();
    useHints(focused ? RECENT_HINTS : null);
    return jsx(Text, { style: line(SEMIBOLD, 24, colors.fg, { maxWidth: 420 }), children: term });
  }
  function Recent({ onSearch }) {
    const t2 = useT();
    const recent = useSearchHistory();
    const { focusLater } = useNavActions();
    if (!recent.length) return null;
    return jsx(Group, { title: t2("search.recent"), children: recent.map((term) => jsx(FocusScope, { onAction: (action) => {
      if (action !== "square") return false;
      forgetSearch(term);
      focusLater("search:field");
      return true;
    }, children: jsxs(View, { focusKey: `search:recent:${term}`, onPress: () => onSearch(term), style: ({ focused }) => ({ height: 60, justifyContent: "center", borderRadius: 10, paddingHorizontal: 22, backgroundColor: focused ? GLASS_STRONG : GLASS }), children: [
      jsx(FocusRing, { round: "md" }),
      jsx(RecentFace, { term })
    ] }) }, term)) });
  }
  // (Homebrew only, opened from its section: there is no other side to pick.)
  var Narrow = memo(function Narrow2({ only, side, filters, on }) {
    const t2 = useT();
    const games = side === "games";
    return jsxs(View, { style: { width: KEYS_WIDTH, gap: 30 }, children: [
      only ? null : jsxs(Group, { children: [
        jsx(Chip, { focusKey: "search:side:games", label: t2("search.games"), selected: games, onPress: () => on.side("games") }),
        jsx(Chip, { focusKey: "search:side:homebrew", label: t2("nav.homebrew"), selected: !games, onPress: () => on.side("homebrew") })
      ] }),
      games ? jsx(Group, { title: t2("filters.facet.format"), children: FORMAT.options.map((option) => jsx(Chip, { focusKey: `search:chip:${option.value}`, label: optionLabel(option), selected: filters.format.includes(option.value), onPress: () => on.format(option.value) }, option.value)) }) : null,
      // Over the searches below it, for the sort's menu.
      games ? jsx(View, { style: { zIndex: 10 }, children: jsxs(Group, { children: [
        jsx(Chip, { focusKey: "search:chip:favorites", label: t2("filters.favorites"), selected: filters.wishlist, onPress: on.favorites }),
        jsx(Chip, { focusKey: "search:chip:filters", label: t2("filters.title"), count: activeCount({ ...filters, format: [], wishlist: false }), onPress: on.filters }),
        jsx(SortSelect, { focusKey: "search:sort" })
      ] }) }) : null,
      jsx(Recent, { onSearch: on.search })
    ] });
  });
  // ---- The page --------------------------------------------------------------------------------------------------
  // The search is over: the filters it was opened over are Browse's again. Circle does it itself (`leave`); this is for
  // every other way out (L1 and R1, the phone, a tab chosen from a result's page), from Header.jsx.
  function endSearch(setFilters) {
    if (!kept) return;
    const { before } = kept;
    kept = null;
    setFilters(before);
  }
  function SearchScreen({ onBack }) {
    const t2 = useT();
    const store = useStore();
    const { setQuery, setFilters, toggleFilter, toggleWish } = useStoreActions();
    const { focusLater } = useNavActions();
    const filters = store.filters ?? NO_FILTERS;
    const query = store.query ?? "";
    const settled = useSettled(query);
    const { top } = useNavState();
    // Back from a result's page (its entry has the result's key in `from`): as it was left. Else a new search, on the
    // side the opener asked for (`side`), homebrew only when `only`.
    const [returning] = useState(() => Boolean(top.from) && kept !== null);
    const [view] = useState(() => returning ? kept : kept = { side: top.side === "homebrew" ? "homebrew" : "games", before: store.filters ?? NO_FILTERS, only: top.only === "homebrew", at: 0 });
    const [side, setSide] = useState(view.only ? "homebrew" : view.side);
    // The store's keys are up from the start only when the PS5 keyboard will not open (it opens on mount, below).
    const [typing, setTyping] = useState(() => !returning && !systemKeyboardOn());
    const [drawer, setDrawer] = useState(false);
    useHints(drawer ? null : typing ? KEY_HINTS : side === "homebrew" ? APP_HINTS : GAME_HINTS);
    // The store's filters as they were (`view.before`): searching starts from none, and closing hands these back.
    // Going back hands them back (below, in `leave`), not when the page unmounts: a header pill (Favorites, Top, New)
    // closes this page too, having just set filters of its own that must stay. Back from a result keeps the page's own.
    useEffect(() => {
      if (!returning) setFilters(NO_FILTERS);
      // A new search opens the PS5 keyboard at once, as the store's keys come up at once.
      if (!returning && systemKeyboardOn()) on.type();
    }, []);
    const current = useRef(store.query);
    current.current = store.query;
    const filtersNow = useRef(filters);
    filtersNow.current = filters;
    const sideNow = useRef(side);
    sideNow.current = side;
    const [on] = useState(() => ({
      keys: () => {
        setTyping(true);
        focusLater(FIRST_KEY);
      },
      type: () => {
        if (!systemKeyboardOn()) return on.keys();
        const title = sideNow.current === "homebrew" ? t2("homebrew.searchPlaceholder") : t2("search.placeholder");
        void typeOnSystemKeyboard({ title, text: current.current ?? "", maxLength: MAX_QUERY, enter: "search" }).then((result) => {
          if (!result) return on.keys();
          // The phone typed the search while it was up (on.phone).
          if (result.status === "phone") return;
          if (result.status !== "done") return focusLater("search:field");
          on.term(result.text);
        });
      },
      term: (text) => {
        const term = text.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
        setQuery(term);
        rememberSearch(term);
        focusLater(term ? "search:results" : "search:field");
      },
      // The phone companion's answer: the keyboard (either one) goes, and its search is the page's.
      phone: (text) => {
        closeForPhone();
        setTyping(false);
        on.term(text);
        return "";
      },
      submit: () => {
        rememberSearch(current.current);
        setTyping(false);
        focusLater("search:results");
      },
      close: () => {
        setTyping(false);
        focusLater("search:field");
      },
      search: (term) => {
        setQuery(term);
        focusLater("search:results");
      },
      key: (value) => value === "done" ? on.submit() : setQuery((typed) => edit(typed, value, MAX_QUERY)),
      side: (next) => {
        setSide(next);
        view.side = next;
        focusLater(`search:side:${next}`);
      },
      format: (value) => toggleFilter("format", value),
      favorites: () => setFilters({ ...filtersNow.current, wishlist: !filtersNow.current.wishlist }),
      filters: () => setDrawer(true),
      // A result is opened: Back comes back to its row.
      leave: (index) => {
        view.at = index;
      }
    }));
    // The row Back returned to is the first showing's: a search typed since starts at its top.
    const start = useRef(returning ? view.at : 0);
    useEffect(() => {
      start.current = 0;
    }, []);
    useEffect(() => askPhone({ title: side === "homebrew" ? t2("homebrew.searchPlaceholder") : t2("search.placeholder"), kind: "search", answer: on.phone }), [side]);
    const leave = () => {
      kept = null;
      setQuery("");
      setFilters(view.before);
      onBack();
      return true;
    };
    // While the store's keys are up the buttons are theirs, wherever focus is.
    const onKeys = (action) => {
      if (action === "square") on.key("delete");
      else if (action === "triangle") on.key(" ");
      else if (action === "l2") on.key("clear");
      else if (action === "r2") on.submit();
      else return false;
      return true;
    };
    const onAction = (action) => {
      if (typing) return onKeys(action);
      const { game, key } = focusedResult() ?? {};
      if (action === "l2") setQuery("");
      else if (action === "r2") on.submit();
      else if (action === "triangle") on.type();
      else if (action === "square" && game) toggleWish(game.id);
      else if (action === "options" && game) openPreview(game, key);
      else return false;
      return true;
    };
    const goBack = () => {
      if (!typing) return leave();
      on.close();
      return true;
    };
    const games = side === "games";
    const { rtl } = useLocale();
    return jsxs(View, { style: { flex: 1 }, children: [
      jsx(FocusScope, { autoFocus: !typing, onBack: goBack, onAction, children: jsxs(View, { style: { flex: 1, paddingHorizontal: EDGE }, children: [
        jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi, { marginTop: 42 }), children: t2("hints.search") + "  \u00b7  " + t2(games ? "search.games" : "nav.homebrew") }),
        jsx(Field, { query, side, typing, onPress: on.type }),
        jsxs(View, { style: { marginTop: 40, flexDirection: "row", justifyContent: "space-between" }, children: [
          // Down stops at the end of either column instead of crossing into the other.
          jsx(FocusScope, { ends: DOWN, children: jsx(View, { style: { marginTop: 45 }, children: typing ? jsx(Keys, { onKey: on.key }) : jsx(Narrow, { only: view.only, side, filters, on }) }) }),
          jsx(View, { style: { width: LIST_WIDTH, [rtl ? "marginLeft" : "marginRight"]: -24 }, children: jsx(Results, { children: games ? jsx(GameResults, { query: settled, filters, wishlist: store.wishlist ?? [], sort: store.sort ?? "relevance", left: start.current, onLeave: on.leave }) : jsx(AppResults, { query: settled, left: start.current, onLeave: on.leave }) }) })
        ] })
      ] }) }),
      jsx(FilterDrawer, { open: drawer, onClose: () => {
        setDrawer(false);
        focusLater("search:chip:filters");
      } })
    ] });
  }

export { SearchScreen, endSearch };
