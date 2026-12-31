// My PS5's Downloads, 1.0.2: the PS4 app's page. The chosen download large (JobHero.jsx) over one row of every download:
// the ones on their way first, then those on hold, then the finished. X on a tile does what its white button says, Square
// pauses or resumes, Triangle opens its game; Up goes to the buttons. Until 1.0.2 this was a dashboard: a band of totals
// over a page of cards.
// The queue's actions, their order and their error handling are the same as before; only the look changed.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, FocusScope, Text, View } from '@ps5-react/core';
import { JobHero, primaryKey, primaryOf } from './JobHero.jsx';
import { Notice, Parts, at, turnPart } from './Parts.jsx';
import { Telemetry } from './Telemetry.jsx';
import { finalError } from './errors.js';
import { joinFacts } from './format.js';
import { sliceOf } from './trace.js';
import { useJobs, subscribe2 } from './useQueue.js';
import { BrowserCaptureDialog } from './BrowserCaptureDialog.jsx';
import { DiagnosisSheet } from '../game/DiagnosisSheet.jsx';
import { useLocale, useT } from '../i18n/index.js';
import { Art } from '../library/Art.jsx';
import { ART, Mark, RING, ROUND, TileRow } from '../library/TileRow.jsx';
import { TILE } from '../browse/Shelf.jsx';
import { getGame } from '../state/catalog.js';
import { BUSY, COMPLETE } from '../state/download-queue.js';
import { downloadQueue } from '../state/downloads.js';
import { useNavActions } from '../state/nav.jsx';
import { readinessOf } from '../state/readiness.js';
import { Button2 } from '../ui/Button.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, HEAVY, REGULAR, SEMIBOLD, Title, line } from '../ui/joui.jsx';
import { lightGame, unlight } from '../ui/lightBar.js';

var ROW = "downloads:row", EMPTY_KEY = "downloads:empty";
var ARM_MS = 3e3;
var HELD = ["paused", "failed", "awaiting-browser"];
var placed = (job) => job.removingFrom ?? job.state;
var keyOf = (job) => job.id;
var gameOf = (job) => getGame(job.gameId) ?? { id: job.gameId, title: job.title, art: {} };
// The download the page was left on, for coming back to it (its game's page, the part beside this one).
var left = null;

// How much of a job has come, in slices: a tile is drawn again when it fills by one, not at every word of the queue.
var sliceFor = (job) => job?.total ? sliceOf(job.written || 0, job.total) : -1;
function useSlice(job) {
  const [slice, setSlice] = useState(() => sliceFor(job));
  const shown = useRef(slice);
  shown.current = slice;
  // 1.0.2: asked of React only when the slice is another one, not at every word of the queue.
  useEffect(() => subscribe2((jobs) => {
    const next = sliceFor(jobs.find((item) => item.id === job.id));
    if (next !== shown.current) setSlice(shown.current = next);
  }), [job.id]);
  return slice;
}
// Everything BrowserCaptureDialog.jsx shows of a job, and which job it is.
var captureLook = (job) => [job.id, job.captureState, job.captureMode, job.captureError, job.title, job.captureFile?.name, job.captureFile?.bytes].join("\u0001");
var VEIL = { position: "absolute", top: 0, width: TILE, height: TILE, borderRadius: ROUND, backgroundColor: "#05070db4" };
// A cover in the room's dark until it comes, filling from the left as it downloads, a white edge where it has got to.
function Filling({ job }) {
  const from = Math.round((useSlice(job) + 1) / 64 * TILE);
  return jsxs(View, { style: [ART, { borderRadius: 0 }], children: [
    jsx(View, { style: { position: "absolute", left: from, top: 0, width: TILE - from, height: TILE, overflow: "hidden" }, children: jsx(View, { style: [VEIL, { left: -from }] }) }),
    from > 4 && from < TILE - 4 ? jsx(View, { style: { position: "absolute", left: from - 1, top: 10, width: 3, height: TILE - 20, backgroundColor: BUSY.includes(job.state) ? colors.fg : "#f3f6fb80" } }) : null
  ] });
}
var Face = memo(function Face2({ item: job, on }) {
  const done = COMPLETE.includes(job.state), ready = readinessOf(job);
  const mark = ready.tone === "bad" ? "alert" : done ? ready.icon : job.state === "paused" ? "pause" : job.state === "awaiting-browser" ? "external" : null;
  return jsxs(View, { style: { width: TILE + 2 * RING, height: TILE + 2 * RING }, children: [
    jsx(Art, { game: gameOf(job), size: TILE, round: ROUND, style: ART }),
    done ? on ? null : jsx(View, { style: [ART, { backgroundColor: "#05070d2e" }] }) : jsx(Filling, { job }),
    mark ? jsx(Mark, { icon: mark, tone: ready.tone }) : null
  ] });
});

