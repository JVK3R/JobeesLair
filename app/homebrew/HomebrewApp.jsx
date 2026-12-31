// One app's page in the Homebrew section. Every file installs from the author's own release.
// 1.0.2: laid out as the PS4 app's game page: the picture at the left with the main button under it (install, its
// progress, update, run) and what pressing it does; at the right, which scrolls, the name, the facts, the other buttons
// (another file, the helper, remove, its repository), its pictures, its README's opening, what its newest release
// changed, what to know first, the details and the files.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, FocusScope, Image, Linking, Platform, ScrollView, Text, View } from '@ps5-react/core';
import { ShotViewer } from '../game/ShotViewer.jsx';
import { splitBytes } from '../i18n/fit.js';
import { formatNumber2 } from '../i18n/core.js';
import { LATIN_IN_RTL, latin, useLocale, useT } from '../i18n/index.js';
import { roleOf } from '../state/homebrew-index.js';
import { homebrew, useHomebrewStatus } from '../state/homebrew-store.js';
import { useNavActions } from '../state/nav.jsx';
import { formatBytes } from '../state/size.js';
import { Button2 } from '../ui/Button.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { LongText } from '../ui/LongText.jsx';
import { ProgressBar } from '../ui/ProgressBar.jsx';
import { SideSheet } from '../ui/SideSheet.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, GLASS, GLASS_STRONG, HAIRLINE, REGULAR, SEMIBOLD, Title, line } from '../ui/joui.jsx';
import { lightRoom } from '../ui/room.js';
import { logical } from '../ui/scale.js';
import { PROBLEM, Tags, factsOf } from './AppHero.jsx';
import { HomebrewArt } from './HomebrewArt.jsx';
import { RemoveSheet } from './RemoveSheet.jsx';
import { SEP, categoryOf, lightOf, taskWords, whenOf } from './words.js';

var PICTURE = 448, GAP = 72, RIGHT = 1920 - 2 * EDGE - PICTURE - GAP, TOP = 18;
// Room round the scrolled column for the frame of what is in focus.
var BLEED = 24;
var GOOD = "#86efac";
var SAID = { fontFamily: REGULAR, fontSize: 22, lineHeight: 32 };
var BODY = { fontFamily: REGULAR, fontSize: 24, lineHeight: 37 };
var HEADING = line(SEMIBOLD, 30, colors.fg);

// What the app's file does once installed, in one line: the reason to read before installing.
var whatItDoes = (t2, file) => t2(`homebrew.does.${roleOf(file)}`);
// Removes an app and says how it went, once it has: 0.5.2, with where what it saved was kept, if it was.
function removeApp(store, app, record, keep, t2, onMessage) {
  let done;
  try {
    done = store.remove(app.id, { keep });
  } catch (error) {
    onMessage({ bad: true, text: error.message });
    return;
  }
  void Promise.resolve(done).then(
    (kept) => onMessage({ text: kept ? t2("homebrew.removedKept", { name: app.name, path: kept }) : t2(record.run ? "homebrew.removedPayload" : "homebrew.removedApp", { name: app.name }) }),
    (error) => onMessage({ bad: true, text: error.message })
  );
}
// Runs `work`; what it throws is said on the page.
function attempt(work, onMessage) {
  try {
    return work();
  } catch (error) {
    onMessage({ bad: true, text: error.message });
    return null;
  }
}
function installFile(app, name, onMessage) {
  attempt(() => {
    homebrew().install(app.id, name);
    onMessage(null);
  }, onMessage);
}
function run(app, t2, onMessage) {
  attempt(() => {
    const result = homebrew().run(app.id);
    onMessage(result.ok ? { text: t2("homebrew.ran", { name: app.name }) } : { bad: true, text: result.error });
  }, onMessage);
}

