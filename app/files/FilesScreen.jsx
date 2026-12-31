// My PS5's Files, 1.0.2: the PS4 app's page. The drives and the kinds of file down the left, a red mark by each one shown;
// the files on one pane of glass; the drive's room at the right (StoragePanel.jsx). X installs a package, Square deletes
// (pressed twice).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FocusScope, ScrollView, Text, View, VirtualList } from '@ps5-react/core';
import { FileRow, HEIGHT } from './FileRow.jsx';
import { StoragePanel } from './StoragePanel.jsx';
import { KINDS, isPackage, totals } from './scan.js';
import { useFiles } from './useFiles.js';
import { Notice, Parts, at, turnPart } from '../downloads/Parts.jsx';
import { joinFacts } from '../downloads/format.js';
import { useLocale, useT } from '../i18n/index.js';
import { driveName } from '../state/downloads.js';
import { refreshDrives, useDrives } from '../state/drives.js';
import { useNavActions } from '../state/nav.jsx';
import { formatBytes } from '../state/size.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, GLASS, HAIRLINE, RED, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';
import { logical } from '../ui/scale.js';

  var ARM_MS2 = 4e3, ROWS = 9;
  var RAIL_HINTS = [HINT.select, HINT.back];
  var PACKAGE_HINTS = [{ button: "cross", label: "hints.install" }, { button: "square", label: "hints.delete" }, HINT.back];
  var FILE_HINTS = [{ button: "square", label: "hints.delete" }, HINT.back];
  var ARMED_HINTS = [{ button: "square", label: "hints.confirmDelete" }, HINT.back];
  var KIND_KEYS = ["all", ...KINDS.map((kind) => kind.key)];
  var fileKey = (path) => `files:${path}`;
  var keyOf = (file) => file.path;
  var LABEL = line(REGULAR, 26, colors.muted), HERE = line(SEMIBOLD, 26, colors.fg);

  var RailItem = memo(function RailItem2({ focusKey, up, label, current, onFocus, onPress }) {
    return jsxs(View, { focusKey, nextFocusUp: up, onFocus, onPress, style: ({ focused }) => ({ width: 268, height: 54, marginBottom: 8, justifyContent: "center", borderRadius: 10, paddingHorizontal: 20, backgroundColor: focused ? "#ffffff16" : "#00000000" }), children: [
      jsx(FocusRing, { round: "sm" }),
      current ? jsx(View, { style: { position: "absolute", start: 4, top: 13, width: 4, height: 28, borderRadius: 2, backgroundColor: RED } }) : null,
      jsx(Text, { style: current ? HERE : LABEL, children: label })
    ] });
  });
  var Rail = memo(function Rail2({ roots, root, kind, handlers }) {
    const t2 = useT();
    return jsxs(View, { style: { width: 268 }, children: [
      ...roots.map((path, index) => jsx(RailItem, { up: index ? void 0 : "nav:current", label: driveName(path), current: path === root, focusKey: `files-drive:${path}`, onFocus: handlers.rail, onPress: () => handlers.drive(path) }, path)),
      jsx(View, { style: { height: 1, marginTop: 14, marginBottom: 22, marginHorizontal: 20, backgroundColor: HAIRLINE } }),
      ...KIND_KEYS.map((key) => jsx(RailItem, { label: t2(`files.kind.${key}`), current: kind === key, focusKey: `files-kind:${key}`, onFocus: handlers.rail, onPress: () => handlers.kind(key) }, key))
    ] });
  });
  function Empty2() {
    const t2 = useT();
    return jsxs(View, { style: { paddingTop: 20, gap: 14 }, children: [
      jsx(Text, { style: line(SEMIBOLD, 30, colors.fg), children: t2("files.empty") }),
      jsx(Text, { style: { width: 800, fontFamily: REGULAR, fontSize: 26, lineHeight: 38, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail" }, children: t2("files.emptyDetail") })
    ] });
  }
  function FilesScreen({ onBack }) {
    const t2 = useT();
    const { rtl } = useLocale();
    const nav = useNavActions();
    const { focusLater } = nav;
    const drives = useDrives();
    const roots = drives.roots;
    const [drive, setDrive] = (0, useState)(roots[0]);
    const [kind, setKind] = (0, useState)("all");
    // 0.5.3: the first drive when the chosen one is gone (a USB drive unplugged while the page was open).
    const root2 = roots.includes(drive) ? drive : roots[0];
    const { files, ready, installing, install, remove, shadowMount } = useFiles(root2);
    const sums = (0, useMemo)(() => totals(files), [files]);
    const shown = (0, useMemo)(() => kind === "all" ? files : files.filter((file) => file.kind === kind), [files, kind]);
    // Free space from the cache; a change to the files (an install, a delete) asks for a fresh reading.
    (0, useEffect)(() => {
      if (ready) void refreshDrives();
    }, [root2, files]);
    // The file in focus is kept out of the page's state: a step down the list redraws two rows, and the hints when a
    // package follows a file (`on`: "package", "file" or null, the left column).
    const focused = (0, useRef)(null);
    const [on, setOn] = (0, useState)(null);
    const [armed, setArmed] = (0, useState)(null);
    const [notice, setNotice] = (0, useState)({ text: "", bad: false });
    (0, useEffect)(() => {
      if (!armed) return void 0;
      const timer = setTimeout(() => setArmed(null), ARM_MS2);
      return () => clearTimeout(timer);
    }, [armed]);
    const live = (0, useRef)(null);
    live.current = { install };
    const moves = (0, useRef)(0);
    const [handlers] = (0, useState)(() => ({
      focus: (file) => {
        focused.current = file;
        setOn(isPackage(file.name) ? "package" : "file");
        setArmed((path) => path === file.path ? path : null);
      },
      install: (file) => live.current.install(file),
      rail: () => {
        moves.current += 1;
        focused.current = null;
        setOn(null);
        setArmed(null);
      },
      drive: setDrive,
      kind: setKind
    }));
    // The page opens on its first file, once the drive is read, unless the player has already moved on.
    const opened = (0, useRef)(false);
    (0, useEffect)(() => {
      if (!ready || opened.current) return;
      opened.current = true;
      if (moves.current <= 1 && shown.length) focusLater(fileKey(shown[0].path));
    }, [ready]);
    const onAction = (action) => {
      if (turnPart(nav, "storage", action)) return true;
      const file = focused.current;
      if (action !== "square" || !file) return false;
      if (armed !== file.path) {
        setArmed(file.path);
        return true;
      }
      setArmed(null);
      const index = shown.findIndex((item) => item.path === file.path);
      const next = shown[index + 1] ?? shown[index - 1];
      remove(file).then((result) => {
        focusLater(next ? fileKey(next.path) : `files-kind:${kind}`);
        setNotice({ text: [t2("files.deleted", { name: file.game?.title ?? file.name }), result?.note].filter(Boolean).join(". "), bad: false });
      }, (error2) => setNotice({ text: /ShadowMount|download/i.test(error2.message) ? error2.message : t2("files.deleteFailed"), bad: true }));
      return true;
    };
    const back2 = () => {
      if (armed) setArmed(null);
      else onBack();
      return true;
    };
    useHints(!on ? RAIL_HINTS : armed ? ARMED_HINTS : on === "package" ? PACKAGE_HINTS : FILE_HINTS);
    const first = shown[0]?.path;
    const row = (0, useCallback)(({ item: file }) => jsx(FileRow, { file, first: file.path === first, focusKey: fileKey(file.path), armed: armed === file.path, installing: installing?.path === file.path ? installing : null, shadowMount, handlers }), [first, armed, installing, shadowMount]);
    const summary = sums.all.count ? t2("files.summary", { count: sums.all.count, size: formatBytes(sums.all.size) }) : "";
    return jsx(FocusScope, { autoFocus: true, onBack: back2, onAction, children: jsxs(View, { style: { flex: 1 }, children: [
      jsx(Parts, { on: "storage" }),
      jsx(Notice, notice),
      jsxs(View, { style: { position: "absolute", start: 0, top: at(186), width: 1920, flexDirection: "row", gap: 32, paddingHorizontal: EDGE }, children: [
        jsx(Rail, { roots, root: root2, kind, handlers }),
        jsx(View, { style: { width: 872 }, children: shown.length ? jsx(View, { style: { width: 872, height: Math.min(ROWS, shown.length) * HEIGHT, borderRadius: 16, backgroundColor: GLASS }, children: jsx(ScrollView, { style: { flex: 1 }, children: jsx(VirtualList, { data: shown, keyExtractor: keyOf, itemHeight: logical(HEIGHT), renderItem: row }) }) }, `${root2}:${kind}`) : ready ? jsx(Empty2, {}) : null }),
        jsx(StoragePanel, { name: joinFacts(rtl, [driveName(root2), summary]), usage: drives.usage[root2] ?? null, sums, kind, shadowMount })
      ] })
    ] }) });
  }

export { FilesScreen };