// 0.5.1: the whole list at once. "Clear finished" tidies every finished one away; "Cancel all" stops and removes every
// download that is not finished, on a second press within three seconds (the first arms it).
function QueueActions({ finished, unfinished, run, onFocus }) {
  const t2 = useT();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return void 0;
    const timer = setTimeout(() => setArmed(false), ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return jsxs(View, { style: { flexDirection: "row", gap: 16 }, children: [
    finished ? jsx(Button2, { variant: "outline", size: "sm", label: t2("downloads.clearFinished"), focusKey: "downloads:clear-finished", onFocus, onPress: () => run("clearFinished") }) : null,
    unfinished ? jsx(Button2, { variant: armed ? "primary" : "outline", size: "sm", label: t2(armed ? "downloads.cancelAllArmed" : "downloads.cancelAll"), focusKey: "downloads:cancel-all", onFocus, onBlur: () => setArmed(false), onPress: () => {
      if (armed) run("cancelAll");
      setArmed(!armed);
    } }) : null
  ] });
}
// The row's line: what it is, how many of each, and the whole list's own buttons.
var Heading = memo(function Heading2({ moving, paused, failed, finished, handlers }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const summary = joinFacts(rtl, [[moving, "inProgress"], [paused, "paused"], [failed, "failed"], [finished, "completed"]].filter(([n]) => n > 0).map(([count, key]) => t2(`downloads.summary.${key}`, { count })));
  return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(700), width: 1920 - 2 * EDGE, height: 50, flexDirection: "row", alignItems: "center", gap: 18 }, children: [
    jsx(Text, { style: line(HEAVY, 38, colors.fg), children: t2("downloads.title") }),
    jsx(Text, { style: line(REGULAR, 24, colors.subtle, { flex: 1 }), children: summary }),
    jsx(QueueActions, { finished, unfinished: moving + paused + failed, run: handlers.runAll, onFocus: handlers.onButton })
  ] });
});
function Empty({ error, onBack }) {
  const t2 = useT();
  return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(204), width: 1300 }, children: [
    jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: t2("downloads.title") }),
    jsx(Title, { width: 1300, style: { marginTop: 8 }, children: t2(error ? "downloads.unavailable" : "downloads.empty") }),
    jsx(Text, { style: { marginTop: 14, fontFamily: REGULAR, fontSize: 30, lineHeight: 42, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: error || t2("downloads.emptyDetail") }),
    jsx(View, { style: { marginTop: 42, flexDirection: "row" }, children: jsx(Button2, { variant: "primary", size: "lg", label: t2("downloads.browseGames"), focusKey: EMPTY_KEY, autoFocus: true, onPress: onBack }) })
  ] });
}
var EMPTY_HINTS = [{ button: "cross", label: "downloads.browseGames" }, HINT.back];
var BUTTON_HINTS = [HINT.select, HINT.back];
// Square's own turn: pausing what runs, going on with what is stopped; not a refusal a retry only meets again (0.5.4: its
// button offers another source instead).
function squareOf(job) {
  if (BUSY.includes(job.state)) return "pause";
  return ["paused", "failed"].includes(job.state) && !finalError(job.error, Boolean(job.release.parts)) ? "resume" : null;
}