// ---- The left: the picture, the one main button, and what it did or will do ------------------------------------------
// The install, progress, update, run and reinstall buttons share one key: the button the player just pressed is updated
// in place. A new key would unmount it, and focus would jump to the nearest thing.
function mainButton(app, status, t2, onMessage) {
  if (status.task) return { label: taskWords(t2, status.task), icon: "download", onPress: () => {} };
  if (status.update) return { label: t2("homebrew.updateTo", { version: app.release.tag }), icon: "restart", onPress: () => installFile(app, app.files.some((file) => file.name === status.record?.file) ? status.record.file : void 0, onMessage) };
  if (!status.installed) return { label: t2(status.failed ? "homebrew.retry" : "homebrew.install"), icon: status.failed ? "restart" : "download", onPress: () => installFile(app, void 0, onMessage) };
  if (status.record?.run) return { label: t2("homebrew.run"), icon: "play", iconFill: true, onPress: () => run(app, t2, onMessage) };
  return { variant: "secondary", label: t2("homebrew.reinstall"), icon: "restart", onPress: () => installFile(app, status.record?.file, onMessage) };
}
function Main({ app, status, message, onMessage }) {
  const t2 = useT();
  const { task } = status;
  const file = status.record && app.files.find((one) => one.name === status.record.file) || app.files[0];
  const said = message ? { text: message.text, color: message.bad ? PROBLEM : GOOD } : !task && status.failed ? { text: t2("homebrew.failed", { error: status.failed }), color: PROBLEM } : { text: whatItDoes(t2, file), color: colors.subtle };
  return jsxs(View, { style: { width: PICTURE, paddingTop: TOP }, children: [
    jsxs(View, { style: { width: PICTURE, height: PICTURE }, children: [
      jsx(HomebrewArt, { app, size: PICTURE, round: 16 }),
      jsx(View, { style: { position: "absolute", left: 0, top: 0, width: PICTURE, height: PICTURE, borderRadius: 16, borderWidth: 1, borderColor: "#ffffff2e" } })
    ] }),
    jsxs(View, { style: { marginTop: 32, gap: 20 }, children: [
      jsx(Button2, { focusKey: "hb:install", variant: "primary", size: "lg", style: { width: PICTURE }, ...mainButton(app, status, t2, onMessage) }, "main"),
      task?.total ? jsx(ProgressBar, { fraction: Math.min(1, task.written / task.total), width: logical(PICTURE), active: task.phase !== "waiting" }, "progress") : null,
      task ? jsx(Button2, { focusKey: "hb:cancel", variant: "outline", style: { width: PICTURE }, label: t2("homebrew.cancel"), icon: "x", onPress: () => homebrew().cancel(app.id) }, "cancel") : null
    ] }),
    jsx(Text, { style: line(SEMIBOLD, 22, colors.muted, { marginTop: 20, width: PICTURE, ellipsizeMode: "middle" }), children: file.name }),
    jsx(LongText, { style: [SAID, { marginTop: 4, width: PICTURE, color: said.color }], box: { width: PICTURE }, children: said.text })
  ] });
}

