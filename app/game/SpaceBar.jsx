// Jobee'sLair 1.0.2: the drive the game goes to, as the PS4 app draws it: what is used, then the game's own slice of what
// is free (red when it doesn't fit), how much it needs, and, with one drive only, how much is free (with more, the
// drive to save to says so: DownloadButton.jsx).

import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo } from 'react';
import { Text, View } from '@ps5-react/core';
import { useT } from '../i18n/index.js';
import { formatBytes } from '../state/size.js';
import { colors } from '../ui/colors.js';
import { GLASS, RED, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';

  var WIDTH = 448, HEIGHT = 12;
  var piece = (width, color) => jsx(View, { style: { width, height: HEIGHT, borderRadius: HEIGHT / 2, backgroundColor: color } });
  var SpaceBar = memo(function SpaceBar2({ drive, bytes, short, free }) {
    const t2 = useT();
    const total = drive?.total;
    const used = total ? Math.round(WIDTH * Math.max(0.03, Math.min(1, (total - drive.free) / total))) : 0;
    const slice = total ? Math.min(WIDTH - used - 2, Math.max(HEIGHT, Math.round(WIDTH * bytes / total))) : 0;
    return jsxs(Fragment, { children: [
      total ? jsxs(View, { style: { width: WIDTH, height: HEIGHT, flexDirection: "row", gap: 2, overflow: "hidden", borderRadius: HEIGHT / 2, backgroundColor: GLASS }, children: [
        piece(used, "#ffffff46"),
        slice > 0 ? piece(slice, short ? RED : colors.accentHi) : null
      ] }) : null,
      jsxs(View, { style: { width: WIDTH, flexDirection: "row", justifyContent: "space-between", gap: 12 }, children: [
        jsx(Text, { style: line(SEMIBOLD, 22, colors.fg), children: t2("download.status.needs", { size: formatBytes(bytes) }) }),
        free === null ? null : jsx(Text, { style: line(REGULAR, 22, colors.subtle), children: t2("download.free", { size: formatBytes(free) }) })
      ] })
    ] });
  }, (a, b) => a.bytes === b.bytes && a.short === b.short && a.free === b.free && a.drive?.free === b.drive?.free && a.drive?.total === b.drive?.total);

export { SpaceBar };
