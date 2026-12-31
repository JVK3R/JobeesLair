// Jobee'sLair 1.0.2: the room every page stands in, as on PS4: the whole screen lit by the art in focus, blurred to its
// own colours, with shade where the words sit. The art is a 32 x 32 texture the GPU stretches and fades (`wash layer`),
// so one game's light turning into the next repaints nothing.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useState } from 'react';
import { Image, View, motion } from '@ps5-react/core';
import { useLocale } from '../i18n/index.js';
import { colors } from './colors.js';
import { onRoom, roomArt } from './room.js';

var FULL = { position: "absolute", left: 0, top: 0, width: 1920, height: 1080 };
var ARRIVE = { type: "tween", duration: 0.55, ease: "easeOut" };
var ink = (alpha) => `${colors.canvas}${alpha.toString(16).padStart(2, "0")}`;
var shade = (left, top, width, height, to, from, until) => jsx(View, { style: { position: "absolute", left, top, width, height, backgroundGradient: { type: "linear", to, stops: [{ color: ink(from), offset: 0 }, { color: ink(until), offset: 1 }] } } });

// The words stand on the side the language starts from, and the dark with them.
var Shade = memo(function Shade2() {
  const { rtl } = useLocale();
  const across = (width, from) => shade(rtl ? 1920 - width : 0, 0, width, 760, rtl ? "left" : "right", from, 0);
  return jsxs(View, { pointerEvents: "none", style: FULL, children: [
    across(1560, 250),
    across(900, 120),
    shade(0, 380, 1920, 300, "bottom", 0, 250),
    jsx(View, { style: { position: "absolute", left: 0, top: 680, width: 1920, height: 400, backgroundColor: ink(250) } }),
    shade(0, 0, 1920, 220, "bottom", 200, 0)
  ] });
});
var Light = ({ uri, onLoad, onError }) => jsx(Image, { source: { uri }, wash: true, layer: true, style: FULL, onLoad, onError });

function Room() {
  // `under` is lit; `over` comes in on top of it once its picture is ready, then takes its place.
  const [{ under, over, ready }, setLights] = useState(() => ({ under: null, over: roomArt(), ready: false }));
  useEffect(() => onRoom((uri) => setLights((now) => uri === now.over || !now.over && uri === now.under ? now
    : { under: now.ready ? now.over : now.under, over: uri, ready: false })), []);
  return jsxs(View, { pointerEvents: "none", style: FULL, children: [
    under ? jsx(View, { style: FULL, children: jsx(Light, { uri: under }) }, `under:${under}`) : null,
    over ? jsx(motion.View, { initial: { opacity: 0 }, animate: { opacity: ready ? 1 : 0 }, transition: ARRIVE, style: FULL,
      onAnimationComplete: () => setLights((now) => now.over === over && now.ready ? { under: over, over: null, ready: false } : now),
      children: jsx(Light, { uri: over, onLoad: () => setLights((now) => now.over === over ? { ...now, ready: true } : now), onError: () => {} }) }, `over:${over}`) : null,
    jsx(Shade, {})
  ] });
}

export { Room };
