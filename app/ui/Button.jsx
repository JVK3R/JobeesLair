// ../pub-game-store/native/ui/Button.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: Jobee'sLair buttons. Rounded (radius.md), flat fills: the primary is the theme's accent and
// brightens when focused; the secondary is a raised surface; the outline sits solid over any art; the ghost
// is text alone. A press eases the button in by 3 % and back. Focus draws the accent frame (FocusRing).
// MODIFIED (0.5.0 Pre Release 2): `tint` ({accent, hi, fg, fgHi}) fills a primary and draws the focus frame in another
// color (the Homebrew section's own).

import '../assets/Exo2.ttf';
import '../assets/Exo2-SemiBold.ttf';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { FocusRing } from './FocusRing.jsx';
import { Icon } from './Icon.jsx';
import { colors, radius } from './colors.js';
import { Text, motion, useIsFocused } from '@ps5-react/core';

  var BASE = { flexDirection: "row", flexShrink: 0, alignItems: "center", justifyContent: "center", gap: 12, borderRadius: radius.sm };
  var SIZE2 = { sm: { height: 48, paddingHorizontal: 20 }, md: { height: 60, paddingHorizontal: 28 }, lg: { height: 72, paddingHorizontal: 34 }, icon: { width: 60, height: 60 } };
  // The fills follow the theme's accent (colors.js): built again only when the accent changes.
  // 1.0.2: the PS4 app's buttons: the main one white with dark words, the others glass. Focus is the ring around it
  // (FocusRing.jsx), and a lighter glass.
  var boxes = () => ({
    primary: { backgroundColor: colors.fg },
    secondary: { backgroundColor: "#ffffff22" },
    outline: { backgroundColor: "#ffffff16" },
    ghost: null,
    focused: { primary: null, secondary: { backgroundColor: "#ffffff34" }, outline: { backgroundColor: "#ffffff2c" }, ghost: { backgroundColor: "#ffffff16" } }
  });
  var tinted = null;
  function looks() {
    if (!tinted || tinted.accent !== colors.accent || tinted.hi !== colors.accentHi) tinted = { accent: colors.accent, hi: colors.accentHi, box: boxes(colors.accent, colors.accentHi) };
    return tinted.box;
  }
  var TEXT = { fontFamily: "Exo2-SemiBold" };
  var TEXT_SIZE = { sm: { fontSize: 21, lineHeight: 30 }, md: { fontSize: 22, lineHeight: 30 }, lg: { fontSize: 24 }, icon: { fontSize: 21, lineHeight: 30 } };
  var press2 = { scale: 0.97 };
  var pressMotion = { type: "tween", duration: 0.12, ease: "easeOut" };
  var ink = (variant, focused, tint) => variant === "primary" ? tint ? focused ? tint.fgHi ?? tint.fg : tint.fg : colors.canvas : variant === "ghost" && !focused ? colors.muted : colors.fg;
  function Content({ variant, size, label, icon, iconFill, tint }) {
    const focused = useIsFocused();
    const color = ink(variant, focused, tint);
    return /* @__PURE__ */ (0, jsxs)(Fragment, { children: [
      icon && /* @__PURE__ */ (0, jsx)(Icon, { name: icon, size: size === "icon" ? 22 : 18, color, fill: iconFill ? color : "none" }),
      label && /* @__PURE__ */ (0, jsx)(Text, { style: [TEXT, TEXT_SIZE[size], { color }], children: label })
    ] });
  }
  function Button2({ variant = "secondary", size = "md", label, icon, iconFill, tint, children, onPress, style, ...rest2 }) {
    return /* @__PURE__ */ (0, jsxs)(
      motion.View,
      {
        ...rest2,
        onPress,
        whilePress: press2,
        transition: pressMotion,
        style: ({ focused }) => {
          const box = looks();
          const own = tint && variant === "primary" ? { backgroundColor: focused ? tint.hi : tint.accent } : null;
          return [BASE, SIZE2[size], box[variant], focused && box.focused[variant], own, style];
        },
        children: [
          /* @__PURE__ */ (0, jsx)(FocusRing, { color: tint?.hi }),
          children,
          /* @__PURE__ */ (0, jsx)(Content, { variant, size, label, icon, iconFill, tint })
        ]
      }
    );
  }

export { Button2 };
