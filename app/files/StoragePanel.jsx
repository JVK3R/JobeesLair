// The drive being looked at, on glass beside its files, 1.0.2 as on PS4: how much is free, a bar of what is used with
// Jobee'sLair's own files in ice at its end, what each kind of them takes, and whether ShadowMount is there to install them.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { KINDS } from './scan.js';
import { useT } from '../i18n/index.js';
import { formatBytes } from '../state/size.js';
import { colors } from '../ui/colors.js';
import { GLASS, GREEN, HAIRLINE, HEAVY, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';

  var WIDTH = 524, INNER = WIDTH - 88;
  var USED = "#f3f6fbbe";
  var dot = (color, extra) => jsx(View, { style: { width: 14, height: 14, borderRadius: 7, backgroundColor: color, ...extra } });
  function Kind({ color, label, size, lit }) {
    return jsxs(View, { style: { height: 42, flexDirection: "row", alignItems: "center", gap: 14 }, children: [
      dot(color),
      jsx(Text, { style: line(REGULAR, 24, lit ? colors.fg : colors.muted, { flex: 1 }), children: label }),
      jsx(Text, { style: line(SEMIBOLD, 24, colors.fg), children: size })
    ] });
  }
  /** `name`: the drive's; `usage`: { total, free } or null; `sums`: scan.js totals; `kind`: the kind being shown. */
  var StoragePanel = memo(function StoragePanel2({ name, usage, sums, kind, shadowMount }) {
    const t2 = useT();
    const kinds = KINDS.filter(({ key }) => sums[key].size > 0);
    const used = usage?.total ? usage.total - usage.free : 0;
    const share = (bytes) => usage?.total ? Math.min(INNER, Math.round(bytes / usage.total * INNER)) : 0;
    const all = share(used), own = Math.min(all, sums.all.size ? Math.max(6, share(sums.all.size)) : 0);
    return jsxs(View, { style: { width: WIDTH, alignSelf: "flex-start", borderRadius: 16, backgroundColor: GLASS, paddingHorizontal: 44, paddingVertical: 36 }, children: [
      jsx(Text, { style: line(SEMIBOLD, 22, colors.subtle), children: name }),
      usage?.total ? jsx(Text, { style: line(HEAVY, 52, colors.fg, { marginTop: 8, letterSpacing: -1 }), children: t2("download.free", { size: formatBytes(usage.free) }) }) : null,
      usage?.total ? jsx(Text, { style: line(REGULAR, 24, colors.muted, { marginTop: 4 }), children: t2("downloads.panel.used", { used: formatBytes(used), total: formatBytes(usage.total) }) }) : null,
      usage?.total ? jsxs(View, { style: { width: INNER, height: 12, marginTop: 26, borderRadius: 6, backgroundColor: HAIRLINE }, children: [
        jsx(View, { style: { position: "absolute", start: 0, top: 0, width: all, height: 12, borderRadius: 6, backgroundColor: USED } }),
        own ? jsx(View, { style: { position: "absolute", start: all - own, top: 0, width: own, height: 12, borderRadius: Math.min(6, own / 2), backgroundColor: colors.accentHi } }) : null
      ] }) : null,
      jsxs(View, { style: { marginTop: 24, marginBottom: 24 }, children: [
        ...kinds.map(({ key }) => jsx(Kind, { color: colors.accentHi, label: t2(`files.kind.${key}`), size: formatBytes(sums[key].size), lit: kind === key }, key)),
        usage?.total ? jsx(Kind, { color: USED, label: t2("files.otherData"), size: formatBytes(Math.max(0, used - sums.all.size)) }, "rest") : null
      ] }),
      jsx(View, { style: { height: 1, backgroundColor: HAIRLINE } }),
      jsxs(View, { style: { marginTop: 24, flexDirection: "row", gap: 14 }, children: [
        dot(shadowMount ? GREEN : "#00000000", { marginTop: 8, borderWidth: shadowMount ? 0 : 2, borderColor: colors.subtle }),
        jsxs(View, { style: { flex: 1, gap: 4 }, children: [
          jsx(Text, { style: line(REGULAR, 22, colors.muted), children: t2(shadowMount ? "files.shadowMountOn" : "files.shadowMountOff") }),
          shadowMount ? null : jsx(Text, { style: { fontFamily: REGULAR, fontSize: 21, lineHeight: 30, color: colors.subtle, numberOfLines: 3, ellipsizeMode: "tail" }, children: t2("shadowMount.offAction") })
        ] })
      ] })
    ] });
  });

export { StoragePanel };
