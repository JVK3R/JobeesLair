// Jobee'sLair 1.0.2: the app in focus, over its shelf, laid out as Browse's game is (browse/Hero.jsx): its picture large,
// and beside it what it does, its stars, version, size and last release, what is new in it, and where it stands here.

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect } from 'react';
import { Image, Text, View } from '@ps5-react/core';
import { LATIN_IN_RTL, latin, useLocale, useT } from '../i18n/index.js';
import { roleOf } from '../state/homebrew-index.js';
import { useHomebrewStatus } from '../state/homebrew-store.js';
import { formatBytes } from '../state/size.js';
import { colors } from '../ui/colors.js';
import { EDGE, REGULAR, SEMIBOLD, Tag, Title, line } from '../ui/joui.jsx';
import { HomebrewArt } from './HomebrewArt.jsx';
import { SEP, lightOf, newsOf, releasedOf, standing, starsOf } from './words.js';

// (From the page's own top, 128 under the screen's.)
var COVER = 508, TOP = 18, LEFT = EDGE + COVER + 64, WIDTH = 1920 - EDGE - LEFT;
var REST_MS = 140;
var FACTS = line(REGULAR, 26, colors.subtle);
var PROBLEM = "#ff9aa0";

function factsOf(t2, app) {
  const size = app.files[0].size;
  return [...starsOf(t2, app, app.release.tag), size ? formatBytes(size) : null, releasedOf(t2, app)].filter(Boolean).join(SEP);
}
// Where it stands, what kind of file it is, and what a player checks before installing: the firmware it works on, its
// licence. Mounted anew for each app (its status is read as it mounts).
function Tags({ app, problem = true }) {
  const t2 = useT();
  const status = useHomebrewStatus(app.id);
  const here = standing(t2, status);
  return jsxs(View, { children: [
    jsxs(View, { style: { marginTop: 24, flexDirection: "row", flexWrap: "wrap", gap: 12 }, children: [
      here ? jsx(Tag, { label: here.label, lit: here.lit }) : null,
      jsx(Tag, { label: t2(`homebrew.kind.${roleOf(app.files[0])}`) }),
      app.release.prerelease ? jsx(Tag, { label: t2("homebrew.prerelease") }) : null,
      app.worksOn ? jsx(Tag, { label: `${t2("homebrew.facts.worksOn")} ${app.worksOn.join(" \u2013 ")}` }) : null,
      app.license ? jsx(Tag, { label: app.license }) : null
    ] }),
    problem && status.failed ? jsx(Text, { style: { marginTop: 16, width: WIDTH, fontFamily: REGULAR, fontSize: 24, lineHeight: 32, color: PROBLEM, numberOfLines: 1, ellipsizeMode: "tail" }, children: t2("homebrew.failed", { error: status.failed }) }) : null
  ] });
}
function News({ app }) {
  const t2 = useT();
  const { rtl } = useLocale();
  const said = newsOf(app);
  if (!said) return null;
  return jsxs(View, { style: { marginTop: 22, width: WIDTH, flexDirection: "row", alignItems: "center" }, children: [
    jsx(View, { style: { width: 4, height: 28, borderRadius: 2, backgroundColor: colors.accentHi } }),
    jsx(Text, { style: line(SEMIBOLD, 24, colors.fg, { marginHorizontal: 14, maxWidth: 560, flexShrink: 0 }), children: t2("homebrew.whatsNew", { version: app.release.tag }) }),
    jsx(Text, { style: line(REGULAR, 24, colors.muted, { flex: 1 }), children: latin(rtl, said) })
  ] });
}
// `near`: the apps either side, whose pictures are made ready once the selection rests here.
var AppHero = memo(function AppHero2({ app, label, near }) {
  const t2 = useT();
  const { rtl } = useLocale();
  useEffect(() => {
    const id = setTimeout(() => {
      for (const other of near) {
        const uri = other && !other.iconFromAvatar && other.icon;
        if (uri) Image.prefetch(uri, { width: COVER, height: COVER }).catch(() => {});
      }
    }, REST_MS);
    return () => clearTimeout(id);
  }, [app.id]);
  return jsxs(View, { style: { position: "absolute", left: 0, top: 0, width: 1920, height: 570 }, children: [
    jsxs(View, { style: { position: "absolute", left: EDGE, top: TOP, width: COVER, height: COVER }, children: [
      jsx(HomebrewArt, { app, size: COVER, round: 16 }, app.id),
      jsx(View, { style: { position: "absolute", left: 0, top: 0, width: COVER, height: COVER, borderRadius: 16, borderWidth: 1, borderColor: "#ffffff2e" } })
    ] }),
    jsxs(View, { style: { position: "absolute", left: LEFT, top: 28, width: WIDTH }, children: [
      jsx(Text, { style: line(SEMIBOLD, 26, colors.accentHi), children: latin(rtl, [label, app.author].filter(Boolean).join(SEP)) }),
      jsx(View, { style: { height: 112 }, children: jsx(Title, { width: WIDTH, children: latin(rtl, app.name) }) }),
      // Its maker's words, in English mostly: left to right in any language.
      app.description ? jsx(Text, { style: [{ width: WIDTH, fontFamily: REGULAR, fontSize: 30, lineHeight: 42, color: colors.muted, numberOfLines: 2, ellipsizeMode: "tail" }, rtl ? LATIN_IN_RTL : null], children: app.description }) : null,
      jsx(Text, { style: [FACTS, { marginTop: 10, width: WIDTH }], children: factsOf(t2, app) }),
      jsx(News, { app }),
      jsx(Tags, { app }, app.id)
    ] }),
    // Whose list this is (tools/homebrew/build-index.mjs reads it).
    jsx(Text, { style: line(REGULAR, 22, colors.subtle, { position: "absolute", left: LEFT, top: TOP + COVER - 32, width: WIDTH }), children: t2("homebrew.listBy") })
  ] });
});

export { AppHero, PROBLEM, Tags, factsOf };
