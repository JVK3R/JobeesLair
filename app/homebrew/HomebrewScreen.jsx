// The Homebrew section (0.5.0): open-source apps and payloads for the PS5, apart from the game store.
// Everything listed comes from tools/homebrew/build-index.mjs: each project's own repository and release.
// 1.0.2: laid out as Browse is, after the PS4 app's: the app in focus large (AppHero.jsx) over one shelf of pictures, and
// L2 and R2 (or Up and Down) turn to the shelf before or after. What were rows and filters are shelves: updates, the
// spotlight, the most popular, fresh releases, what is on this console, every app, then each category. Square sorts the
// ones that can be, Triangle searches, Options says where makers send in their own app. The section keeps the shelf and
// the app the player was on.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, FocusScope, Text, View } from '@ps5-react/core';
import { Shelf } from '../browse/Shelf.jsx';
import { ShelfLine } from '../browse/ShelfLine.jsx';
import { HOMEBREW_ONLY } from '../edition.js';
import { formatNumber2 } from '../i18n/core.js';
import { useT } from '../i18n/index.js';
import { homebrew } from '../state/homebrew-store.js';
import { useNavActions, useNavState } from '../state/nav.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { LongText } from '../ui/LongText.jsx';
import { QRCode } from '../ui/QRCode.jsx';
import { SideSheet } from '../ui/SideSheet.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, HEAVY, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';
import { lightRoom } from '../ui/room.js';
import { AppHero } from './AppHero.jsx';
import { APP } from './HomebrewTile.jsx';
import { categoryName, categoryOf, lightOf } from './words.js';

// Browse's own places (740 and 806), from this page's top, 128 under the screen's.
var LINE_Y = 608, TILES_Y = 678;
var ROW = "hb:row";
var SORTS = ["popular", "newest", "name"];
var byStars = (a, b) => b.stars - a.stars;
var byNewest = (a, b) => (b.release.date || 0) - (a.release.date || 0);
var SORTERS = { popular: byStars, newest: byNewest, name: (a, b) => a.name.localeCompare(b.name) };

var hintsOf = (sort) => [
  { button: "cross", label: "hints.open" },
  { button: "l2r2", label: "hints.shelves" },
  { button: "triangle", label: "hints.search" },
  ...sort ? [HINT.sort] : [],
  { button: "options", label: "homebrew.submit" },
  ...HOMEBREW_ONLY ? [] : [HINT.back]
];
var HINTS = hintsOf(false), SORT_HINTS = hintsOf(true);

// Where the player is, kept while other pages are up: the shelf, how the sortable ones are sorted, and the app on each
// shelf by its id with its place (an install or a new index changes what stands where).
var kept = { shelf: null, sort: "popular", at: {} };
// The updates the player has been shown: new ones open the section on their shelf.
var shown = "";

// The apps, what is installed and what has an update: redrawn when one of those changes, not on each step of an install.
function useLists() {
  const read = () => {
    const store = homebrew();
    const installed = store.installedApps(), updates = store.updates();
    return { index: store.index, installed, updates, key: `${installed.map((app) => app.id)}|${updates.map((app) => app.id)}` };
  };
  const [lists, setLists] = useState(read);
  useEffect(() => {
    const check = () => {
      const next = read();
      setLists((last) => last.index === next.index && last.key === next.key ? last : next);
    };
    check();
    return homebrew().subscribe(check);
  }, []);
  return lists;
}
// Sorted when the shelf is first shown, and kept.
var once = (make) => {
  let list = null;
  return () => list ??= make();
};
function shelvesOf({ index, installed, updates }, sort, t2) {
  const { apps, categories } = index;
  const sorted = (id, title, list) => ({ id, title, sorts: true, size: list.length, list: once(() => [...list].sort(SORTERS[sort])) });
  const dated = apps.filter((app) => app.release.date);
  const spotlight = apps.filter((app) => app.hero && app.stars >= 50);
  return [
    sorted("updates", t2("homebrew.rail.updates"), updates),
    { id: "spotlight", title: t2("homebrew.spotlight"), size: spotlight.length, list: once(() => spotlight.sort(byStars).slice(0, 8)) },
    { id: "popular", title: t2("homebrew.rail.popular"), ranked: true, size: apps.length, list: once(() => [...apps].sort(byStars)) },
    { id: "fresh", title: t2("homebrew.rail.fresh"), size: dated.length, list: once(() => dated.sort(byNewest)) },
    sorted("installed", t2("homebrew.rail.installed"), installed),
    sorted("all", t2("homebrew.filter.all"), apps),
    ...categories.map((category) => sorted(category.id, categoryName(t2, category), apps.filter((app) => app.category === category.id)))
  ].filter((shelf) => shelf.size);
}
function placeOn(list, at) {
  if (!at) return 0;
  if (list[at.index]?.id === at.id) return at.index;
  const found = list.findIndex((app) => app.id === at.id);
  return found >= 0 ? found : Math.max(0, Math.min(at.index, list.length - 1));
}