// ---- The right: the other buttons ------------------------------------------------------------------------------------
function Actions({ app, status, onFiles, onMessage, onRemove }) {
  const t2 = useT();
  const store = homebrew();
  const { task, record } = status;
  // The helper (an emulator's payload) runs only once ShadowMount has the app mounted: asked every few seconds.
  const hasHelper = Boolean(record?.helper);
  const [ready, setReady] = useState(null);
  useEffect(() => {
    if (!hasHelper) return void 0;
    let live = true;
    const check = () => store.helperReady(app.id, { quick: true }).then((answer) => live && setReady(answer), () => {});
    check();
    const timer = setInterval(check, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [app.id, hasHelper]);
  const runHelper = async () => {
    try {
      const result = await store.runHelper(app.id);
      if (result.ok) onMessage({ text: t2("homebrew.helperRan", { name: app.name }) });
      else if (result.reason === "notMounted") onMessage({ bad: true, text: t2("homebrew.helperNotMounted", { name: app.name }) });
      else if (result.reason === "unknown") onMessage({ bad: true, text: t2("homebrew.helperUnknown", { name: app.name }) });
      else onMessage({ bad: true, text: result.error });
    } catch (error) {
      onMessage({ bad: true, text: error.message });
    }
  };
  const button = (key, label, icon, onPress, more) => jsx(Button2, { focusKey: `hb:${key}`, variant: "outline", label, icon, onPress, ...more }, key);
  const buttons = task ? [] : [
    status.update && record?.run ? button("run", t2("homebrew.run"), "play", () => run(app, t2, onMessage), { iconFill: true }) : null,
    app.files.length > 1 ? button("files", t2("homebrew.otherFiles", { count: app.files.length }), "list", onFiles) : null,
    hasHelper ? button("helper", t2("homebrew.runHelper"), "play", runHelper, { iconFill: true, variant: ready?.ok ? "secondary" : "outline" }) : null,
    hasHelper ? button("helper-off", t2("homebrew.removeHelper"), "trash", () => attempt(() => {
      store.removeHelper(app.id);
      onMessage({ text: t2("homebrew.helperRemoved") });
    }, onMessage)) : null,
    // Remove helper takes the helper off the console; this fetches it again (the app itself is not touched).
    status.installed && !hasHelper && app.with?.length ? button("helper", t2("homebrew.installHelper"), "download", () => attempt(() => store.installHelper(app.id), onMessage)) : null,
    // 0.5.2: an app that saved things in its own folder asks first whether to keep them (RemoveSheet).
    record ? button("remove", t2("homebrew.remove"), "trash", () => {
      let saved = null;
      try {
        saved = store.savedData(app.id);
      } catch {
      }
      if (saved) onRemove(saved);
      else removeApp(store, app, record, false, t2, onMessage);
    }) : null
  ];
  if (Platform.OS === "ps5") buttons.push(button("github", t2("homebrew.github"), "external", () => {
    try {
      Linking.openURL(`https://github.com/${app.repo}`);
    } catch {
    }
  }));
  const shown = buttons.filter(Boolean);
  return jsxs(View, { style: { gap: 16 }, children: [
    shown.length ? jsx(View, { style: { marginTop: 30, flexDirection: "row", flexWrap: "wrap", gap: 18 }, children: shown }) : null,
    !task && hasHelper ? jsx(LongText, { style: [SAID, { width: RIGHT, color: ready?.ok ? GOOD : colors.subtle }], children: ready?.ok === false && ready.reason === "notMounted" ? t2("homebrew.helperNotMounted", { name: app.name }) : record.helperRunAt ? t2("homebrew.helperLast", { when: whenOf(t2, record.helperRunAt), name: app.name }) : t2("homebrew.helperNever", { name: app.name }) }) : null
  ] });
}

// ---- The right: what there is to read --------------------------------------------------------------------------------
var PAD = 14, BLOCK = { width: RIGHT + 2 * PAD, marginHorizontal: -PAD, marginVertical: -PAD, padding: PAD, borderRadius: 10 };
// A block a direction moves to, so the page scrolls through it. Pressing it does nothing.
function Block({ focusKey, children }) {
  return jsxs(View, { focusKey, onPress: () => {}, style: BLOCK, children: [
    jsx(FocusRing, { round: "md" }),
    children
  ] });
}
// What a heading is over comes into view with it.
var Section = ({ title, children }) => jsxs(View, { scrollAnchor: true, style: { gap: 18 }, children: [jsx(Text, { style: HEADING, children: title }), children] });
var LINES = 12, LETTERS = 100;
var linesOf = (text) => text.split("\n").reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / LETTERS)), 0);
// A long text in blocks of about LINES lines: one taller than the screen would have its middle passed over.
function blocksOf(text) {
  const blocks = [];
  let block = [], lines = 0;
  const close = () => {
    if (block.length) blocks.push(block);
    block = [];
    lines = 0;
  };
  for (const paragraph of text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean).slice(0, 16)) {
    const parts = linesOf(paragraph) > LINES ? paragraph.split("\n") : [paragraph];
    for (const part of parts) {
      const tall = linesOf(part);
      if (lines && lines + tall > LINES) close();
      block.push(...splitBytes(part));
      lines += tall + 0.4;
    }
  }
  close();
  return blocks;
}
var Paragraphs = memo(function Paragraphs2({ title, text, focusKey }) {
  // 0.5.3: an app's README and release notes are its maker's words (English, mostly): left to right even in a
  // right-to-left language, as a game's About is, or their punctuation lands at the wrong end of each line.
  const { rtl } = useLocale();
  const blocks = useMemo(() => blocksOf(text), [text]);
  const [first, ...rest] = blocks.map((block, at) => jsx(Block, { focusKey: at ? `${focusKey}:${at}` : focusKey, children: jsx(View, { style: { gap: 10 }, children: block.map((p, i) => jsx(Text, { style: [BODY, { width: RIGHT, color: colors.muted }, rtl ? LATIN_IN_RTL : null], children: p }, i)) }) }, at));
  return jsxs(View, { style: { gap: 2 * PAD + 6 }, children: [jsx(Section, { title, children: first }, "first"), ...rest] });
});
var SHOT = { width: 290, height: 163, borderRadius: 10 };
// Its banner and screenshots; one opens them all, whole.
function Shots({ shots, onOpen }) {
  return jsx(View, { style: { flexDirection: "row", gap: 16 }, children: shots.map((shot, i) => jsxs(View, { focusKey: `game:shot:${i}`, onPress: () => onOpen(i), style: SHOT, children: [
    jsx(Image, { source: { uri: shot.url }, resizeMode: "cover", style: [SHOT, { backgroundColor: GLASS }] }),
    jsx(FocusRing, { round: "md" })
  ] }, shot.url)) });
}
function Facts({ app, status }) {
  const t2 = useT();
  const rows = [
    app.worksOn ? [t2("homebrew.facts.worksOn"), app.worksOn.join(" \u2013 ")] : null,
    [t2("homebrew.facts.repository"), app.repo],
    [t2("homebrew.facts.license"), app.license || t2("homebrew.noLicense")],
    [t2("homebrew.facts.release"), app.release.title || app.release.tag],
    app.release.date ? [t2("homebrew.facts.released"), whenOf(t2, app.release.date)] : null,
    [t2("homebrew.facts.downloads"), formatNumber2(app.release.downloads)],
    [t2("homebrew.facts.stars"), formatNumber2(app.stars)],
    status.record?.paths?.[0] ? [t2("homebrew.facts.installedTo"), status.record.paths[0]] : null
  ].filter(Boolean);
  return jsx(Section, { title: t2("homebrew.facts"), children: jsx(Block, { focusKey: "hb:facts", children: jsx(View, { style: { flexDirection: "row", flexWrap: "wrap", columnGap: 24, rowGap: 18 }, children: rows.map(([name, value]) => jsxs(View, { style: { width: (RIGHT - 24) / 2 }, children: [
      jsx(Text, { style: line(REGULAR, 22, colors.subtle), children: name }),
      jsx(Text, { style: line(SEMIBOLD, 24, colors.fg, { ellipsizeMode: "middle" }), children: value })
    ] }, name)) }) }) });
}
// The release's files as the PS4 app lists a game's: name, what it is, size.
function Files({ app }) {
  const t2 = useT();
  return jsx(Section, { title: t2("homebrew.files"), children: jsx(Block, { focusKey: "hb:files-list", children: jsx(View, { children: app.files.map((file) => jsxs(View, { style: { height: 58, flexDirection: "row", alignItems: "center", gap: 24, borderBottomWidth: 1, borderColor: HAIRLINE }, children: [
      jsx(Text, { style: line(SEMIBOLD, 24, colors.fg, { flex: 1, ellipsizeMode: "middle" }), children: file.name }),
      jsx(Text, { style: line(REGULAR, 22, colors.subtle, { width: 200 }), children: t2(`homebrew.kind.${roleOf(file)}`) }),
      jsx(Text, { style: line(REGULAR, 22, colors.muted, { width: 140, textAlign: "end" }), children: file.size ? formatBytes(file.size) : "" })
    ] }, file.name)) }) }) });
}
function FilesSheet({ app, status, onClose, onPick }) {
  const t2 = useT();
  return jsx(SideSheet, { title: t2("homebrew.chooseFile"), subtitle: t2("homebrew.chooseFileDetail"), onClose, children: app.files.map((file, i) => jsxs(View, { focusKey: `hb:file:${i}`, onPress: () => onPick(file.name), style: ({ focused }) => ({ marginTop: i ? 0 : 8, marginBottom: 14, marginHorizontal: 8, borderRadius: 10, backgroundColor: focused ? GLASS_STRONG : GLASS, paddingHorizontal: 24, paddingVertical: 18, gap: 4 }), children: [
    jsx(FocusRing, {}),
    jsx(Text, { style: line(SEMIBOLD, 24, colors.fg, { ellipsizeMode: "middle" }), children: file.name }),
    jsx(Text, { style: line(REGULAR, 22, colors.subtle), children: [t2(`homebrew.kind.${roleOf(file)}`), file.size ? formatBytes(file.size) : null, i === 0 ? t2("homebrew.recommended") : null, status.record?.file === file.name ? t2("homebrew.badge.installed") : null].filter(Boolean).join(SEP) })
  ] }, file.name)) });
}

