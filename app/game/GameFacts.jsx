// ../pub-game-store/native/game/GameFacts.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: the fact labels stayed in English. 0.5.3: in the player's language (see `label`).
// MODIFIED (0.5.4): what players saw when they started it (state/compat.js): on how many consoles it started, of all
// that launched it, and the same on this console's firmware; green when nearly all did, red when most didn't.

import { jsx, jsxs } from 'react/jsx-runtime';
import { preferredRelease } from './sources.js';
import { useT } from '../i18n/index.js';
import { formatDate3 } from '../state/catalog.js';
import { formatBytes, formatSize } from '../state/size.js';
import { playParts, usePlaytime } from '../state/playtime.js';
import { usePlayers } from '../state/compat.js';
import { DeviceInfo, Text, View } from '@ps5-react/core';
import { Heading } from './Heading.jsx';
import { colors } from '../ui/colors.js';
import { GREEN, HAIRLINE, REGULAR, SEMIBOLD, line } from '../ui/joui.jsx';

  var VALUE = 230;
  // A label had 144 px beside its 264 px value, and every translation but English runs longer (“Dimensione del
  // download” is 253 px), pushing the value out of the panel, so the labels were kept in English. 0.5.3: they follow
  // the language like the rest of the page: a value takes only the width it needs (VALUE at most), and a label
  // that is still too long takes a second line.
  var offsetNow = () => {
    try {
      return DeviceInfo.utcOffset(Date.now());
    } catch {
      return 0;
    }
  };
  // "31 of 33", green when nine in ten or more started, red when fewer than half did.
  function Started({ started, failed }) {
    const t2 = useT();
    const share = started / (started + failed);
    return /* @__PURE__ */ (0, jsx)(Text, { style: line(SEMIBOLD, 22, share >= 0.9 ? GREEN : share < 0.5 ? "#ff6b72" : colors.fg, { maxWidth: VALUE, textAlign: "end" }), children: t2("game.facts.startedOf", { started: String(started), all: String(started + failed) }) });
  }
  function GameFacts({ game, width = 432 }) {
    const t2 = useT();
    const label = (key) => t2(key);
    const players = usePlayers(game.titleId || game.id);
    const releases = game.releases || [];
    const bytes = releases[preferredRelease(releases)]?.sizeBytes;
    const size = bytes ? [label("game.facts.downloadSize"), formatBytes(bytes)] : [label("game.facts.installSize"), game.sizeGb ? formatSize(game.sizeGb) : "-"];
    const platform = (game.platforms ?? [game.platform]).map((name) => name.toUpperCase()).join(" / ");
    // Hours played and when, once ShadowMount's log has shown this game running (state/playtime.js).
    const played = usePlaytime(game.titleId || game.id);
    const { time, last } = playParts(played, { now: Date.now(), offsetMinutes: offsetNow() });
    const rows = [
      [label("game.facts.platform"), platform],
      [label("game.facts.publisher"), game.publisher || "-"],
      [label("game.facts.releaseDate"), formatDate3(game.releaseDate)],
      size,
      ...time ? [[label("game.facts.playTime"), t2(time.key, time.params)]] : [],
      ...last ? [[label("game.facts.lastPlayed"), t2(last.key.replace("play.last", "play.when"), last.params)]] : [],
      ...players ? [[label("game.facts.players"), /* @__PURE__ */ (0, jsx)(Started, players)]] : [],
      ...players?.here ? [[label("game.facts.yourFirmware"), /* @__PURE__ */ (0, jsx)(Started, players.here)]] : []
    ];
    return jsxs(View, { style: { width }, children: [
      jsx(Heading, { children: t2("game.details") }),
      jsx(View, { style: { marginTop: 14 }, children: rows.map(([label2, value]) => jsxs(View, { style: { minHeight: 62, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 20, borderBottomWidth: 1, borderColor: HAIRLINE, paddingVertical: 12 }, children: [
        jsx(Text, { style: { flex: 1, fontFamily: REGULAR, fontSize: 22, lineHeight: 28, color: colors.subtle, numberOfLines: 2, ellipsizeMode: "tail" }, children: label2 }),
        typeof value === "string" ? jsx(Text, { style: { maxWidth: VALUE, fontFamily: SEMIBOLD, fontSize: 22, lineHeight: 28, color: colors.fg, textAlign: "end", numberOfLines: 2, ellipsizeMode: "tail" }, children: value }) : value
      ] }, label2)) })
    ] });
  }

export { GameFacts };
