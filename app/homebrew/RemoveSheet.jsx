// "Remove {name}?" (0.5.2): asked before an app that saved things in its own folder is removed (state/homebrew.js
// savedData): keep them, to come back when it is installed again, or delete them with it. The Homebrew page's
// Remove and the Library's delete both ask here. `saved` is savedData's answer; `onChoose(keep)`.

import { jsx, jsxs } from 'react/jsx-runtime';
import { useT } from '../i18n/index.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { LongText } from '../ui/LongText.jsx';
import { SideSheet } from '../ui/SideSheet.jsx';
import { colors } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';
import { Text, View } from '@ps5-react/core';

  var DELETE = "#ff9aa0";
  function Choice({ focusKey, autoFocus, icon, label, detail, tone = colors.fg, onPress }) {
    return jsxs(View, { focusKey, autoFocus, onPress, style: ({ focused }) => ({ marginTop: autoFocus ? 8 : 0, marginBottom: 14, marginHorizontal: 8, borderRadius: 10, backgroundColor: focused ? GLASS_STRONG : GLASS, paddingHorizontal: 24, paddingVertical: 20, gap: 8 }), children: [
      jsx(FocusRing, {}),
      jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 14 }, children: [
        jsx(Icon, { name: icon, size: 18, color: tone }),
        jsx(Text, { style: line(SEMIBOLD, 26, tone), children: label })
      ] }),
      jsx(LongText, { style: { width: 660, fontFamily: REGULAR, fontSize: 22, lineHeight: 32, color: colors.muted }, children: detail })
    ] });
  }
  function RemoveSheet({ name, saved, onClose, onChoose }) {
    const t2 = useT();
    return jsx(SideSheet, { title: t2("homebrew.removeTitle", { name }), subtitle: t2("homebrew.removeAsk", { name }), onClose, children: [
      jsx(Choice, { focusKey: "hb:remove:keep", autoFocus: true, icon: "folder", label: t2("homebrew.keepSaved"), detail: t2(saved.whole ? "homebrew.keepFolderDetail" : "homebrew.keepSavedDetail", { name, path: saved.keptAt }), onPress: () => onChoose(true) }, "keep"),
      jsx(Choice, { focusKey: "hb:remove:all", icon: "trash", tone: DELETE, label: t2("homebrew.deleteAll"), detail: t2("homebrew.deleteAllDetail", { name }), onPress: () => onChoose(false) }, "all")
    ] });
  }

export { RemoveSheet };
