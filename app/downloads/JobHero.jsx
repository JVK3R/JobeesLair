// Jobee'sLair 1.0.2: the chosen download, large, as the PS4 app shows it: its cover at the left; beside it what it is doing,
// its name, how much has come, how fast and how long is left, its bar (Trace.jsx) and its buttons; why it stopped under
// them. It is drawn again only when the job's shape changes (shape.js); the moving numbers are Live's own, once a second,
// written onto their text by the engine (ui/LiveText.jsx), and the bar is drawn again only when it looks different.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useRef, useState } from 'react';
import { Text, View } from '@ps5-react/core';
import { Trace } from './Trace.jsx';
import { at } from './Parts.jsx';
import { STALE_PARTIAL, cause, explainError, finalError } from './errors.js';
import { formatSpeed, formatTimeLeft, joinFacts } from './format.js';
import { clearAction, formatOf, partOf, shownState, stateLabel } from './labels.js';
import { shapeOf } from './shape.js';
import { traceLook } from './trace.js';
import { liveOf } from './useLive.js';
import { fitBytes } from '../i18n/fit.js';
import { formatPercent2 } from '../i18n/core.js';
import { latin, useLocale, useT } from '../i18n/index.js';
import { Art } from '../library/Art.jsx';
import { BUSY, COMPLETE } from '../state/download-queue.js';
import { driveName } from '../state/downloads.js';
import { readinessOf, readinessText } from '../state/readiness.js';
import { formatBytes } from '../state/size.js';
import { Button2 } from '../ui/Button.jsx';
import { LiveText } from '../ui/LiveText.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, RED, REGULAR, SEMIBOLD, Title, line } from '../ui/joui.jsx';

var COVER = 508, WIDTH = 1920 - 2 * EDGE - COVER - 64;
var ARM_MS = 3e3;
var BAD = "#ff6b72";
var BAR = "nav:current"; // Up from a button: the tab this page is on, not whichever is over the button
var primaryKey = (id) => `downloads:${id}`;

/** The one thing X does for a job: { label, action } (an action of the queue, or "seeWhy", "gamePage"), or null. */
// 0.5.0 Pre Release 3: a download in parts waiting on the browser opens it from here ("Wait" while it counts down to
// opening it by itself), not from the game page.
function primaryOf(job) {
  const { state, error, parts, autoOpenAt, aheadAt } = job;
  const does = (action, label) => ({ action, label });
  // 0.5.0 Pre Release 4: the next part's browser about to open while this one downloads.
  if (state === "awaiting-browser" && autoOpenAt || aheadAt && BUSY.includes(state)) return does("waitForPart", "downloads.action.waitPart");
  if (state === "awaiting-browser" && parts?.length > 1) return does("openBrowser", "downloads.action.openBrowser");
  if (readinessOf(job)?.action === "seeWhy") return does("seeWhy", "ready.seeWhy");
  if (state === "pausing") return does(null, "downloads.action.pausing");
  if (BUSY.includes(state)) return does("pause", "downloads.action.pause");
  if (["paused", "failed"].includes(state) && STALE_PARTIAL.test(cause(error))) return does("restart", "downloads.action.restart");
  if (state === "paused") return does("resume", "downloads.action.resume");
  // 0.5.4: a refusal Retry would only meet again (an archive the console can't unpack): the game page, whose button then
  // opens the list of sources.
  if (state === "failed" && finalError(error, Boolean(parts))) return does("gamePage", "download.otherSource.label");
  if (state === "failed") return does("resume", "downloads.action.retry");
  // 0.5.5 (GitHub issue #2): a lone download whose link expired opens its host's page from here too, where the link is
  // caught again.
  if (state === "awaiting-browser") return does("openBrowser", "download.button.awaiting-browser");
  if (state === "downloaded") return does("register", "downloads.action.install");
  // 0.5.5: a package the console refused installs from here again.
  if (state === "installer-required") return does("install", "downloads.action.install");
  // 0.5.1: extracted, but its game folder was not found then: look again and install.
  if (state === "extracted") return does("installExtracted", "downloads.action.install");
  if (state === "attention") return does("register", "downloads.action.checkAgain");
  // 1.0.2: an installed package's download left on the drive (state/download-queue.js leftoversOf), one press to delete.
  if (state === "installed" && job.leftovers > 0) return { action: "deleteLeftovers", label: "downloads.action.deleteLeftoversHint", text: ["downloads.action.deleteLeftovers", { size: formatBytes(job.leftovers) }] };
  return null;
}