function DownloadsScreen({ onBack, onOpenGame }) {
  const nav = useNavActions();
  const { focusLater } = nav;
  const { jobs: everyJob, error } = useJobs();
  const { jobs, counts } = useMemo(() => {
    const shown = everyJob.filter((job) => !job.cleared), of = (states) => shown.filter((job) => states.includes(placed(job)));
    const moving = of(BUSY), held = of(HELD), done = of(COMPLETE), failed = held.filter((job) => job.state === "failed").length;
    return { jobs: [...moving, ...held, ...done], counts: { moving: moving.length, paused: held.length - failed, failed, finished: done.length } };
  }, [everyJob]);
  useEffect(() => {
    try {
      void downloadQueue().syncInstalls();
    } catch {
    }
  }, []);
  // 1.0.2: a download whose file link is being captured from the browser shows where it stands here too, as on its game
  // page ("Open the page" is offered here): without it the page took its time with nothing on screen, and every press
  // after the first did nothing. A capture under way shows whichever download it is; one that failed (typing the link
  // in) only for the download on screen, as its mark stays until dismissed.
  // 1.0.2: the page is drawn again only when what the capture dialog shows changes (captureLook), not at every word of
  // the queue: a download's progress drew the whole page four times a second.
  const [captures, setCaptures] = useState([]);
  useEffect(() => {
    let look = "";
    try {
      return downloadQueue().subscribe((list) => {
        const next = list.filter((item) => item.captureState), nextLook = next.map(captureLook).join("\n");
        if (nextLook === look) return;
        look = nextLook;
        setCaptures(next);
      });
    } catch {
      return void 0;
    }
  }, []);
  const [notice, setNotice] = useState({ text: "", bad: false });
  // The job whose "See why" is open: what ShadowMount's logs say about its last launch.
  const [diagnosing, setDiagnosing] = useState(null);
  // The one chosen, by its job: it stays chosen as the row's order changes; gone, the one that took its place is.
  const [chosen, setChosen] = useState(left);
  const place = useRef(0);
  const found = jobs.findIndex((job) => job.id === chosen);
  const on = found >= 0 ? found : Math.max(0, Math.min(place.current, jobs.length - 1));
  place.current = on;
  const job = jobs[on];
  const captureJob = captures.find((item) => item.captureState !== "failed") || captures.find((item) => item.id === job?.id) || null;
  left = job?.id ?? null;
  const game = job ? gameOf(job) : null;
  const page = Boolean(job && getGame(job.gameId));
  useEffect(() => {
    if (game) lightGame("downloads", game);
    return () => unlight("downloads");
  }, [game?.id]);
  // Whether focus is on the row (else on a button), for the hints.
  const [onRow, setOnRow] = useState(true);
  const latest = useRef(null);
  latest.current = { jobs, onRow };
  const [handlers] = useState(() => {
    const fail = (caught) => setNotice({ text: caught.message, bad: true });
    return {
      run(target, name) {
        setNotice({ text: "", bad: false });
        if (name === "seeWhy") return setDiagnosing(target);
        const goes = ["remove", "cancel", "clear", "deleteFromDisk"].includes(name);
        try {
          // A delete says what is left to happen (ShadowMount uninstalls once the app closes, say).
          void Promise.resolve(downloadQueue()[name](target.id)).then((result) => result?.note && setNotice({ text: result.note, bad: false }), fail);
          // Off its buttons, which are the next one's now: a second press must never land on another download.
          if (goes) focusLater(latest.current.jobs.length > 1 ? ROW : EMPTY_KEY);
        } catch (caught) {
          fail(caught);
        }
      },
      // 0.5.1: Clear finished and Cancel all. Focus moves to the row with what is left, else to the empty page's button.
      runAll(name) {
        setNotice({ text: "", bad: false });
        const stays = latest.current.jobs.some((item) => COMPLETE.includes(item.state) === (name === "cancelAll"));
        Promise.resolve().then(() => downloadQueue()[name]()).then(() => focusLater(stays ? ROW : EMPTY_KEY), fail);
      },
      openGame: (target) => {
        if (getGame(target.gameId)) onOpenGame(target.gameId, latest.current.onRow ? ROW : primaryKey(target.id));
      },
      onButton: () => setOnRow(false),
      onRow: () => setOnRow(true)
    };
  });
  const main = job && primaryOf(job), square = job && squareOf(job);
  const hints = useMemo(() => !job ? EMPTY_HINTS : [
    ...onRow ? main ? [{ button: "cross", label: main.label }] : [] : [HINT.select],
    square && !(onRow && main?.action === square) ? { button: "square", label: square === "pause" ? "downloads.action.pause" : "downloads.action.resume" } : null,
    page && !(onRow && main?.action === "gamePage") ? { button: "triangle", label: "hints.gamePage" } : null,
    HINT.back
  ].filter(Boolean), [Boolean(job), onRow, main?.label, main?.action, square, page]);
  useHints(hints);
  const press = () => {
    if (!main) return;
    if (main.action === "gamePage") handlers.openGame(job);
    else if (main.action) handlers.run(job, main.action);
  };
  const onAction = (action) => {
    if (turnPart(nav, "downloads", action)) return true;
    if (!job) return false;
    if (action === "triangle" && page) handlers.openGame(job);
    else if (action === "square" && square) handlers.run(job, square);
    else return false;
    return true;
  };
  return jsx(FocusScope, { autoFocus: true, onBack: () => {
    onBack();
    return true;
  }, onAction, children: jsxs(View, { style: { flex: 1 }, children: [
    jsx(Parts, { on: "downloads" }),
    jsx(Notice, notice),
    job ? jsx(JobHero, { job, game, page, handlers }) : jsx(Empty, { error, onBack }),
    job ? jsx(Heading, { ...counts, handlers }) : null,
    job ? jsx(Telemetry, {}) : null,
    job ? jsx(TileRow, { list: jobs, at: on, top: at(806), focusKey: ROW, up: primaryKey(job.id), keyOf, Face, onMove: (next) => setChosen(jobs[next].id), onPress: press, onFocus: handlers.onRow }) : null,
    jsx(AnimatePresence, { children: diagnosing ? jsx(DiagnosisSheet, { title: diagnosing.title, jobId: diagnosing.id, onClose: () => {
      setDiagnosing(null);
      focusLater(primaryKey(diagnosing.id));
    } }, "diagnosis") : null }),
    captureJob ? jsx(BrowserCaptureDialog, { job: captureJob }, captureJob.id) : null
  ] }) });
}

export { DownloadsScreen };
