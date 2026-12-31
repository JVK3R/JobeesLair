// Jobee'sLair 1.0.2: the bar across the top of every page, the PS4 app's: the JL mark, the tabs between L1 and R1 with a
// red line that glides to the one shown, how many downloads are on their way, the time, and the version, which becomes
// the way to an update when there is one. Until 1.0.2 this was a floating island of ten sections (Header.jsx).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useState } from 'react';
import { FocusScope, Text, View, motion } from '@ps5-react/core';
import { useLocale, useT } from '../i18n/index.js';
import { HOMEBREW_ONLY } from '../edition.js';
import { useHomebrewUpdates } from '../state/homebrew-store.js';
import { openUpdateDialog, useInstall, useUpdate } from '../state/update.js';
import { VERSION } from '../version.js';
import { useDownloadsCount } from './DownloadsBadge.jsx';
import { JLMark } from './JLMark.jsx';
import { clock } from './ScreenSaver.jsx';
import { colors } from './colors.js';
import { EDGE, GLASS, GLASS_STRONG, Keycap, RED, SEMIBOLD, line } from './joui.jsx';
import { logical } from './scale.js';
import { TABS } from './sections.js';

var MARK_H = 46, MARK_TOP = 52;
var NAMES = { search: "nav.search", files: "game.back.browse", browse: "nav.browse", homebrew: "nav.homebrew", downloads: "nav.myPs5", settings: "settings.title" };
var GLIDE = { type: "spring", stiffness: 320, damping: 32 };
var SHORT = VERSION.replace(/-pre\.(\d+)$/i, " PRE $1").replace(/-beta\.(\d+)$/i, " BETA $1");

function Count({ value, tone = colors.fg }) {
  return jsx(View, { style: { minWidth: 30, height: 30, marginLeft: 12, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: tone, paddingHorizontal: 8 }, children: jsx(Text, { style: line(SEMIBOLD, 20, colors.canvas), children: String(value) }) });
}
function Tab({ name, on, focusKey, onPress, onPlace, down }) {
  const t2 = useT();
  const downloads = useDownloadsCount(name === "downloads");
  const updates = useHomebrewUpdates();
  const badge = name === "downloads" ? downloads : name === "homebrew" ? updates : 0;
  return jsxs(View, { focusKey, onPress, nextFocusDown: down, onLayout: (event) => onPlace(name, event.layout), style: ({ focused }) => ({ height: 52, flexDirection: "row", alignItems: "center", borderRadius: 8, borderWidth: 3, borderColor: focused ? colors.accentHi : "#00000000", backgroundColor: focused ? GLASS_STRONG : "#00000000", paddingHorizontal: 13 }), children: [
    jsx(Text, { style: line(SEMIBOLD, 27, on ? colors.fg : colors.subtle), children: t2(NAMES[name]) }),
    badge ? jsx(Count, { value: badge }) : null
  ] });
}
// The red line under the tab shown. It stretches by its two ends' halves meeting: the engine moves it, nothing re-lays out.
function Underline({ place }) {
  if (!place) return null;
  return jsx(motion.View, { initial: false, animate: { x: logical(place.x + 16) }, transition: GLIDE, style: { position: "absolute", left: 0, top: 97, width: Math.max(8, place.width - 32), height: 4, borderRadius: 2, backgroundColor: RED } });
}
function Clock() {
  const { locale } = useLocale();
  const [time, setTime] = useState(() => clock(locale));
  useEffect(() => {
    const id = setInterval(() => setTime(clock(locale)), 5e3);
    return () => clearInterval(id);
  }, [locale]);
  return jsx(Text, { style: line(SEMIBOLD, 25, colors.fg), children: time });
}
function Version({ down }) {
  const t2 = useT();
  const { update } = useUpdate();
  const install = useInstall();
  const box = { height: 42, justifyContent: "center", borderRadius: 8, paddingHorizontal: 17 };
  if (!update) return jsx(View, { style: [box, { backgroundColor: GLASS }], children: jsx(Text, { style: line(SEMIBOLD, 21, colors.fg), children: SHORT }) });
  const mine = install.version === update.version;
  const percent = install.total ? Math.floor(Math.min(1, install.written / install.total) * 100) : 0;
  const label = mine && ["ready", "armed"].includes(install.phase) ? t2("update.badgeReady")
    : mine && ["waiting", "downloading", "checking"].includes(install.phase) ? t2("update.badgeProgress", { version: update.version, percent: String(percent) }) : t2("update.badge", { version: update.version });
  return jsx(View, { focusKey: "nav:update", onPress: openUpdateDialog, nextFocusDown: down, style: ({ focused }) => [box, { borderWidth: 3, borderColor: focused ? colors.fg : colors.accentHi, backgroundColor: focused ? colors.accentHi : "#4cc9f028", paddingHorizontal: 14 }], children: jsx(Text, { style: line(SEMIBOLD, 21, colors.fg), children: label }) });
}
var Bar = memo(function Bar2({ tab, open, keyOf, down, hidden, onBack }) {
  const [places, setPlaces] = useState({});
  const { rtl } = useLocale();
  const onPlace = (name, { x, width }) => setPlaces((now) => now[name]?.x === x && now[name]?.width === width ? now : { ...now, [name]: { x, width } });
  return jsx(View, { style: { position: "absolute", left: 0, top: 0, width: 1920, height: 108, zIndex: 40, ...hidden ? { display: "none" } : null }, children: jsxs(FocusScope, { focusKey: "header", inert: hidden, onBack, children: [
    jsx(View, { style: { position: "absolute", ...rtl ? { right: EDGE } : { left: EDGE }, top: MARK_TOP }, children: jsx(JLMark, { height: MARK_H }) }),
    jsxs(View, { style: { position: "absolute", ...rtl ? { right: 236 } : { left: 236 }, top: 49, height: 52, flexDirection: "row", alignItems: "center", gap: 14 }, children: [
      jsx(Keycap, { label: "L1" }),
      jsx(View, { style: { width: 6 } }),
      ...TABS.map((name) => jsx(Tab, { name, on: name === tab, focusKey: keyOf(name), onPress: () => open(name), onPlace, down }, name)),
      jsx(View, { style: { width: 6 } }),
      jsx(Keycap, { label: "R1" })
    ] }),
    jsx(Underline, { place: places[tab] }),
    jsxs(View, { style: { position: "absolute", ...rtl ? { left: EDGE } : { right: EDGE }, top: 54, height: 42, flexDirection: "row", alignItems: "center", gap: 28 }, children: [
      HOMEBREW_ONLY ? null : jsx(Clock, {}),
      jsx(Version, { down })
    ] })
  ] }) });
}, (a, b) => a.tab === b.tab && a.hidden === b.hidden && a.down === b.down);

export { Bar };