function HomebrewApp({ id, onBack }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const app = homebrew().app(id);
  const status = useHomebrewStatus(id);
  const { focusLater } = useNavActions();
  const [sheet, setSheet] = useState(false);
  // 0.5.2: what the app saved, while "Remove {name}?" asks whether to keep it.
  const [removing, setRemoving] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    if (!message) return void 0;
    const timer = setTimeout(() => setMessage(null), 9e3);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (app) lightRoom(lightOf(app));
  }, [app]);
  // Its banner first (what the picture at the left is when it has no icon), then its screenshots.
  const shots = useMemo(() => app ? [...new Set([app.hero, ...app.shots])].filter(Boolean).slice(0, 4).map((url) => ({ url, thumb: url })) : [], [app]);
  if (!app) return jsx(Text, { style: line(SEMIBOLD, 30, colors.muted, { marginTop: 132, marginHorizontal: EDGE }), children: t2("homebrew.gone") });
  return jsx(FocusScope, { trap: true, autoFocus: true, onBack: () => {
    onBack();
    return true;
  }, children: jsxs(View, { style: { position: "relative", flex: 1 }, children: [
    jsxs(View, { style: { flex: 1, flexDirection: "row", gap: GAP - BLEED, paddingHorizontal: EDGE }, children: [
      jsx(Main, { app, status, message, onMessage: setMessage }),
      jsxs(ScrollView, { style: { width: RIGHT + 2 * BLEED, height: "100%", paddingHorizontal: BLEED, paddingBottom: 40, gap: 44 }, children: [
        jsxs(View, { scrollAnchor: true, style: { width: RIGHT, paddingTop: TOP + 10 }, children: [
          jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: latin(rtl, [categoryOf(t2, homebrew().index, app), app.author].filter(Boolean).join(SEP)) }),
          jsx(View, { style: { height: 112 }, children: jsx(Title, { width: RIGHT, children: latin(rtl, app.name) }) }),
          jsx(Text, { style: line(REGULAR, 30, colors.muted, { width: RIGHT }), children: factsOf(t2, app) }),
          jsx(Tags, { app, problem: false }),
          jsx(Actions, { app, status, onFiles: () => setSheet(true), onMessage: setMessage, onRemove: setRemoving })
        ] }),
        shots.length ? jsx(Shots, { shots, onOpen: setViewing }) : null,
        app.description || app.about ? jsx(Paragraphs, { focusKey: "hb:about", title: t2("homebrew.about"), text: [app.description, app.about].filter(Boolean).join("\n\n") }) : null,
        app.note ? jsx(Paragraphs, { focusKey: "hb:note", title: t2("homebrew.note"), text: app.note }) : null,
        app.release.notes ? jsx(Paragraphs, { focusKey: "hb:notes", title: t2("homebrew.whatsNew", { version: app.release.tag }), text: app.release.notes }) : null,
        jsx(Facts, { app, status }),
        jsx(Files, { app })
      ] })
    ] }),
    viewing === null ? null : jsx(ShotViewer, { shots, start: viewing, onClose: (index) => {
      setViewing(null);
      focusLater(`game:shot:${index}`);
    } }),
    // 0.5.1: inside an AnimatePresence, so the sheet's exit (SideSheet) plays as it closes.
    jsx(AnimatePresence, { children: sheet ? jsx(FilesSheet, { app, status, onClose: () => {
      setSheet(false);
      focusLater("hb:files");
    }, onPick: (name) => {
      setSheet(false);
      installFile(app, name, setMessage);
      focusLater("hb:install");
    } }, "files") : null }),
    jsx(AnimatePresence, { children: removing ? jsx(RemoveSheet, { name: app.name, saved: removing, onClose: () => {
      setRemoving(null);
      focusLater("hb:remove");
    }, onChoose: (keep) => {
      const record = status.record;
      setRemoving(null);
      if (record) removeApp(homebrew(), app, record, keep, t2, setMessage);
      focusLater("hb:install");
    } }, "remove") : null })
  ] }) });
}

export { HomebrewApp };
