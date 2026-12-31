// ../pub-game-store/native/game/DownloadLabel.jsx
// reconstructed from the esbuild bundle in eboot.bin

import { jsx, jsxs } from 'react/jsx-runtime';
import { hasStateLabel, stateLabel } from '../downloads/labels.js';
import { t } from '../i18n/core.js';
import { useT } from '../i18n/index.js';
import { BUSY, COMPLETE } from '../state/download-queue.js';
import { formatSize } from '../state/size.js';
import { Icon } from '../ui/Icon.jsx';
import { SEMIBOLD, line } from '../ui/joui.jsx';
import { Text, View } from '@ps5-react/core';

  var DISABLED = ["unavailable", "no-space", "removing"];
  var CONTENT = {
    // Nothing but updates, add-ons or backports listed: pressing goes to the list, and the player picks.
    choose: { icon: "list", text: "sources.title" },
    idle: { icon: "download", text: "download.button.idle" },
    unavailable: { icon: "download", text: "download.button.unavailable" },
    "awaiting-browser": { icon: "external", text: "download.button.awaiting-browser" },
    "no-space": { icon: "download", text: "download.button.no-space" },
    queued: { icon: "pause", text: "download.button.queued" },
    resolving: { icon: "pause", text: "download.button.pause" },
    connecting: { icon: "pause", text: "download.button.pause" },
    downloading: { icon: "pause", text: "download.button.pause" },
    verifying: { icon: "pause", text: "download.button.verifying" },
    pausing: { icon: "pause", text: "download.button.pausing" },
    extracting: { icon: "pause", text: "download.button.extracting" },
    // The engine writes the last files to disk: nothing left to count, so no percentage either.
    finishing: { icon: "pause", text: "download.button.finishing" },
    extracted: { icon: "circleCheck", text: "download.button.extracted" },
    paused: { icon: "play", text: "download.button.paused" },
    failed: { icon: "download", text: "download.button.failed" },
    // A failure whose saved progress no longer matches the file: only starting over recovers it.
    stale: { icon: "download", text: "download.button.stale" },
    // 0.5.4: a refusal a retry only meets again: the button opens the list of sources.
    refused: { icon: "list", text: "download.otherSource.label" },
    "file-downloaded": { icon: "circleCheck", text: "download.button.file-downloaded" },
    downloaded: { icon: "circleCheck", text: "download.button.downloaded" },
    "installer-required": { icon: "download", text: "download.button.installer-required" },
    installing: { icon: "download", text: "download.button.installing" },
    installed: { icon: "circleCheck", text: "download.button.installed" },
    // An installed game's last launch, from ShadowMount's log: it started, or it did not (pressing explains).
    played: { icon: "play", text: "download.button.played" },
    wontStart: { icon: "alert", text: "download.button.wontStart" },
    // ShadowMount installed it but reports a real problem (its files out of reach): pressing checks again.
    attention: { icon: "alert", text: "download.button.attention" },
    "extraction-required": { icon: "circleCheck", text: "download.button.extraction-required" },
    removing: { icon: "delete", text: "download.button.removing" }
  };
  function statusLine(status, progress, sizeGb) {
    if (status === "unavailable") return [t("download.status.unavailable"), null];
    if (status === "awaiting-browser") return [t("download.status.awaitingLink"), null];
    if (status === "finishing") return [stateLabel(status), t("downloads.writingToDisk")];
    if (status === "no-space") return [t("download.status.noSpace"), sizeGb && t("download.status.needs", { size: formatSize(sizeGb) })];
    if (COMPLETE.includes(status)) return [stateLabel(status), sizeGb && formatSize(sizeGb)];
    const of = sizeGb && t("download.status.progress", { done: formatSize(sizeGb * progress), total: formatSize(sizeGb) });
    if (hasStateLabel(status)) return [stateLabel(status), of];
    return [t("download.status.ready"), sizeGb && formatSize(sizeGb)];
  }
  // The button's face in one ink: drawn twice while something is under way (DownloadButton.jsx), dark where the fill has
  // passed. `strong`: its word alone, larger.
  // 1.0.2: `via`, the debrid service the chosen copy goes through ("TorBox", "AllDebrid"): the idle button says so.
  function DownloadLabel({ status, amount, color, strong, via }) {
    const t2 = useT();
    const { icon, text } = CONTENT[status];
    const words = status === "idle" && via ? t2("download.button.idleVia", { service: via }) : t2(text);
    const inProgress = BUSY.includes(status) || status === "paused";
    return jsxs(View, { style: [{ height: 66, width: 448, flexDirection: "row", alignItems: "center", paddingHorizontal: 28 }, inProgress ? { justifyContent: "space-between" } : { justifyContent: "center" }], children: [
      jsxs(View, { style: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 12 }, children: [
        icon === "download" ? null : jsx(Icon, { name: icon, size: 18, color }),
        jsx(Text, { style: line(SEMIBOLD, strong ? 26 : 24, color, { flexShrink: 1 }), children: words })
      ] }),
      inProgress && jsx(Text, { style: line(SEMIBOLD, 24, color, { flexShrink: 0 }), children: amount })
    ] });
  }

export { DISABLED, DownloadLabel, statusLine };
