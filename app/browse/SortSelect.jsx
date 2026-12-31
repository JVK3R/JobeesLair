// ../pub-game-store/native/browse/SortSelect.jsx
// reconstructed from the esbuild bundle in eboot.bin

import '../assets/Exo2.ttf';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo, useState } from 'react';
import { SPAN_MAX, fitBytes } from '../i18n/fit.js';
import { useLocale, useT } from '../i18n/index.js';
import { SORTS, sortLabel } from '../state/catalog.js';
import { useStoreActions, useStoreState } from '../state/store.jsx';
import { FocusRing } from '../ui/FocusRing.jsx';
import { Icon } from '../ui/Icon.jsx';
import { Menu, MenuItem } from '../ui/Menu.jsx';
import { colors, radius } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, SEMIBOLD, line } from '../ui/joui.jsx';
import { Text, View, motion, useIsFocused } from '@ps5-react/core';

  function Trigger({ sort, open }) {
    const t2 = useT();
    const focused = useIsFocused();
    return /* @__PURE__ */ (0, jsxs)(Fragment, { children: [
      /* @__PURE__ */ (0, jsx)(FocusRing, { round: "md" }),
      /* @__PURE__ */ (0, jsxs)(Text, { focused, style: [line(SEMIBOLD, 22, colors.muted), focused ? { color: colors.fg } : null], children: [
        fitBytes(t2("sort.label"), SPAN_MAX),
        /* @__PURE__ */ (0, jsx)(Text, { style: { color: colors.fg }, children: fitBytes(`  ${sortLabel(sort)}`, SPAN_MAX) })
      ] }),
      /* @__PURE__ */ (0, jsx)(
        motion.View,
        {
          initial: false,
          animate: { rotate: open ? 180 : 0 },
          transition: { type: "tween", duration: 0.2, ease: "easeOut" },
          children: /* @__PURE__ */ (0, jsx)(Icon, { name: "chevronDown", color: focused ? colors.fg : colors.muted })
        }
      )
    ] });
  }
  // `focusKey`: the browse page's is "catalog:sort", which the header's Top and New pills focus; the search page's
  // has its own, or a key that is on two pages at once would take the pills' focus into a page about to close.
  var SortSelect = (0, memo)(function SortSelect2({ focusKey = "catalog:sort" }) {
    const { rtl } = useLocale();
    const { sort } = useStoreState();
    const { setSort } = useStoreActions();
    const [open, setOpen] = (0, useState)(false);
    return /* @__PURE__ */ (0, jsxs)(View, { style: { position: "relative", zIndex: 10 }, children: [
      /* @__PURE__ */ (0, jsx)(View, { focusKey, selected: open, onPress: () => setOpen((value) => !value), style: (_state) => [
        { height: 60, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.md, backgroundColor: GLASS },
        rtl ? { paddingRight: 24, paddingLeft: 18 } : { paddingLeft: 24, paddingRight: 18 },
        open ? { backgroundColor: GLASS_STRONG } : null,
        _state.focused ? { backgroundColor: GLASS_STRONG } : null
      ], children: /* @__PURE__ */ (0, jsx)(Trigger, { sort, open }) }),
      /* @__PURE__ */ (0, jsx)(Menu, { open, onClose: () => setOpen(false), align: "left", rows: SORTS.length, children: SORTS.map(
        (option) => /* @__PURE__ */ (0, jsx)(
          MenuItem,
          {
            label: sortLabel(option.id),
            checked: sort === option.id,
            onSelect: () => setSort(option.id)
          },
          option.id
        )
      ) })
    ] });
  });

export { SortSelect };