// The bar and its percentage. The percentage follows the download by itself; the bar is drawn again only when its look
// (trace.js traceLook) changes: a new stretch, a stretch's height by a pixel, held or not.
function LiveBar({ job, live }) {
  const { rtl } = useLocale();
  const held = !BUSY.includes(job.state);
  const { written = 0, total = 0 } = live.get() ?? {};
  const look = useRef("");
  look.current = traceLook(job.id, written, total, held);
  const [, redraw] = useState(0);
  useEffect(() => {
    const check = () => {
      const now = live.get();
      if (traceLook(job.id, now?.written || 0, now?.total || 0, held) !== look.current) redraw((n) => n + 1);
    };
    const stop = live.subscribe(check);
    check();
    return stop;
  }, [live, job.id, held]);
  const percent = (value) => value?.total ? latin(rtl, formatPercent2(Math.floor(Math.min(1, (value.written || 0) / value.total) * 100))) : "";
  return jsxs(View, { style: { height: 44, marginTop: 24, flexDirection: "row", alignItems: "center", gap: 28 }, children: [
    jsx(Trace, { id: job.id, written, total, held }),
    total ? jsx(LiveText, { store: live, text: percent, style: line(SEMIBOLD, 30, colors.fg) }) : null
  ] });
}
// How much has come, how fast and how long is left; its bar and percentage under them.
function Live({ job, complete }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const live = liveOf(job.id);
  const moving = job.state === "downloading";
  const finishing = shownState(job) === "finishing";
  const facts = (value) => {
    const { written = 0, total = 0, speed = 0 } = value ?? {};
    const size = finishing ? t2("downloads.writingToDisk")
      : complete ? formatBytes(total || written)
      : total ? t2("download.status.progress", { done: formatBytes(written), total: formatBytes(total) })
      : written ? t2("download.soFar", { size: formatBytes(written) }) : "";
    return joinFacts(rtl, [size, moving && speed ? formatSpeed(speed) : "", moving && speed && total ? formatTimeLeft((total - written) / speed) : ""]) || " ";
  };
  return jsxs(View, { children: [
    jsx(LiveText, { store: live, text: facts, style: line(REGULAR, 30, colors.muted) }),
    complete ? null : jsx(LiveBar, { job, live })
  ] });
}
// Seconds counting down, drawn twice a second so none is skipped.
function useTick(wanted) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!wanted) return void 0;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [wanted]);
}
var secondsTo = (time) => Math.max(0, Math.ceil((time - Date.now()) / 1e3));
var Note = ({ tone, children }) => jsxs(View, { style: { width: WIDTH, marginTop: 24, flexDirection: "row", gap: 14 }, children: [
  tone ? jsx(View, { style: { width: 10, height: 10, marginTop: 12, borderRadius: 5, backgroundColor: tone } }) : null,
  jsx(Text, { style: { flex: 1, fontFamily: REGULAR, fontSize: 24, lineHeight: 34, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: fitBytes(children) })
] });
// The seconds left before the next part's browser opens by itself (state/download-queue.js scheduleNextPart); or the next
// part's link, captured while this part downloads (scheduleAhead): the countdown, then where its capture stands.
function PartNote({ job }) {
  const t2 = useT();
  const waiting = job.state === "awaiting-browser";
  useTick(Boolean(waiting ? job.autoOpenAt : job.aheadAt));
  if (waiting) return jsx(Note, { tone: colors.accentHi, children: t2("downloads.nextPartIn", { part: (job.partIndex ?? 0) + 1, seconds: secondsTo(job.autoOpenAt) }) });
  const part = (job.aheadPart ?? 0) + 1;
  return jsx(Note, { tone: colors.accentHi, children: job.aheadAt ? t2("downloads.aheadIn", { part, seconds: secondsTo(job.aheadAt) })
    : job.aheadState === "capturing" ? t2("downloads.aheadCapturing", { part }) : job.aheadState === "ready" ? t2("downloads.aheadReady", { part }) : t2("downloads.aheadFailed", { part }) });
}
// What it is doing, in its state's own words while it runs or is stopped ("Paused", "Failed"); the stage and its note else.
var labelOf = (job, ready) => BUSY.includes(job.state) || job.state === "paused" || job.state === "failed" && !job.retryAt ? stateLabel(shownState(job)) : readinessText(ready);
/** What a job says for itself under its buttons: { text, bad }, or null. */
function noteOf(t2, job) {
  // 0.5.5: a busy server's download tries again by itself (state/download-queue.js retryLater), and says so.
  if (job.error) {
    const { title, action } = explainError(job.error, Boolean(job.release.parts));
    const then = job.retryAt ? t2("downloads.retryingSoon") : action;
    return { text: then ? t2("downloads.problem", { title, action: then }) : title, bad: !job.retryAt };
  }
  // The file's own title id is another game's (a package's header, download-queue.js noteTitle).
  if (job.titleMismatch) return { text: t2("downloads.titleMismatch", { found: job.titleMismatch, expected: job.titleId }), bad: true };
  if (readinessOf(job)?.action === "seeWhy") return { text: t2("ready.seeWhyHint"), bad: true };
  if (job.state === "downloaded") return { text: job.message || t2("downloads.installHint") };
  return job.state === "installer-required" && job.message ? { text: job.message } : null;
}

// Cancel arms on the first press and deletes on the second, within three seconds: an unfinished job's partial files go
// with it. A finished one is only cleared from this list, at once (the game stays in the Library).
function CancelButton({ job, focusKey, onFocus, onPress }) {
  const t2 = useT();
  const [armed, setArmed] = useState(null);
  const on = armed === job.id;
  useEffect(() => {
    if (!armed) return void 0;
    const timer = setTimeout(() => setArmed(null), ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  const action = clearAction(job.state);
  return jsx(Button2, { size: "lg", variant: on ? "primary" : "outline", label: t2(action === "clear" ? "hints.clear" : on ? "hints.confirmDelete" : "urlDialog.cancel"), focusKey, nextFocusUp: BAR, onFocus, onBlur: () => setArmed(null), onPress: () => {
    if (action === "cancel" && !on) return setArmed(job.id);
    setArmed(null);
    onPress(job, action);
  } });
}
var WIDE = { minWidth: 210 };
function Buttons({ job, page, handlers }) {
  const t2 = useT();
  const main = primaryOf(job);
  const run = (item, action) => action === "gamePage" ? handlers.openGame(item) : action && handlers.run(item, action);
  const { onButton } = handlers;
  return jsxs(View, { style: { marginTop: 24, flexDirection: "row", gap: 16 }, children: [
    main ? jsx(Button2, { size: "lg", variant: "primary", label: main.text ? t2(...main.text) : t2(main.label), style: WIDE, focusKey: primaryKey(job.id), nextFocusUp: BAR, onFocus: onButton, onPress: () => run(job, main.action) }, "main") : null,
    page && main?.action !== "gamePage" ? jsx(Button2, { size: "lg", variant: main ? "outline" : "primary", label: t2("downloads.action.gamePage"), focusKey: main ? `downloads-page:${job.id}` : primaryKey(job.id), nextFocusUp: BAR, onFocus: onButton, onPress: () => handlers.openGame(job) }, "page") : null,
    jsx(CancelButton, { job, focusKey: main || page ? `downloads-cancel:${job.id}` : primaryKey(job.id), onFocus: onButton, onPress: run }, "cancel")
  ] });
}
/** `game`: the catalog's, or what the job says of itself. `page`: whether it has a page to open. `handlers`: one object for the page's life. */
var JobHero = memo(function JobHero2({ job, game, page, handlers }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const { state, release } = job;
  const ready = readinessOf(job);
  const meta = joinFacts(rtl, [formatOf(job, release), partOf(job), `${release.provider} ${release.version || ""}`.trim(), driveName(job.root)]);
  const note = noteOf(t2, job);
  const parts = !job.error && (state === "awaiting-browser" ? job.autoOpenAt : job.aheadState && BUSY.includes(state));
  return jsxs(View, { style: { position: "absolute", start: 0, top: at(172), width: 1920, height: 530, flexDirection: "row", gap: 64, paddingHorizontal: EDGE }, children: [
    jsxs(View, { style: { width: COVER, height: COVER }, children: [
      jsx(Art, { game, size: COVER, round: 16 }, job.gameId),
      jsx(View, { style: { position: "absolute", left: 0, top: 0, width: COVER, height: COVER, borderRadius: 16, borderWidth: 1, borderColor: "#ffffff2e" } })
    ] }),
    jsxs(View, { style: { width: WIDTH }, children: [
      jsx(Text, { style: line(SEMIBOLD, 26, ready.tone === "bad" ? BAD : colors.accentHi), children: labelOf(job, ready) }),
      jsx(View, { style: { height: 112 }, children: jsx(Title, { width: WIDTH, children: job.title }) }),
      jsx(Live, { job, complete: COMPLETE.includes(state) }),
      jsx(Text, { style: line(REGULAR, 22, colors.subtle, { marginTop: 18 }), children: latin(rtl, meta) }),
      jsx(Buttons, { job, page, handlers }),
      parts ? jsx(PartNote, { job }) : note ? jsx(Note, { tone: note.bad ? RED : colors.accentHi, children: note.text }) : null
    ] })
  ] });
}, (a, b) => shapeOf(a.job) === shapeOf(b.job) && a.job.retryAt === b.job.retryAt && a.job.titleMismatch === b.job.titleMismatch && a.page === b.page);

export { JobHero, primaryKey, primaryOf };
