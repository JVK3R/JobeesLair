// Jobee'sLair 1.0.2: the smaller things to press under the main button, one a line on glass: where it saves, Make Room,
// the file link, the queue and More options. (The sources that were offered here are the page's own list: Copies.jsx.)

import { jsx, jsxs } from 'react/jsx-runtime';
import { Text, View } from '@ps5-react/core';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { colors, radius } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, SEMIBOLD, line } from '../ui/joui.jsx';

  var box = ({ focused }) => ({ height: 52, width: 448, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.md, backgroundColor: focused ? GLASS_STRONG : GLASS, paddingHorizontal: 20 });
  // `more`: a press opens or changes something (the chevron).
  function TextAction({ focusKey, nextFocusDown, onPress, text, more = false }) {
    return jsxs(View, { focusKey, nextFocusDown, onPress, style: box, children: [
      jsx(FocusRing, {}),
      jsx(Text, { style: line(SEMIBOLD, 22, colors.fg, { flex: 1 }), children: text }),
      more ? jsx(Icon, { name: "chevronRight", size: 14, color: colors.muted }) : null
    ] });
  }

export { TextAction };
