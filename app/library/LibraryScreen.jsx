// Jobee'sLair library: the games and apps on the console, 1.0.2 as the PS4 app shows them: the title in focus large over its
// art's light (EntryHero.jsx), its buttons beside it, and under it one row of square tiles, games and Homebrew apps apart
// (L2 and R2 between them). X on a tile does its one thing (Fix it, Install, Check again, else the game page), Triangle
// the game page, Square deletes (pressed twice), Options the game's menu (move it to another drive, keep it on internal
// storage). At the row's end: Make Room, the sort order, and the files themselves (packages, archives, extracted
// folders) under Manage files.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, FocusScope, Text, View } from '@ps5-react/core';
import { Art } from './Art.jsx';
import { EntryHero, firstButton, mainOf } from './EntryHero.jsx';
import { MakeRoomSheet } from './MakeRoomSheet.jsx';
import { ART, Mark, RING, ROUND, TileRow } from './TileRow.jsx';
import { titleOf } from './make-room.js';
import { heldReason, runner } from './services.js';
import { SORTS, secondsOf, useEntries } from './useEntries.js';
import { TILE } from '../browse/Shelf.jsx';
import { joinFacts } from '../downloads/format.js';
import { deleteFile } from '../files/useFiles.js';
import { DiagnosisSheet } from '../game/DiagnosisSheet.jsx';
import { fixStateText, fixText } from '../game/fix-text.js';
import { OptionsSheet } from '../game/OptionsSheet.jsx';
import { RemoveSheet } from '../homebrew/RemoveSheet.jsx';
import { formatNumber2, formatPercent2 } from '../i18n/core.js';
import { useLocale, useT } from '../i18n/index.js';
import { driveName, downloadQueue } from '../state/downloads.js';
import { refreshDrives } from '../state/drives.js';
import { readFakelib, setFakelib } from '../state/fakelib.js';
import { homebrew } from '../state/homebrew-store.js';
import { setKeptInternal } from '../state/keep-internal.js';
import { useNavActions } from '../state/nav.jsx';
import { formatBytes } from '../state/size.js';
import { MARGIN2 } from '../state/space.js';
import { Button2 } from '../ui/Button.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, HEAVY, Keycap, REGULAR, SEMIBOLD, Title, line } from '../ui/joui.jsx';
import { lightGame, unlight } from '../ui/lightBar.js';

  var PAGE_TOP = 128; // where a page's own frame starts on the screen (index.jsx); places here are the screen's
  var at = (y) => y - PAGE_TOP;
  var ARM_MS = 4e3;
  var ROW = "library:row", MANAGE_KEY = "library:manage", ROOM_KEY = "library:room", SORT_KEY = "library:sort", EMPTY_KEY = "library:browse";
  var GROUPS = [["games", "search.games"], ["apps", "homebrew.title"]];
  var groupOf = (entry) => entry.game.homebrewApp ? "apps" : "games";
  var keyOf = (entry) => entry.key;
  var BOTH = ["games", "apps"], GAMES = ["games"], APPS = ["apps"]; // the same arrays each time, for memo()
  // Where the page was left: the group, the title chosen in each, and the order. A visit to a game's page comes back to it.
  var left = { group: "games", chosen: {}, sort: "recent" };
  // An app's own picture lights the room as a game's cover does.
  var lightOf = ({ game }) => game.homebrewApp ? { art: { cover: game.homebrewApp.icon ?? game.homebrewApp.logo ?? game.homebrewApp.hero } } : game;

  // A tile says only what is not plain "installed": won't start, still getting ready, moving (and how far), going.
  var Face = memo(function Face2({ item: entry, on }) {
    const { motion, ready } = entry;
    const moving = motion?.kind === "moving";
    const mark = entry.removing ? ["trash", "accent"] : motion ? ["hardDrive", moving ? "accent" : "bad"] : entry.health && entry.health !== "checking" ? ["alert", "bad"] : ready.tone === "good" ? null : [ready.icon, ready.tone];
    return jsxs(View, { style: { width: TILE + 2 * RING, height: TILE + 2 * RING }, children: [
      jsx(Art, { game: entry.game, size: TILE, round: ROUND, style: ART }),
      on && !entry.removing ? null : jsx(View, { style: [ART, { backgroundColor: entry.removing ? "#05070db4" : "#05070d2e" }] }),
      mark ? jsx(Mark, { icon: mark[0], tone: mark[1] }) : null,
      moving ? jsx(View, { style: { position: "absolute", left: RING + 12, bottom: RING + 20, width: Math.max(6, Math.round((TILE - 64) * (motion.fraction ?? 0))), height: 6, borderRadius: 3, backgroundColor: colors.fg } }) : null
    ] });
  });

  // The row's line: the groups there are, between L2 and R2 when there are two, and the page's own buttons.
  var NAME = line(SEMIBOLD, 30, colors.subtle), HERE = line(HEAVY, 38, colors.fg);
  var Heading = memo(function Heading2({ group, groups, sort, handlers }) {
    const t2 = useT();
    const two = groups.length > 1;
    const button = (focusKey, label, onPress) => jsx(Button2, { size: "sm", variant: "outline", label, focusKey, onFocus: () => handlers.focus(focusKey), onPress }, focusKey);
    return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(700), width: 1920 - 2 * EDGE, height: 50, flexDirection: "row", alignItems: "center", gap: 24 }, children: [
      two ? jsx(Keycap, { label: "L2" }) : null,
      ...GROUPS.filter(([name]) => groups.includes(name)).map(([name, label]) => jsx(Text, { style: name === group ? HERE : NAME, children: t2(label) }, name)),
      two ? jsx(Keycap, { label: "R2" }) : null,
      jsx(View, { style: { flex: 1 } }),
      button(ROOM_KEY, t2("shelf.makeRoom"), handlers.room),
      button(SORT_KEY, t2(`shelf.sort.${sort}`), handlers.sort),
      button(MANAGE_KEY, t2("shelf.manage"), handlers.manage)
    ] });
  });
  function Empty({ notice, onBack, onManage }) {
    const t2 = useT();
    return jsxs(View, { style: { position: "absolute", start: EDGE, top: at(204), width: 1300 }, children: [
      jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: t2("shelf.title") }),
      jsx(Title, { width: 1300, style: { marginTop: 8 }, children: t2("shelf.empty") }),
      jsx(Text, { style: { marginTop: 14, fontFamily: REGULAR, fontSize: 30, lineHeight: 42, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: notice.text || t2("shelf.emptyDetail") }),
      jsxs(View, { style: { marginTop: 42, flexDirection: "row", gap: 16 }, children: [
        jsx(Button2, { variant: "primary", size: "lg", label: t2("downloads.browseGames"), focusKey: EMPTY_KEY, autoFocus: true, onPress: onBack }),
        jsx(Button2, { variant: "outline", size: "lg", label: t2("shelf.manage"), focusKey: MANAGE_KEY, onPress: onManage })
      ] })
    ] });
  }
  function LibraryScreen({ onBack, onOpenGame }) {
    const t2 = useT();
    const { rtl } = useLocale();
    const [version2, setVersion] = (0, useState)(0);
    runner();
    const [sort, setSort] = (0, useState)(left.sort);
    const { entries, jobs, drives, ready, mounts, room } = useEntries(version2, sort);
    const { push, focusLater } = useNavActions();
    // The group shown (the other one when it has nothing) and the title chosen in each, by its key; a chosen one that is
    // gone leaves its place to the next.
    const [asked, setGroup] = (0, useState)(left.group);
    const [chosen, setChosen] = (0, useState)(left.chosen);
    const groups = GROUPS.map(([name]) => name).filter((name) => entries.some((entry) => groupOf(entry) === name));
    const group = groups.includes(asked) ? asked : groups[0] ?? "games";
    const list = (0, useMemo)(() => entries.filter((entry) => groupOf(entry) === group), [entries, group]);
    const place = (0, useRef)({});
    const found = list.findIndex((entry) => entry.key === chosen[group]);
    const on = found >= 0 ? found : Math.max(0, Math.min(place.current[group] ?? 0, list.length - 1));
    place.current[group] = on;
    const current = list[on];
    left = { group: asked, chosen, sort };
    (0, useEffect)(() => {
      if (current) lightGame("library", lightOf(current));
      return () => unlight("library");
    }, [current?.key]);
    const [armed, setArmed] = (0, useState)(null);
    const [notice, setNotice] = (0, useState)({ text: "", bad: false });
    const [sheet, setSheet] = (0, useState)(null);
    // 0.5.1: the fakelib of the game whose Options are open (state/fakelib.js), read from ShadowMount when they open.
    const [fakelib, setFakelibShown] = (0, useState)(null);
    // The title whose Options sheet is open: a slow reply for an earlier sheet is dropped (0.5.1).
    const fakelibFor = (0, useRef)(null);
    // Where focus is on the page: the row, or a button's key.
    const [focused, setFocused] = (0, useState)(ROW);
    const latest2 = (0, useRef)(entries);
    latest2.current = entries;
    (0, useEffect)(() => {
      try {
        void downloadQueue().syncInstalls();
        void downloadQueue().refreshLaunches?.();
      } catch {
      }
    }, []);
    (0, useEffect)(() => {
      if (!armed) return void 0;
      const timer = setTimeout(() => setArmed(null), ARM_MS);
      return () => clearTimeout(timer);
    }, [armed]);
    const openGame = (entry) => {
      if (entry.catalog) onOpenGame(entry.game.id, focused);
    };
    const fail = (error2) => setNotice({ text: error2.message, bad: true });
    const run = (entry) => {
      const { action, job: job2 } = entry;
      setNotice({ text: "", bad: false });
      if (entry.removing || entry.motion?.kind === "moving") return;
      // A move that stopped carries on from its copy so far.
      if (entry.motion?.kind === "stopped") return move(entry, entry.motion.to);
      if (!action) return;
      if (action.name === "gamePage") return openGame(entry);
      if (action.name === "seeWhy") return setSheet({ kind: "diagnosis", entry });
      if (action.name === "fixIt") return fixIt(entry);
      try {
        void Promise.resolve(downloadQueue()[action.name](job2.id)).catch(fail);
      } catch (error2) {
        fail(error2);
      }
    };
    // 0.5.2: what Fix it and "Why won't it start?" work on for a tile: its download, else (a Homebrew app, a game
    // copied over by hand) the folder ShadowMount installed it from, by its title ID. Null: nothing ShadowMount runs.
    function fixTarget(entry) {
      const job2 = entry.job;
      if (job2) return job2.artifact?.nextAction === "shadowmount" && job2.state === "installed" ? { jobId: job2.id, titleId: titleOf(entry) } : null;
      const file = entry.files[0];
      return file?.installed && file.titleId ? { titleId: file.titleId, folders: [file.path], root: file.root } : null;
    }
    // Fix it (state/download-queue.js fixIt / fixTitle), its answer in the notice line: what it changed, or that the
    // game has not been started yet, started fine, or has nothing left to try.
    function fixIt(entry) {
      const target = fixTarget(entry);
      if (!target) return;
      setNotice({ text: t2("fix.working", { title: entry.game.title }), bad: false });
      const queue = downloadQueue();
      void Promise.resolve().then(() => target.jobId ? queue.fixIt(target.jobId) : queue.fixTitle({ title: target.titleId, folders: target.folders, root: target.root, label: entry.game.title })).then((result) => {
        setNotice(fixText(t2, result, entry.game.title));
        setVersion((value) => value + 1);
      }, fail);
    }
    // One game to another drive, from its Options: a one-step Make Room that leaves downloads running.
    function move(entry, to) {
      const why = heldReason(entry, { jobs, mounts, room });
      if (why && why !== "moving" || room.running) return setNotice({ text: room.running ? t2("room.running") : t2(`shelf.held.${why}`), bad: true });
      const item = { id: `relocate:${entry.key}`, tier: "relocate", kind: "relocate", entryKey: entry.key, title: entry.game.title, bytes: entry.size, root: entry.root, to, selected: true, action: { type: "relocate", entryKey: entry.key, to } };
      const plan = { target: entry.root, need: 0, freeBefore: drives.usage[entry.root]?.free ?? 0, drives: drives.usage, items: [item], tiers: { reclaim: [], relocate: [item], remove: [] } };
      setNotice({ text: t2("shelf.moving", { drive: driveName(to), percent: formatPercent2(0) }), bad: false });
      void runner().run({ plan, ticked: /* @__PURE__ */ new Set([item.id]), entries: new Map(latest2.current.map((other) => [other.key, other])), hold: false }).then((result) => {
        const failed = Object.values(result.items).find((step) => step.state === "failed");
        setNotice(failed ? { text: failed.error, bad: true } : { text: [t2("shelf.moved", { name: entry.game.title, drive: driveName(to) }), ...result.notes].filter(Boolean).join(" "), bad: false });
        runner().dismiss();
        setVersion((value) => value + 1);
      }, fail);
    }
    const cancelMove = (entry) => {
      const job2 = entry.jobs.find((item) => item.moving);
      if (!job2) return;
      void downloadQueue().cancelMove(job2.id).then(() => setNotice({ text: t2("shelf.moveCancelled", { name: entry.game.title }), bad: false }), fail);
    };
    // The game's Options: move it to each other drive with room for it, keep it on internal storage (or not),
    // stop a move, delete it.
    const options = (entry) => {
      const items = [];
      if (entry.motion) {
        if (entry.jobs.some((job2) => job2.moving)) items.push({ icon: "x", label: t2("shelf.cancelMove"), detail: t2("shelf.cancelMoveDetail", { drive: driveName(entry.motion.to) }), onSelect: () => cancelMove(entry) });
        if (entry.motion.kind === "stopped") items.push({ icon: "restart", label: t2("shelf.resumeMove", { drive: driveName(entry.motion.to) }), detail: t2("shelf.resumeMoveDetail"), onSelect: () => move(entry, entry.motion.to) });
      } else if (entry.root && !entry.removing) {
        for (const root2 of drives.roots.filter((other) => other !== entry.root)) {
          const free = drives.usage[root2]?.free;
          const fits = free == null || free >= entry.size + MARGIN2;
          items.push({
            icon: "hardDrive",
            label: t2(root2 === "/data" ? "shelf.moveBack" : "shelf.moveTo", { drive: driveName(root2) }),
            detail: fits ? t2(root2 === "/data" ? "shelf.moveBackDetail" : "shelf.moveDetail", { size: formatBytes(entry.size), drive: driveName(entry.root) }) : t2("shelf.noRoomThere", { size: formatBytes(entry.size + MARGIN2 - free) }),
            onSelect: () => fits ? move(entry, root2) : setNotice({ text: t2("shelf.noRoomThere", { size: formatBytes(entry.size + MARGIN2 - free) }), bad: true })
          });
        }
      }
      if (entry.root === "/data") items.push(entry.kept ? { icon: "star", label: t2("shelf.unkeep"), detail: t2("shelf.unkeepDetail"), onSelect: () => setKeptInternal(entry.key, false) } : { icon: "star", label: t2("shelf.keep"), detail: t2("shelf.keepDetail"), onSelect: () => setKeptInternal(entry.key, true) });
      items.push({ icon: "hardDrive", label: t2("shelf.makeRoom"), detail: t2("shelf.makeRoomDetail"), onSelect: () => setSheet({ kind: "room", from: ROW }), next: true });
      // 0.5.2: a game or app ShadowMount runs: Fix it (✕ on a tile that won't start), saying where it stands before
      // it is pressed (not started yet, started fine, what it would do), and what its logs say.
      const target = fixTarget(entry);
      if (target) {
        let state = "notLaunched";
        try {
          state = downloadQueue().fixState(target.titleId);
        } catch {
        }
        items.push({ icon: "restart", label: t2("fix.label"), detail: fixStateText(t2, state, entry.game.title), onSelect: () => fixIt(entry) });
        items.push({ icon: "alert", label: t2("download.diagnose.label"), detail: t2("download.diagnose.detail"), onSelect: () => setSheet({ kind: "diagnosis", entry }), next: true });
      }
      // 0.5.1: a PS5 game's own fakelib, off or back on, from its next launch.
      if (fakelib?.canToggle) {
        const off = fakelib.mode === "disabled";
        const change = (mode) => setFakelib(fakelib.titleId, mode, downloadQueue()).then((state) => {
          setFakelibShown(state);
          setNotice({ text: t2(mode === "disabled" ? "fakelib.savedOff" : "fakelib.savedOn", { title: entry.game.title }), bad: false });
        }, fail);
        items.push(off
          ? { icon: "restart", label: t2("fakelib.on"), detail: t2("fakelib.onDetail"), onSelect: () => change("default") }
          : { icon: "package", label: t2("fakelib.off"), detail: t2("fakelib.offDetail"), onSelect: () => change("disabled") });
      }
      return items;
    };
    // Delete: every job of the game ("Delete from disk": ShadowMount uninstalls it, then its image or
    // folder, its backport and add-ons, extracted files and kept notes go), then any copy no job put there.
    // Resolves with what the gamer should know once everything is gone (ShadowMount uninstalls after the
    // app closes, say), or null.
    // 0.5.2: an app Jobee'sLair installed from the Homebrew section goes through its store (state/homebrew.js remove),
    // after asking whether to keep what it saved in its folder (RemoveSheet, `keep`); one copied by hand goes as files.
    const installedApp = (entry) => {
      const app = entry.game.homebrewApp;
      try {
        return app && !app.self && homebrew().statusOf(app.id)?.record ? app : null;
      } catch {
        return null;
      }
    };
    const remove = async (entry, keep = false) => {
      const app = installedApp(entry);
      if (app) {
        const kept = await homebrew().remove(app.id, { keep });
        return kept ? t2("homebrew.removedKept", { name: app.name, path: kept }) : null;
      }
      const queue = downloadQueue();
      let note = null;
      for (const job2 of entry.jobs) note = (await queue.deleteFromDisk(job2.id))?.note ?? note;
      for (const file of entry.files) note = (await deleteFile(file, file.root))?.note ?? note;
      return note;
    };
    const openOptions = (entry) => {
      setSheet({ kind: "options", entry, from: focused });
      setFakelibShown(null);
      const titleId = entry.job?.installedTitleId ?? entry.job?.consoleTitleId ?? entry.files[0]?.titleId ?? entry.game.id;
      fakelibFor.current = titleId;
      if (!entry.game.homebrewApp) void readFakelib(titleId, downloadQueue()).then((state) => state && fakelibFor.current === titleId && setFakelibShown(state));
    };
    // The first press arms it, the second deletes; an app that saved something in its folder is asked about first.
    const askRemove = (entry) => {
      if (armed !== entry.key) {
        setNotice({ text: "", bad: false });
        setArmed(entry.key);
        return;
      }
      setArmed(null);
      const app = installedApp(entry);
      let saved = null;
      try {
        saved = app ? homebrew().savedData(app.id) : null;
      } catch {
      }
      if (saved) setSheet({ kind: "removeApp", entry, app, saved, from: ROW });
      else removeEntry(entry, false);
    };
    const turn = (forward) => {
      const next = groups[groups.indexOf(group) + (forward ? 1 : -1)];
      if (!next) return false;
      setArmed(null);
      setGroup(next);
      return true;
    };
    const onAction = (action) => {
      if (action === "l2" || action === "r2") return turn(action === "r2");
      if (!current || current.removing) return false;
      if (action === "options") {
        openOptions(current);
        return true;
      }
      if (current.motion?.kind === "moving") return false;
      if (action === "triangle" && current.catalog) openGame(current);
      else if (action === "square") askRemove(current);
      else return false;
      return true;
    };
    // Deletes a tile's game or app, says how it went, and moves the focus to its neighbour.
    function removeEntry(entry, keep) {
      setNotice({ text: t2("shelf.deleting"), bad: false });
      // Off its buttons, which are the next one's once it is gone.
      focusLater(ROW);
      remove(entry, keep).then((note) => {
        setNotice({ text: [t2("files.deleted", { name: entry.game.title }), note].filter(Boolean).join(". "), bad: false });
        if (!latest2.current.some((other) => other.key !== entry.key)) focusLater(EMPTY_KEY);
      }, (error2) => setNotice({ text: /ShadowMount|download|move|keep/i.test(error2.message) ? error2.message : t2("files.deleteFailed"), bad: true })).finally(() => {
        setVersion((value) => value + 1);
        void refreshDrives();
      });
    }
    const back2 = () => {
      if (armed) setArmed(null);
      else onBack();
      return true;
    };
    const closeSheet = () => {
      const from = sheet?.from ?? ROW;
      setSheet(null);
      setVersion((value) => value + 1);
      focusLater(from);
    };
    // One object for the page's life, so a focus move redraws only what shows it; each call does what the page now would.
    const now = (0, useRef)(null);
    now.current = { current, press: () => current && run(current), page: () => current && openGame(current), options: () => current && openOptions(current), remove: () => current && askRemove(current), sort };
    const [handlers] = (0, useState)(() => ({
      focus: setFocused,
      main: () => now.current.press(),
      page: () => now.current.page(),
      options: () => now.current.options(),
      remove: () => now.current.remove(),
      room: () => setSheet({ kind: "room", from: ROOM_KEY }),
      manage: () => push({ name: "storage" }, MANAGE_KEY),
      // Another order starts at its own first title.
      sort: () => {
        setSort(SORTS[(SORTS.indexOf(now.current.sort) + 1) % SORTS.length]);
        place.current = {};
        setChosen({});
      }
    }));
    const move2 = (next) => {
      setArmed(null);
      setNotice((last) => last.text ? { text: "", bad: false } : last);
      setChosen((last) => ({ ...last, [group]: list[next].key }));
    };
    const main = current && mainOf(current);
    const onRow = focused === ROW, onEntry = onRow || focused.startsWith("library:") && ![ROOM_KEY, SORT_KEY, MANAGE_KEY].includes(focused);
    const isArmed = Boolean(current) && armed === current.key, still = Boolean(current) && !current.removing && current.motion?.kind !== "moving";
    const page = still && current.catalog && !(onRow && main?.name === "gamePage");
    const hints = (0, useMemo)(() => [
      !onRow ? HINT.select : main ? { button: "cross", label: main.label } : null,
      onEntry && page ? { button: "triangle", label: "hints.gamePage" } : null,
      onEntry && still ? { button: "square", label: isArmed ? "hints.confirmDelete" : "hints.delete" } : null,
      onEntry && current && !current.removing ? { button: "options", label: "hints.options" } : null,
      HINT.back
    ].filter(Boolean), [onRow, onEntry, main?.label, main?.name, page, still, isArmed, Boolean(current?.removing), Boolean(current)]);
    useHints(hints);
    const total = list.reduce((sum, entry) => sum + entry.size, 0);
    const played = list.filter((entry) => entry.ready.stage === "played").length;
    const hours = Math.round(list.reduce((sum, entry) => sum + secondsOf(entry), 0) / 3600);
    const summary = room.running ? t2("room.working") : joinFacts(rtl, [t2("browse.place", { at: formatNumber2(on + 1), count: formatNumber2(list.length) }), played ? t2("shelf.played", { count: formatNumber2(played) }) : "", hours ? t2("shelf.hours", { count: hours }) : "", formatBytes(total)]);
    const Sheet = sheet?.kind === "options" ? jsx(OptionsSheet, { title: sheet.entry.game.title, items: options(sheet.entry), onClose: closeSheet }) : sheet?.kind === "room" ? jsx(MakeRoomSheet, { onClose: closeSheet }) : sheet?.kind === "diagnosis" ? jsx(DiagnosisSheet, { title: sheet.entry.game.title, ...fixTarget(sheet.entry), onClose: closeSheet }) : sheet?.kind === "removeApp" ? jsx(RemoveSheet, { name: sheet.app.name, saved: sheet.saved, onClose: closeSheet, onChoose: (keep) => {
      const entry = sheet.entry;
      setSheet(null);
      removeEntry(entry, keep);
    } }) : null;
    return jsx(FocusScope, { autoFocus: true, onBack: back2, onAction, children: jsxs(View, { style: { flex: 1 }, children: [
      current ? jsx(EntryHero, { entry: current, armed: isArmed, notice, handlers }) : ready ? jsx(Empty, { notice, onBack, onManage: handlers.manage }) : null,
      current ? jsx(Heading, { group, groups: groups.join() === "games,apps" ? BOTH : groups[0] === "apps" ? APPS : GAMES, sort, handlers }) : null,
      current ? jsx(Text, { style: line(REGULAR, 22, colors.subtle, { position: "absolute", start: EDGE, top: at(752), width: 1920 - 2 * EDGE }), children: summary }) : null,
      current ? jsx(TileRow, { list, at: on, top: at(806), focusKey: ROW, up: firstButton(current) ?? void 0, keyOf, Face, onMove: move2, onPress: handlers.main, onFocus: () => handlers.focus(ROW) }, group) : null,
      jsx(AnimatePresence, { children: Sheet ? jsx(View, { style: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 50 }, children: Sheet }, sheet.kind) : null })
    ] }) });
  }

export { LibraryScreen };
