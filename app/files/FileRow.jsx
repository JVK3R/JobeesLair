// One file or folder of the Files list, 1.0.2 as the PS4 app's: its game's picture (or what kind of file it is), its name,
// what it is and where it stands, and its size.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View, useIsFocused } from '@ps5-react/core';
import { KINDS, isPackage } from './scan.js';
import { formatPercent2 } from '../i18n/core.js';
import { fitBytes } from '../i18n/fit.js';
import { useT } from '../i18n/index.js';
import { formatBytes } from '../state/size.js';
import { Cover } from '../ui/Cover.jsx';
import { FocusInset } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { ProgressBar } from '../ui/ProgressBar.jsx';
import { colors } from '../ui/colors.js';
import { GLASS_STRONG, HAIRLINE, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';

  var HEIGHT = 90;
  var THUMB = { width: 60, height: 60, borderRadius: 10 };
  var NAME = line(SEMIBOLD, 26, colors.fg), DETAIL = line(REGULAR, 21, colors.subtle), WARN = line(REGULAR, 21, "#ff6b72"), SIZE = line(SEMIBOLD, 24, colors.muted);
  var ICON_OF = Object.fromEntries(KINDS.map((kind) => [kind.key, kind.icon]));
  function typeOf2(file) {
    if (file.backport) return "files.type.backport";
    if (isPackage(file.name)) return "files.type.package";
    if (file.kind === "images") return "files.type.image";
    if (file.kind === "archives") return "files.type.archive";
    return file.isDirectory ? "files.type.folder" : "files.type.file";
  }
  function detail(t2, file, shadowMount) {
    const parts = file.game ? [file.name, t2(typeOf2(file))] : [t2(typeOf2(file))];
    if (file.platform) parts.push(file.platform.toUpperCase());
    if (file.titleId) parts.push(file.titleId);
    if (file.installed) parts.push(t2("files.installed"));
    else if (file.kind === "images") parts.push(t2(shadowMount ? "files.byShadowMount" : "files.waitingShadowMount"));
    else if (isPackage(file.name)) parts.push(t2("files.notInstalled"));
    return parts.join(" \u00b7 ");
  }
  function Thumb({ file }) {
    if (file.game?.art?.cover) return jsx(Cover, { game: file.game, label: false, style: THUMB });
    return jsx(View, { style: [THUMB, { alignItems: "center", justifyContent: "center", backgroundColor: GLASS_STRONG }], children: jsx(Icon, { name: ICON_OF[file.kind], size: 18, color: colors.muted }) });
  }
  function Says({ file, armed, installing, shadowMount }) {
    const t2 = useT();
    if (armed) return jsx(Text, { style: WARN, children: t2("files.confirmDelete", { size: formatBytes(file.size) }) });
    if (installing?.error) return jsx(Text, { style: WARN, children: t2("files.installFailed") });
    if (installing?.done) return jsx(Text, { style: DETAIL, children: t2("files.installDone") });
    if (!installing) return jsx(Text, { style: DETAIL, children: fitBytes(detail(t2, file, shadowMount)) });
    return jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 18 }, children: [
      jsx(ProgressBar, { fraction: installing.fraction, width: 240, active: true }),
      jsx(Text, { style: DETAIL, children: t2("files.installing", { percent: formatPercent2(Math.round(installing.fraction * 100)) }) })
    ] });
  }
  var Focus = () => useIsFocused() ? jsx(FocusInset, { radius: 14 }) : null;
  /** `handlers`: one object for the page's life, { focus(file), install(file) }. */
  var FileRow = memo(function FileRow2({ file, first, armed, installing, shadowMount, focusKey, handlers }) {
    return jsxs(View, { focusKey, nextFocusUp: first ? "nav:current" : void 0, onPress: isPackage(file.name) ? () => handlers.install(file) : void 0, onFocus: () => handlers.focus(file), style: ({ focused }) => ({ width: 872, height: HEIGHT, flexDirection: "row", alignItems: "center", gap: 24, borderRadius: 14, paddingStart: 24, paddingEnd: 36, backgroundColor: focused ? "#ffffff14" : "#00000000" }), children: [
      first ? null : jsx(View, { style: { position: "absolute", start: 36, end: 24, top: 0, height: 1, backgroundColor: HAIRLINE } }),
      jsx(Focus, {}),
      jsx(Thumb, { file }),
      jsxs(View, { style: { flex: 1, gap: 2 }, children: [
        jsx(Text, { style: NAME, children: file.game?.title ?? file.name }),
        jsx(Says, { file, armed, installing, shadowMount })
      ] }),
      jsx(Text, { style: [SIZE, { flexShrink: 0 }], children: formatBytes(file.size) })
    ] });
  });

export { FileRow, HEIGHT };
