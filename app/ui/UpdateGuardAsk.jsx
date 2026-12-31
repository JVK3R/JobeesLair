// 1.0.2: the system update guard's question (state/update-guard.js): the console downloaded system software, which can
// end the jailbreak once it installs. Delete it, or keep it; asked once per downloaded file, and nothing is deleted
// without the player's yes. Back keeps it.

import '../assets/Exo2.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';
import { tWhole, useT } from '../i18n/index.js';
import { closeUpdateGuard, deleteSystemUpdate, keepSystemUpdate, subscribeUpdateGuard, updateGuardQuestion } from '../state/update-guard.js';
import { formatBytes } from '../state/size.js';
import { Button2 } from './Button.jsx';
import { LongText } from './LongText.jsx';
import { colors, radius } from './colors.js';
import { FileSystem, FocusScope, Text, View, motion } from '@ps5-react/core';

  var ENTER = { type: "tween", duration: 0.24, ease: [0.22, 1, 0.36, 1] };
  var sans = (size, color, extra) => ({ fontFamily: "Exo2", fontSize: size, lineHeight: Math.round(size * 1.42), color, ...extra });
  function UpdateGuardAsk() {
    const t2 = useT();
    const [question, setQuestion] = (0, useState)(updateGuardQuestion);
    const [failed, setFailed] = (0, useState)(false);
    (0, useEffect)(() => subscribeUpdateGuard(setQuestion), []);
    if (!question) return null;
    const keep = () => {
      keepSystemUpdate(question.files);
      closeUpdateGuard();
      return true;
    };
    const remove = () => {
      const left = deleteSystemUpdate(FileSystem, question.files);
      if (left.length) setFailed(true);
      else closeUpdateGuard();
    };
    return (
      // A modal: the page's actions stop here.
      /* @__PURE__ */ jsx(FocusScope, { trap: true, autoFocus: true, onBack: keep, onAction: () => true, children: /* @__PURE__ */ jsx(View, { style: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 70, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.canvas}f2` }, children: /* @__PURE__ */ jsxs(motion.View, {
        initial: { opacity: 0, y: 24 },
        animate: { opacity: 1, y: 0 },
        transition: ENTER,
        style: { width: 900, gap: 26, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 52 },
        children: [
          /* @__PURE__ */ jsx(Text, { style: sans(44, colors.fg, { fontWeight: 600 }), children: t2("updateGuard.title") }),
          /* @__PURE__ */ jsx(LongText, { style: sans(23, colors.fg, { lineHeight: 34 }), children: tWhole("updateGuard.detail", { size: question.size ? formatBytes(question.size) : "?" }) }),
          failed ? /* @__PURE__ */ jsx(Text, { style: sans(21, colors.danger ?? colors.fg), children: t2("updateGuard.failed") }) : /* @__PURE__ */ jsx(Text, { style: sans(21, colors.subtle), children: t2("updateGuard.note") }),
          /* @__PURE__ */ jsxs(View, { style: { flexDirection: "row", flexWrap: "wrap", gap: 16 }, children: [
            /* @__PURE__ */ jsx(Button2, { variant: "primary", size: "lg", icon: "circleCheck", label: t2("updateGuard.delete"), onPress: remove }),
            // Keep has the focus: an update is only deleted on a press of Delete.
            /* @__PURE__ */ jsx(Button2, { variant: "secondary", size: "lg", label: t2("updateGuard.keep"), autoFocus: true, onPress: keep })
          ] })
        ]
      }) }) })
    );
  }

export { UpdateGuardAsk };
