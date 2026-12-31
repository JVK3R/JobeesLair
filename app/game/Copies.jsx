// Jobee'sLair 1.0.2: a game's copies on its page, as the PS4 app lists a game's files: one a row, in columns, the one
// chosen in an ice ring. The list is one focusable element that moves its own row (`onMove`), so a step redraws the row
// it leaves and the row it lands on, and only the rows in view are mounted, however many copies there are. Until 1.0.2
// the page offered three of them and the rest were in a sheet (SourcePicker.jsx, still there on Options with every
// detail).

import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useMemo, useState } from 'react';
import { Text, View, useIsFocused } from '@ps5-react/core';
import { copyRows, inView, stepFrom } from './copies.js';
import { BAD, SECTION, captureBadge, checkDetail, checking, deadDetail, instantBadge, linkBadge, rowDetail } from './source-words.js';
import { access, copyFormat, copyNameIn, describeSource, regionName } from './sources.js';
import { useBackportAdvice } from './useBackportAdvice.js';
import { bestLine } from './best-copy.js';
import { deviceFacts } from '../state/device.js';
import { useLocale, useT } from '../i18n/index.js';
import { formatNumber2 } from '../i18n/core.js';
import { activeService, debridSupports, serviceName } from '../state/debrid.js';
import { linkHealth, useLinkCheck } from '../state/links.js';
import { includes, kindOf, regionIn } from '../state/release-kind.js';
import { formatBytes } from '../state/size.js';
import { Icon } from '../ui/Icon.jsx';
import { colors } from '../ui/colors.js';
import { GREEN, HAIRLINE, REGULAR, SEMIBOLD, SourceSquare, line } from '../ui/joui.jsx';

  // The columns' widths inside a row (20 px in from its ends), and the room the rows have.
  var REGION = 200, SIZE = 150, FROM = 270, PAD = 28, ROOM = 448;
  // Between the sizes and the hosts (a view, not a margin: rows mirror right to left, margins do not).
  var SPACE = { width: 34 };
  var RING = { position: "absolute", left: 0, top: 0, right: 0, height: 56, borderRadius: 8 };
  var BAND = { position: "absolute", left: 3, top: 3, right: 3, height: 50, borderRadius: 6, borderWidth: 2, borderColor: "#05070de6" };
  var CELLS = { height: 56, flexDirection: "row", alignItems: "center", paddingHorizontal: PAD };
  var COLUMN = line(SEMIBOLD, 22, colors.muted);
  var PILL = line(SEMIBOLD, 20, colors.accentHi);

  // Its square: green downloads at once, outlined is read from the host's page, blue comes through a debrid service,
  // grey can't be had.
  var squareOf = (release, way, viaDebrid) => release.unavailableReason ? "page" : viaDebrid || way === "torrent" ? "debrid" : way === "direct" ? "direct" : "page";
  var GREY = { borderColor: colors.subtle };

  // The row itself: what is lit behind it, its words, and a hairline under it.
  function RowBox({ on, chosen, dim, children }) {
    return jsxs(View, { style: { height: 64, opacity: dim ? 0.55 : 1 }, children: [
      on ? jsxs(Fragment, { children: [
        jsx(View, { style: [RING, { borderWidth: 3, borderColor: colors.accentHi, backgroundColor: "#ffffff22" }] }),
        jsx(View, { style: BAND })
      ] }) : chosen ? jsx(View, { style: [RING, { borderWidth: 3, borderColor: `${colors.accentHi}5a`, backgroundColor: "#ffffff18" }] }) : jsx(View, { style: { position: "absolute", left: 8, right: 8, top: 62, height: 1, backgroundColor: "#ffffff14" } }),
      jsx(View, { style: CELLS, children })
    ] });
  }
  function Pill({ text, on, ink = colors.accentHi }) {
    return jsx(View, { style: { flexShrink: 0, height: 32, justifyContent: "center", borderRadius: 6, borderWidth: 2, borderColor: ink, backgroundColor: on ? ink : "#00000000", paddingHorizontal: 9 }, children: jsx(Text, { style: [PILL, { color: on ? colors.canvas : ink }], children: text }) });
  }
  // `side`: its debrid button is the part in focus (Right on the row).
  // 1.0.2: a copy a debrid service takes goes through it by default.
  var debridTakes = (release, group, service) => Boolean(service) && group !== "unavailable" && access(release) !== "torrent" && debridSupports(release);
  var CopyRow = memo(function CopyRow2({ release, group, region, on, side, chosen, viaDebrid, takes, recommended, service }) {
    const t2 = useT();
    const { rtl } = useLocale();
    const parts = release.parts?.length;
    // Its format and how many parts, small after its name.
    const about = [copyFormat(release), parts > 1 ? t2("sources.parts", { count: parts }) : null].filter(Boolean).join(", ");
    const way = access(release);
    const bad = linkBadge(t2, release);
    const ink = on || chosen ? colors.fg : colors.muted;
    const dead = group === "unavailable" || release.linkHealth?.status === "dead";
    const { host } = describeSource(release);
    return jsxs(RowBox, { on, chosen, dim: group === "unavailable" || way === "torrent" && !service, children: [
      jsxs(View, { style: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14, overflow: "hidden" }, children: [
        jsx(Text, { style: line(SEMIBOLD, 26, ink, { flexShrink: 1 }), children: copyNameIn(rtl, release) }),
        includes(release).dlc ? jsx(Pill, { text: t2("kind.withDlc") }) : null,
        about ? jsx(Text, { style: line(REGULAR, 21, colors.subtle, { flexShrink: 0 }), children: about }) : null,
        recommended ? jsx(Pill, { text: t2("sources.recommended") }) : null
      ] }),
      jsx(Text, { style: line(SEMIBOLD, 22, ink, { width: REGION }), children: regionName(region) ?? "" }),
      jsx(Text, { style: line(REGULAR, 24, ink, { width: SIZE, textAlign: "end" }), children: release.sizeBytes ? formatBytes(release.sizeBytes) : "" }),
      jsx(View, { style: SPACE }),
      jsxs(View, { style: { width: FROM, flexDirection: "row", alignItems: "center", gap: 12 }, children: [
        jsx(SourceSquare, { source: squareOf(release, way, viaDebrid), style: dead ? GREY : null }),
        bad ? jsx(Text, { style: line(SEMIBOLD, 22, bad.ink, { flexShrink: 0 }), children: bad.text }) : null,
        jsx(Text, { style: line(REGULAR, 22, on || chosen ? colors.fg : colors.subtle, { flex: 1 }), children: viaDebrid && way !== "torrent" ? `${host} · ${serviceName(service)}` : host }),
        // 1.0.2: TorBox is what X does on a row it takes; Right is its host's own page instead.
        takes ? jsx(Pill, { text: t2("debrid.page"), on: side }) : null
      ] })
    ] });
  });
  var HeadRow = memo(function HeadRow2({ group, count }) {
    const t2 = useT();
    return jsxs(View, { style: { height: 40, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: PAD }, children: [
      jsx(Text, { style: line(SEMIBOLD, 22, colors.accentHi), children: t2(group === "unavailable" ? SECTION[group].title : `kind.${group}`) }),
      jsx(Text, { style: line(REGULAR, 22, colors.subtle), children: formatNumber2(count) })
    ] });
  });
  var CheckRow = memo(function CheckRow2({ gameId, on }) {
    const t2 = useT();
    const progress = useLinkCheck(gameId);
    return jsxs(RowBox, { on, children: [
      jsx(Text, { style: line(SEMIBOLD, 24, on ? colors.fg : colors.muted, { flexShrink: 0 }), children: t2("links.check.label") }),
      jsx(View, { style: SPACE }),
      jsx(Text, { style: line(REGULAR, 22, colors.subtle, { flex: 1, textAlign: "end" }), children: checkDetail(t2, progress) })
    ] });
  });
  var MoreRow = memo(function MoreRow2({ count, on }) {
    const t2 = useT();
    return jsx(RowBox, { on, children: jsx(Text, { style: line(SEMIBOLD, 24, on ? colors.fg : colors.muted), children: t2("links.showDead", { count }) }) });
  });

  // The copies of other regions than the chosen one's: a press opens them under it, or folds them again.
  var OthersRow = memo(function OthersRow2({ count, open, on }) {
    const t2 = useT();
    return jsxs(RowBox, { on, children: [
      jsxs(View, { style: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }, children: [
        jsx(Text, { style: line(SEMIBOLD, 24, on ? colors.fg : colors.accentHi), children: t2("sources.otherRegions") }),
        jsx(Text, { style: line(REGULAR, 22, colors.subtle), children: formatNumber2(count) })
      ] }),
      jsx(Icon, { name: open ? "chevronUp" : "chevronDown", size: 16, color: on ? colors.fg : colors.muted })
    ] });
  });

  // One line under the rows about the one in focus: what to know before picking it.
  function noteFor(t2, release, group, service, advice) {
    const { host, detail } = describeSource(release);
    if (group === "unavailable") return { text: deadDetail(t2, release, host), ink: BAD };
    if (release.linkHealth && ["dead", "unreachable"].includes(release.linkHealth.status)) return { text: rowDetail(t2, release, detail, host), ink: BAD };
    const instant = service ? instantBadge(t2, release) : null;
    if (instant) return instant;
    if (group === "backport" && advice) return { text: advice.text, ink: advice.key === "notNeeded" ? GREEN : colors.accentHi };
    if (access(release) === "torrent" && !service) return { text: t2("sources.section.torrentNeeds"), ink: colors.accentHi };
    const capture = captureBadge(t2, release);
    if (capture) return { text: `${host} \xB7 ${capture.text}`, ink: capture.ink };
    const way = access(release);
    const note = SECTION[group === "game" ? way : group].note ?? (way === "browser" ? "sources.browserNote" : null);
    return note ? { text: t2(note), ink: colors.accentHi } : { text: detail, ink: colors.accentHi };
  }
  function Note({ release, group, service, advice }) {
    const t2 = useT();
    const { text, ink } = noteFor(t2, release, group, service, advice);
    return jsxs(View, { style: { height: 34, marginTop: 4, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: PAD }, children: [
      jsx(View, { style: { width: 10, height: 10, borderRadius: 5, backgroundColor: ink } }),
      jsx(Text, { style: line(REGULAR, 21, colors.muted, { flex: 1 }), children: text })
    ] });
  }
  // The rows in view, and the note under them. `cursor` is the row in focus; out of focus the list shows the chosen one.
  function Rows({ rows, releases, cursor, side, selected, viaDebrid, recommended, service, gameId, advice, regionFor }) {
    const focused = useIsFocused();
    const chosenAt = rows.findIndex((row) => row.kind === "copy" && row.index === selected);
    const at = Math.max(0, focused ? rows.findIndex((row) => row.key === cursor) : chosenAt);
    const here = focused ? rows[at] : null;
    return jsxs(Fragment, { children: [
      ...inView(rows, at, ROOM).map((row) => {
        const on = here === row;
        if (row.kind === "head") return jsx(HeadRow, { group: row.group, count: row.count }, row.key);
        if (row.kind === "check") return jsx(CheckRow, { gameId, on }, row.key);
        if (row.kind === "others") return jsx(OthersRow, { count: row.count, open: row.open, on }, row.key);
        if (row.kind === "more") return jsx(MoreRow, { count: row.count, on }, row.key);
        const chosen = row.index === selected;
        const takes = debridTakes(releases[row.index], row.group, service);
        return jsx(CopyRow, { release: releases[row.index], group: row.group, region: regionFor(releases[row.index]), on: on && !side, side: on && side, chosen: chosen || on && side, viaDebrid: chosen ? viaDebrid : takes, takes, recommended: row.index === recommended, service }, row.key);
      }),
      here?.kind === "copy" ? jsx(Note, { release: releases[here.index], group: here.group, service, advice }) : null
    ] });
  }

  // `open`: a copy can be picked now (not while one is on its way, or here). `acts` ({ pick, debrid, check, leave }) is one
  // object for the page's life; `leave` puts focus back on the main button once a copy is picked.
  var Copies = memo(function Copies2({ game, releases, order, selected, viaDebrid, open, acts, focusKey, mainKey, nextDown }) {
    const t2 = useT();
    const { rtl } = useLocale();
    const service = activeService();
    const [all, setAll] = useState(false);
    const [others, setOthers] = useState(false);
    const regionFor = useMemo(() => regionIn(releases), [releases]);
    const rowsWith = (all2) => copyRows(releases, order, { regionFor, selected, others, all: all2 });
    const rows = useMemo(() => rowsWith(all), [releases, order, selected, others, all]);
    const [{ cursor, side }, setAt] = useState({ cursor: null, side: false });
    const chosen = rows.find((row) => row.kind === "copy" && row.index === selected)?.key ?? rows.find((row) => row.kind !== "head")?.key;
    const at = Math.max(0, rows.findIndex((row) => row.key === (cursor ?? chosen)));
    const row = rows[at];
    const best = order[0];
    const advice = useBackportAdvice(game.id, rows.some((item) => item.group === "backport"));
    // A copy left out of the rows by a change of the list: the chosen one again.
    useEffect(() => {
      if (cursor && !rows.some((item) => item.key === cursor)) setAt({ cursor: chosen, side: false });
    }, [rows]);
    const takesDebrid = row?.kind === "copy" && debridTakes(releases[row.index], row.group, service);
    const move = (direction) => {
      if (direction === "right" || direction === "left") {
        const next = direction === (rtl ? "left" : "right");
        if (next === side || next && !takesDebrid) return false;
        setAt({ cursor: row.key, side: next });
        return true;
      }
      const next = stepFrom(rows, at, direction === "down");
      if (!next) return false;
      setAt({ cursor: next.key, side: false });
      return true;
    };
    const press = () => {
      if (row.kind === "check") return checking(linkHealth().progressOf(game.id)) ? void 0 : acts.check();
      if (row.kind === "more") {
        setAll(true);
        const first = rowsWith(true).find((item) => item.group === "unavailable" && item.kind === "copy");
        return setAt({ cursor: first.key, side: false });
      }
      if (row.kind === "others") {
        // (The cursor may still be the unset one: it stays on this row as the list changes under it.)
        setAt({ cursor: row.key, side: false });
        return setOthers(!others);
      }
      const torrent = access(releases[row.index]) === "torrent";
      if (row.group === "unavailable" || torrent && !service) return void 0;
      // 1.0.2: X takes it through TorBox when TorBox takes it; Right then X, from the host's own page.
      if (side) acts.pick(row.index, false);
      else acts.pick(row.index, torrent || takesDebrid);
      return acts.leave();
    };
    const recommended = releases.length > 1 && kindOf(releases[best] ?? {}) === "game" && access(releases[best] ?? {}) !== "browser" && releases[best]?.linkHealth?.status !== "dead" ? best : -1;
    // 1.0.2: the best copy's card: which one, and in one line why (game/best-copy.js).
    let why = "";
    if (recommended >= 0) {
      try {
        why = bestLine(t2, releases[recommended], { firmware: deviceFacts().firmware, region: regionName(regionFor(releases[recommended])), viaDebrid: debridTakes(releases[recommended], "direct", service) });
      } catch {
        why = "";
      }
    }
    return jsxs(View, { children: [
      recommended >= 0 ? jsxs(View, { style: { height: 40, marginBottom: 10, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 8, borderWidth: 2, borderColor: `${colors.accentHi}66`, paddingHorizontal: PAD - 8 }, children: [
        jsx(Text, { style: [PILL, { flexShrink: 0 }], children: t2("best.title") }),
        jsx(Text, { style: line(REGULAR, 20, colors.fg, { flexShrink: 1, numberOfLines: 1, ellipsizeMode: "tail" }), children: [copyNameIn(rtl, releases[recommended]), why].filter(Boolean).join(" \u00B7 ") })
      ] }) : null,
      jsxs(View, { style: { height: 36, flexDirection: "row", paddingHorizontal: PAD - 8 }, children: [
        jsx(Text, { style: [COLUMN, { flex: 1 }], children: t2("files.type.file") }),
        jsx(Text, { style: [COLUMN, { width: REGION }], children: t2("region.title") }),
        jsx(Text, { style: [COLUMN, { width: SIZE, textAlign: "end" }], children: t2("filters.facet.size") }),
        jsx(View, { style: SPACE }),
        jsx(Text, { style: [COLUMN, { width: FROM }], children: t2("filters.facet.provider") })
      ] }),
      jsx(View, { style: { height: 2, marginBottom: 6, backgroundColor: HAIRLINE } }),
      jsx(View, {
        focusKey, focusable: open, onMove: move, onPress: open ? press : void 0, [rtl ? "nextFocusRight" : "nextFocusLeft"]: mainKey, nextFocusDown: nextDown,
        onFocus: () => setAt({ cursor: chosen, side: false }),
        style: { height: ROOM + 38, marginHorizontal: -8 },
        children: jsx(Rows, { rows, releases, cursor: row?.key, side, regionFor, selected, viaDebrid, recommended, service, gameId: game.id, advice })
      })
    ] });
  });

export { Copies };