// Where makers send in their app (jobees.org/submit): on their phone or PC, where typing is easy. The page asks which
// console it is for and the firmware it works on; one that is approved comes with the next index.
var SUBMIT_URL = "https://jobees.org/submit";
function SubmitSheet({ onClose }) {
  const t2 = useT();
  const words = (text, color, size = 24, width = 700) => jsx(LongText, { style: { width, fontFamily: REGULAR, fontSize: size, lineHeight: Math.round(size * 1.45), color }, children: text });
  return jsx(SideSheet, { title: t2("homebrew.submit"), onClose, children: jsxs(View, { focusKey: "hb:submit:page", onPress: onClose, style: { gap: 24, paddingHorizontal: 18 }, children: [
    words(t2("homebrew.submitDetail"), colors.fg),
    jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 28 }, children: [
      jsx(QRCode, { text: SUBMIT_URL, size: 260 }),
      jsxs(View, { style: { width: 430, gap: 14 }, children: [
        jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: "jobees.org/submit" }),
        words(t2("homebrew.submitNext"), colors.muted, 24, 430)
      ] })
    ] }),
    // Whose work the section is.
    words(t2("homebrew.credits"), colors.subtle, 22),
    words(t2("homebrew.creditsList"), colors.subtle, 22)
  ] }) });
}

var Shelves = memo(function Shelves2({ lists, back, onOpen, onSearch, onSubmit }) {
  const t2 = useT();
  const [state, setState] = useState(() => {
    const updates = lists.updates.map((app) => app.id).join();
    if (!back && updates && updates !== shown) kept = { ...kept, shelf: "updates" };
    shown = updates;
    return kept;
  });
  const set = (change) => setState(kept = { ...kept, ...change });
  const { sort } = state;
  const shelves = useMemo(() => shelvesOf(lists, sort, t2), [lists, sort, t2]);
  const names = useMemo(() => shelves.map((shelf) => shelf.title), [shelves]);
  const on = Math.max(0, shelves.findIndex((shelf) => shelf.id === state.shelf));
  const shelf = shelves[on];
  // A shelf that comes before this one (an update found while the player looks) does not take its place.
  useEffect(() => {
    if (state.shelf !== shelf.id) set({ shelf: shelf.id });
  }, [shelf.id]);
  const list = shelf.list();
  const at = placeOn(list, state.at[shelf.id]);
  const app = list[at];
  useHints(shelf.sorts ? SORT_HINTS : HINTS);
  useEffect(() => lightRoom(lightOf(app)), [app.id]);
  const turn = (forward) => {
    const next = shelves[on + (forward ? 1 : -1)];
    if (!next) return false;
    set({ shelf: next.id });
    return true;
  };
  const onAction = (action) => {
    if (action === "l2" || action === "r2") turn(action === "r2");
    else if (action === "triangle") onSearch();
    else if (action === "options") onSubmit();
    // The shelves sorted by the player's choice show from their start; the others stay where they are.
    else if (action === "square" && shelf.sorts) set({ sort: SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length], at: Object.fromEntries(shelves.filter((one) => !one.sorts && state.at[one.id]).map((one) => [one.id, state.at[one.id]])) });
    else return false;
    return true;
  };
  const label = shelf.ranked ? t2("browse.rank", { at: formatNumber2(at + 1), shelf: shelf.title }) : categoryOf(t2, lists.index, app);
  return jsxs(FocusScope, { autoFocus: true, onAction, children: [
    jsx(AppHero, { app, label, near: [list[at + 1], list[at - 1]] }),
    jsx(ShelfLine, { names, on, at, count: list.length, top: LINE_Y, note: shelf.sorts ? t2(`homebrew.sort.${sort}`) : null }),
    jsx(Shelf, { list, at, look: APP, top: TILES_Y, focusKey: ROW, onMove: (index) => set({ at: { ...kept.at, [shelf.id]: { id: list[index].id, index } } }), onTurn: turn, onPress: () => onOpen(app.id, ROW) }, `${shelf.id}:${sort}`)
  ] });
});

function HomebrewScreen({ onBack, onOpenApp }) {
  const t2 = useT();
  const lists = useLists();
  const { focusLater, push } = useNavActions();
  const { top } = useNavState();
  const [back] = useState(() => Boolean(top.from));
  const [submitting, setSubmitting] = useState(false);
  const [open] = useState(() => ({
    // The search page on homebrew alone (search/index.jsx); Back comes back here.
    search: () => push({ name: "search", side: "homebrew", only: "homebrew" }, ROW),
    submit: () => setSubmitting(true),
    app: onOpenApp
  }));
  if (!lists.index.apps.length) return jsx(Text, { style: { marginTop: 132, marginHorizontal: EDGE, width: 1200, fontFamily: HEAVY, fontSize: 52, lineHeight: 66, color: colors.fg }, children: t2("homebrew.noIndex") });
  return jsxs(FocusScope, { onBack, children: [
    jsx(Shelves, { lists, back, onOpen: open.app, onSearch: open.search, onSubmit: open.submit }),
    jsx(AnimatePresence, { children: submitting ? jsx(SubmitSheet, { onClose: () => {
      setSubmitting(false);
      focusLater(ROW);
    } }, "submit") : null })
  ] });
}

export { HomebrewScreen, SubmitSheet };
