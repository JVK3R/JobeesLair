// Jobee'sLair 1.0.2: the title in focus in the Library, large, laid out as a game is on Browse (browse/Hero.jsx): its cover,
// where it stands, its name, its size and drive, how much it was played, and its buttons.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { DeviceInfo, Text, View } from '@ps5-react/core';
import { Art } from './Art.jsx';
import { joinFacts } from '../downloads/format.js';
import { fitBytes } from '../i18n/fit.js';
import { formatPercent2 } from '../i18n/core.js';
import { useLocale, useT } from '../i18n/index.js';
import { driveName } from '../state/downloads.js';
import { playParts } from '../state/playtime.js';
import { readinessText } from '../state/readiness.js';
import { formatBytes } from '../state/size.js';
import { Button2 } from '../ui/Button.jsx';
import { ProgressBar } from '../ui/ProgressBar.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, RED, REGULAR, SEMIBOLD, Tag, Title, line } from '../ui/joui.jsx';
import { logical } from '../ui/scale.js';

var PAGE_TOP = 128; // where a page's own frame starts on the screen (index.jsx)
var COVER = 508, WIDTH = 1920 - 2 * EDGE - COVER - 64;
var BAD = "#ff6b72";
var KEYS = { main: "library:main", page: "library:page", options: "library:options", remove: "library:delete" };
var offset = () => {
  try {
    return DeviceInfo.utcOffset(Date.now());
  } catch {
    return 0;
  }
};
// "42 hours played · Last played yesterday", or "Not played yet".
function playLine(t2, record) {
  const { time, last } = playParts(record, { now: Date.now(), offsetMinutes: offset() });
  if (!time && !last) return t2("shelf.notPlayed");
  return [time && t2(time.key, time.params), last && t2(last.key, last.params)].filter(Boolean).join(" \u00b7 ");
}
// Where the title stands: being deleted, moving (and how far), a move that stopped, what ShadowMount's health check
// found, else its readiness.
function standing(t2, entry) {
  const { motion, health, ready } = entry;
  if (entry.removing) return { text: t2("shelf.deleting") };
  if (motion?.kind === "moving") return { text: t2("shelf.moving", { drive: driveName(motion.to), percent: formatPercent2(Math.round((motion.fraction ?? 0) * 100)) }) };
  if (motion?.kind === "stopped") return { text: t2("shelf.moveStopped", { drive: driveName(motion.to) }), bad: true };
  if (health) return { text: t2(`shelf.health.${health}`), bad: health !== "checking" };
  return { text: readinessText(ready), bad: ready.tone === "bad" };
}
// X's own turn: a stopped move goes on, else the entry's action (shelf.js actionOf); nothing while it moves or goes.
var mainOf = (entry) => entry.removing || entry.motion?.kind === "moving" ? null : entry.motion?.kind === "stopped" ? { name: "resumeMove", label: "downloads.action.resume" } : entry.action;
/** The first of an entry's buttons, where Up from the row goes; null while it has none. */
var firstButton = (entry) => entry.removing ? null : mainOf(entry) ? KEYS.main : KEYS.options;

var Buttons = memo(function Buttons2({ entry, armed, handlers }) {
  const t2 = useT();
  if (entry.removing) return null;
  const main = mainOf(entry), busy = entry.motion?.kind === "moving";
  const button = (name, label, extra) => jsx(Button2, { size: "lg", variant: "outline", label, focusKey: KEYS[name], nextFocusUp: "nav:current", onFocus: () => handlers.focus(KEYS[name]), onPress: handlers[name], ...extra }, name);
  return jsxs(View, { style: { marginTop: 30, flexDirection: "row", gap: 16 }, children: [
    main ? button("main", t2(main.label), { variant: "primary", style: { minWidth: 210 } }) : null,
    entry.catalog && !busy && main?.name !== "gamePage" ? button("page", t2("hints.gamePage")) : null,
    button("options", t2("hints.options")),
    busy ? null : button("remove", armed ? t2("files.confirmDelete", { size: formatBytes(entry.size) }) : t2("hints.delete"), armed ? { variant: "primary" } : null)
  ] });
});
/** `notice`: { text, bad }, what the page last did; it takes the place of the title's own note. */
var EntryHero = memo(function EntryHero2({ entry, armed, notice, handlers }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const { game, motion } = entry;
  const stands = standing(t2, entry);
  const settled = entry.ready.tone === "good" && !motion && !entry.health && !entry.removing;
  const note = notice.text ? notice : motion?.kind === "stopped" && motion.error ? { text: motion.error, bad: true } : settled ? { text: t2("downloads.installed") } : null;
  return jsxs(View, { style: { position: "absolute", start: 0, top: 146 - PAGE_TOP, width: 1920, height: 540, flexDirection: "row", gap: 64, paddingHorizontal: EDGE }, children: [
    jsxs(View, { style: { width: COVER, height: COVER }, children: [
      jsx(Art, { game, size: COVER, round: 16 }, entry.key),
      jsx(View, { style: { position: "absolute", left: 0, top: 0, width: COVER, height: COVER, borderRadius: 16, borderWidth: 1, borderColor: "#ffffff2e" } })
    ] }),
    jsxs(View, { style: { width: WIDTH, paddingTop: 10 }, children: [
      jsx(Text, { style: line(SEMIBOLD, 26, stands.bad ? BAD : colors.accentHi), children: stands.text || " " }),
      jsx(View, { style: { height: 112 }, children: jsx(Title, { width: WIDTH, children: game.title }) }),
      jsx(Text, { style: line(REGULAR, 30, colors.muted), children: joinFacts(rtl, [entry.size ? formatBytes(entry.size) : "", entry.root ? driveName(entry.root) : ""]) || " " }),
      jsx(Text, { style: line(REGULAR, 26, colors.subtle, { marginTop: 6 }), children: playLine(t2, entry.played) }),
      jsxs(View, { style: { height: 50, marginTop: 20, flexDirection: "row", alignItems: "center", gap: 12 }, children: motion?.kind === "moving" ? [jsx(ProgressBar, { fraction: motion.fraction ?? 0, width: logical(960), active: true }, "bar")] : [
        game.homebrewApp ? jsx(Tag, { label: t2("homebrew.title") }, "app") : game.platform ? jsx(Tag, { label: game.platform.toUpperCase() }, "platform") : null,
        entry.kept ? jsx(Tag, { label: t2("shelf.keptTag"), lit: true }, "kept") : null
      ] }),
      jsx(Buttons, { entry, armed, handlers }),
      note ? jsxs(View, { style: { marginTop: 24, flexDirection: "row", gap: 14 }, children: [
        jsx(View, { style: { width: 10, height: 10, marginTop: 12, borderRadius: 5, backgroundColor: note.bad ? RED : colors.accentHi } }),
        jsx(Text, { style: { flex: 1, fontFamily: REGULAR, fontSize: 24, lineHeight: 34, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: fitBytes(note.text) })
      ] }) : null
    ] })
  ] });
});

export { EntryHero, KEYS, firstButton, mainOf };
