// ../pub-game-store/native/game/DownloadButton.jsx
// reconstructed from the esbuild bundle in eboot.bin

import '../assets/Exo2.ttf';
import '../assets/Exo2-SemiBold.ttf';
import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { STALE_PARTIAL, cause, explainError, finalError } from '../downloads/errors.js';
import { WAITING, shownState } from '../downloads/labels.js';
import { TextAction } from './Choice.jsx';
import { Copies } from './Copies.jsx';
import { DISABLED, DownloadLabel, statusLine } from './DownloadLabel.jsx';
import { ProblemNote } from './DownloadProblem.jsx';
import { HowItComes, NoCopies } from './HowItComes.jsx';
import { SpaceBar } from './SpaceBar.jsx';
import { canDownload, spaceAdvice, spaceNeeded } from './releases.js';
import { access, captureStanding, copyFormat, copyName, copyNameIn, describeSource, fallbacks, isDlc, isUpdate, kindWord, labelFirmware, regionName, preferredRelease, sourceOrder, versionOf } from './sources.js';
import { installVerdict, refreshInstalled, shownVersion, useInstalledTitle } from '../state/installed-titles.js';
import { everythingPlan, skippedLine } from './everything.js';
import { useDownload } from './useDownload.js';
import { useFreeSpace } from './useFreeSpace.js';
import { useShadowMount } from './useShadowMount.js';
import { formatPercent2 } from '../i18n/core.js';
import { useLocale, useT } from '../i18n/index.js';
import { editionsOf } from '../state/catalog.js';
import { BUSY, COMPLETE } from '../state/download-queue.js';
import { checkLinksNow, useHealthyReleases } from '../state/links.js';
import { debridSource, debridSupports, serviceName } from '../state/debrid.js';
import { deviceFacts } from '../state/device.js';
import { consoleFirmware, firmwareText } from '../state/firmware.js';
import { kindOf, regionIn } from '../state/release-kind.js';
import { isPatchOnly } from '../state/release-sets.js';
import { readinessOf, readinessText } from '../state/readiness.js';
import { downloadQueue, downloadService, driveName, freeBytes, storageRoots } from '../state/downloads.js';
import { startingDrive } from '../state/last-drive.js';
import { useNavActions } from '../state/nav.jsx';
import { formatBytes } from '../state/size.js';
import { MARGIN2, stillNeeded } from '../state/space.js';
import { pkgRoom } from '../state/pkg-room.js';
import { FocusRing } from '../ui/FocusRing.jsx';
import { HINT, useHints } from '../ui/Legend.jsx';
import { Later } from '../ui/later.js';
import { glide } from '../ui/ProgressBar.jsx';
import { EASE_OUT } from '../ui/ease.js';
import { DownloadFormats, FocusScope, Text, View, motion, useFocus } from '@ps5-react/core';
import { colors, radius } from '../ui/colors.js';
import { GLASS, GLASS_STRONG, REGULAR, SEMIBOLD, line as row } from '../ui/joui.jsx';
import { logical } from '../ui/scale.js';

  var PICK = [HINT.select, { button: "options", label: "sources.title" }, HINT.favorite, HINT.back];
  var CARDS = [HINT.select, HINT.favorite, HINT.preview, HINT.back];
  // Options is another button by where focus is: up here every source with its details, on a related game its preview.
  // A part of its own, so a move of focus redraws nothing else.
  function PageHints({ canPick }) {
    const key = useFocus().focusedKey ?? "";
    useHints(key.startsWith("card:") ? CARDS : canPick && /^(?:download|favorite)/.test(key) ? PICK : null);
    return null;
  }
  // The left column's width, and the button's in the units motion moves in.
  var COLUMN = 448, TALL = 66;
  var WIDTH6 = logical(COLUMN);
  var GB2 = 1e9;
  // 1.0.2: the PS4 app's page: `cover` over the button and what it will do at the left, `head` (the game's name and
  // facts) over how the file comes and the game's copies at the right.
  function DownloadButton({ game, start, onDownloaded, nextDown, onRequestDialog, cover = null, head = null }) {
    const t2 = useT();
    const { rtl } = useLocale();
    // The game's sources with what is known of their links (state/links.js): a dead one is unavailable,
    // one that does not answer ranks after those that do.
    const releases = useHealthyReleases(game.releases || []);
    // The source a download of this game already has (one through TorBox is its source's id + "~torbox",
    // state/debrid.js), else the preferred one.
    const [initial] = (0, useState)(() => {
      let jobs = [];
      try {
        jobs = downloadQueue().snapshot().filter((job3) => job3.gameId === game.id);
      } catch {
      }
      const owned2 = jobs.map((job3) => {
        const id = job3.requestedId ?? job3.release.id;
        // 0.5.1: "~alldebrid" for one through AllDebrid.
        const index = releases.findIndex((release2) => release2.id === id.replace(/~(?:torbox|alldebrid)$/, ""));
        return index >= 0 ? { index, debrid: /~(?:torbox|alldebrid)$/.test(id) } : null;
      }).find(Boolean);
      if (owned2) return owned2;
      // With TorBox set up, a browser-only source it can take goes through TorBox from the start: no browser.
      // Never an update, add-on or backport by itself: with nothing else listed, the player picks one (`choose`).
      const best = preferredRelease(releases);
      const index = releases[best] && kindOf(releases[best]) === "game" ? best : -1;
      // 0.5.1: a torrent too, which has no other way.
      return { index, debrid: Boolean(releases[index]) && ["browser", "torrent"].includes(describeSource(releases[index]).group) && debridSupports(releases[index]) };
    });
    const [selected, setSelected] = (0, useState)(initial.index);
    // Whether the picked source goes through TorBox (its TorBox button in the source list).
    const [viaDebrid, setViaDebrid] = (0, useState)(initial.debrid);
    const [startDebrid, setStartDebrid] = (0, useState)(false);
    const [roots] = (0, useState)(() => {
      try {
        return storageRoots();
      } catch {
        return ["/data"];
      }
    });
    // 0.5.5: the drive the last download went to while it has room (state/last-drive.js), else the first that has.
    const [storage, setStorage] = (0, useState)(() => {
      const first = releases[preferredRelease(releases)];
      return startingDrive(roots, (root2) => {
        const need2 = spaceNeeded(first, root2);
        return !need2 || freeBytes(root2) >= need2 + MARGIN2;
      });
    });
    // Through TorBox, the source's TorBox form (the same object for the same source); its mirrors stay the
    // fallbacks, so a TorBox failure falls back to downloading them directly.
    const release = viaDebrid && releases[selected] ? debridSource(releases[selected]) : releases[selected];
    const alternatives = (0, useMemo)(() => fallbacks(releases, selected), [releases, selected]);
    const download = useDownload(game, release, roots[storage], alternatives);
    const { progress, restart, remove, deleteFromDisk, job: job2, error: error2 } = download;
    // 1.0.2: the console's own word on this game (state/installed-titles.js): installed, and which version.
    const installedHere = useInstalledTitle(game.titleId);
    const [installAsked, setInstallAsked] = (0, useState)(false);
    // The source picked for the gamer turns out gone or silent: the best one takes its place if the check
    // found it working, unless they picked it themselves or a download of it exists. One the check found gone
    // also gives way to a source the check cannot ask (a FileKeeper or MediaFire page the app reads itself),
    // never to one that needs the console's browser. Otherwise the pick stays (as in 0.1.0): the check can be
    // wrong, and an unchecked host is no safer bet.
    const chosen = (0, useRef)(false);
    const [switched, setSwitched] = (0, useState)(null);
    (0, useEffect)(() => {
      const health = release?.linkHealth?.status;
      if (chosen.current || job2 || health !== "dead" && health !== "unreachable") return;
      let best = preferredRelease(releases);
      // The best overall needs the browser: the best of those the app downloads itself is looked at instead.
      if (health === "dead" && releases[best] && describeSource(releases[best]).group === "browser") {
        const pool = releases.map((item, index) => ({ item, index })).filter(({ item }) => describeSource(item).group !== "browser" && !item.unavailableReason && item.linkHealth?.status !== "dead" && kindOf(item) === "game");
        if (pool.length) best = pool[preferredRelease(pool.map(({ item }) => item))].index;
      }
      const next = releases[best];
      const sure = next?.linkHealth?.status === "active" || health === "dead" && Boolean(next) && !next.linkHealth && describeSource(next).group !== "browser";
      if (best === selected || !next || kindOf(next) !== "game" || next.unavailableReason || !sure) return;
      const [from, to] = [describeSource(release).host, describeSource(next).host];
      const same = from.toLowerCase() === to.toLowerCase();
      setSwitched(t2(health === "dead" ? same ? "links.switchedSameHost" : "links.switched" : same ? "links.switchedSlowSameHost" : "links.switchedSlow", { from, to }));
      setSelected(best);
    }, [releases]);
    const drives = useFreeSpace(roots, download.status, !job2);
    const free = drives.map((drive) => drive?.free ?? null);
    const need = spaceNeeded(release, roots[storage]);
    const lacking = download.status === "idle" && need && free[storage] !== null && free[storage] < need + MARGIN2;
    // Cycle 2: not while it waits for its next try by itself ("Transferred a partial file" is a network drop, tried again).
    const stale = ["paused", "failed"].includes(download.status) && !job2?.retryAt && STALE_PARTIAL.test(cause(error2));
    // 0.5.4: a refusal Retry would only meet again (an archive the console can't unpack): the button opens the
    // list of sources instead.
    const refused = download.status === "failed" && finalError(error2, Boolean(job2?.release.parts));
    const choose = !release && releases.length > 0;
    const status = choose ? "choose" : lacking ? "no-space" : stale ? "stale" : refused ? "refused" : download.status;
    // Not enough room, by the button's own count or the queue's (which counts the downloads queued before
    // it): Make Room frees what the drive needs for it and its queue, then starts it.
    const roomless = !job2 && (lacking || /Not enough space/i.test(error2));
    const openRoom = () => {
      const root2 = roots[storage];
      let reserved = 0;
      try {
        reserved = downloadQueue().snapshot().filter((item) => item.root === root2 && (BUSY.includes(item.state) || item.state === "paused")).reduce((sum, item) => sum + stillNeeded(item), 0);
      } catch {
      }
      onRequestDialog({ kind: "makeRoom", target: root2, need: (need || release?.sizeBytes || 0) + MARGIN2 + reserved, then: { game, release, root: root2, alternatives }, from: roomFocus });
    };
    // 1.0.2: the game itself, already installed here: the same or an older version is not downloaded again (the list
    // opens, for its update); one whose version can't be compared asks first (a second press goes ahead).
    const installGuard = !job2 && release && status === "idle" && kindOf(release) === "game" ? installVerdict(installedHere, versionOf(release)) : null;
    // Cycle 2: a package the app installs needs its size where it downloads and the console's install copy, at once.
    // Short of that, one sheet says so up front with the ways that fit (state/pkg-room.js), not hours in.
    // Pre Release 5: its "Install while downloading" row only with the Experimental setting on (not yet run on a console).
    const roomPlan = () => {
      let queue;
      try {
        queue = downloadQueue();
      } catch {
        return null;
      }
      if (job2 || !release || release.parts || !["pkg", "fpkg"].includes(release.format) || !queue.installs) return null;
      return pkgRoom({ size: release.sizeBytes, target: roots[storage], roots, freeOf: (root2) => free[roots.indexOf(root2)] ?? freeBytes(root2), canStream: Boolean(queue.canStream) && downloadService().streamOn() });
    };
    const askRoom = (plan) => {
      const { short } = plan;
      const where = driveName(short.root);
      const subtitle = t2(short.root !== roots[storage] ? "download.room.shortInstall" : short.root === "/data" ? "download.room.shortBoth" : "download.room.shortDrive", { drive: where, need: formatBytes(short.need), free: formatBytes(short.free) });
      const items = [
        ...plan.drives.map((drive) => ({ icon: "hardDrive", label: t2("download.room.drive", { drive: driveName(drive.root) }), detail: t2("download.room.driveDetail", { need: formatBytes(drive.need) }), onSelect: () => {
          setStorage(roots.indexOf(drive.root));
          setRoomStart(true);
        } })),
        plan.stream && { icon: "zap", label: t2("download.room.stream"), detail: t2("download.room.streamDetail", { need: formatBytes(plan.stream.need) }), onSelect: () => {
          downloadQueue().wantStream?.(`${game.id}/${release.id}`, true, { once: true });
          download.advance();
        } },
        { icon: "space", label: t2("download.room.make", { drive: where }), detail: t2("download.room.makeDetail", { size: formatBytes(Math.max(0, short.need - short.free)), drive: where }), next: true, onSelect: () => onRequestDialog({ kind: "makeRoom", target: plan.room.root, need: plan.room.need, then: { game, release, root: roots[storage], alternatives }, from: roomFocus }) },
        // Pre Release 5: last, the way past the guess (a listing's typed size, a console that installs to the M.2).
        { icon: "download", label: t2("download.room.anyway"), detail: t2("download.room.anywayDetail"), onSelect: () => download.advance() }
      ].filter(Boolean);
      onRequestDialog({ kind: "options", heading: t2("download.room.title"), title: subtitle, items });
    };
    // A drive picked in the room sheet: the download starts once the button has it.
    const [roomStart, setRoomStart] = (0, useState)(false);
    (0, useEffect)(() => {
      if (!roomStart) return;
      setRoomStart(false);
      if (!job2 && ["idle", "no-space"].includes(status)) download.advance();
    }, [roomStart, storage]);
    const begin = () => {
      const plan = !job2 && ["idle", "no-space"].includes(status) && installGuard !== "same" && !(installGuard === "unknown" && !installAsked) ? roomPlan() : null;
      if (choose) focusLater(copiesFocus);
      else if (stale) restart();
      else if (refused) chooseSource(mainFocus);
      else if (installGuard === "same") chooseSource(mainFocus);
      else if (installGuard === "unknown" && !installAsked) setInstallAsked(true);
      else if (plan) askRoom(plan);
      else if (lacking) openRoom();
      else if (status === "idle" && release && !release.parts && ["pkg", "fpkg"].includes(release.format) && downloadService().streamOn()) askStream();
      else download.advance();
    };
    // 1.0.2 (Experimental, with "Install packages while they download" on): a .pkg asks how to install it, once.
    const askStream = () => onRequestDialog({
      kind: "options",
      title: game.title,
      items: [
        { icon: "download", label: t2("download.stream.normal"), detail: t2("download.stream.normalDetail"), onSelect: () => download.advance() },
        { icon: "zap", label: t2("download.stream.live"), detail: t2("download.stream.liveDetail"), onSelect: () => {
          downloadQueue().wantStream?.(`${game.id}/${release.id}`);
          download.advance();
        } }
      ]
    });
    const { openEdition, focusLater, push } = useNavActions();
    const editions = editionsOf(game);
    const advance = () => {
      // "Won't start": the button explains why (the last launch, from ShadowMount's logs).
      if (job2?.state === "installed" && readinessOf(job2)?.action === "seeWhy") {
        onRequestDialog({ kind: "diagnosis", title: game.title, jobId: job2.id });
        return;
      }
      if (status !== "idle" || editions.length < 2) {
        begin();
        return;
      }
      onRequestDialog({
        kind: "version",
        title: game.title,
        editions,
        current: game.id,
        submit: (edition2) => {
          if (edition2.id === game.id) begin();
          else openEdition(edition2.id, true);
        }
      });
    };
    const latest2 = (0, useRef)(null);
    latest2.current = { status, begin };
    (0, useEffect)(() => {
      if (!start) return void 0;
      const id = setTimeout(() => {
        if (latest2.current.status === "idle") latest2.current.begin();
      }, 0);
      return () => clearTimeout(id);
    }, []);
    const shadowMount = useShadowMount(DownloadFormats.images.includes(release?.format));
    const browser = status === "awaiting-browser";
    const step = job2?.parts ? { part: job2.partIndex + 1, parts: job2.parts.length } : null;
    const requestFile = () => onRequestDialog({
      title: step ? t2("download.partFileLink", step) : t2("download.fileLink"),
      detail: t2("download.fileLinkDetail"),
      submit: (url) => downloadQueue().continueWithURL(job2.id, url)
    });
    const written = (job2?.parts?.[job2.partIndex]?.written ?? job2?.written) > 0;
    const recoverable = ["paused", "failed", "stale", "refused"].includes(status) || browser;
    const choosing = !job2 || browser && !written;
    const sizeGb = job2?.total ? job2.total / GB2 : release?.sizeBytes ? release.sizeBytes / GB2 : game.sizeGb;
    const inProgress = BUSY.includes(status) || status === "paused";
    const sizeless = inProgress && !job2?.total;
    const amount = sizeless ? formatBytes(job2?.written || 0) : formatPercent2(Math.round(progress * 100));
    // Where the game stands for the gamer (state/readiness.js): an installed game reads Played or Won't start
    // once ShadowMount's log shows a launch, and the status line names the stage, not the queue's state.
    const ready = job2 ? readinessOf(job2) : null;
    const settled = job2?.state === "installed" && (ready?.stage === "played" || ready?.stage === "wontStart") ? ready.stage : null;
    const shown = settled ?? (job2 && shownState(job2) === "finishing" ? "finishing" : status);
    const [plain, line] = statusLine(stale || refused ? download.status : settled ? "installed" : shown, progress, sizeGb);
    const state = ready && !stale && shown !== "finishing" ? readinessText(ready) : plain;
    // A refused download's size says nothing (it never started, or will not be used): its status gets the row.
    const detail2 = refused ? null : sizeless ? t2("download.soFar", { size: formatBytes(job2?.written || 0) }) : line;
    // How the chosen source's link stands, after its name and host: nothing while it answers or is unchecked.
    const linkTag = release?.linkHealth?.status === "dead" ? t2("links.badge.dead") : release?.linkHealth?.status === "unreachable" ? t2("links.badge.unreachable") : null;
    // The check found every source's link gone: said plainly, though the download can still be tried.
    const allGone = !job2 && release?.linkHealth?.status === "dead" && releases.every((item) => item.unavailableReason || item.linkHealth?.status === "dead");
    // A browser source on a host whose captures fail on the console (state/capture-hosts.js): said before
    // the gamer is sent to its page, with TorBox as the way round when it can take it.
    const hardHost = !release?.debrid && captureStanding(release ?? {}) === "hard";
    // Tips, only when they matter and in this same note (Overdrive shows a screen of them before every
    // download): files that are not the whole game, a label asking for newer firmware than the console
    // reports (said as the label's, since a jailbreak can change what the console reports), and what to do
    // on a browser host's page. Below every warning above.
    const tip = (() => {
      if (!release) return null;
      if (isPatchOnly(release)) return { title: t2("tips.patch.title"), action: t2("tips.patch.action") };
      if (isUpdate(release)) return { title: kindWord(release), action: t2("tips.dlc.action") };
      if (isDlc(release)) return { title: t2("tips.dlc.title"), action: t2("tips.dlc.action") };
      const need = labelFirmware(release);
      const here = consoleFirmware(deviceFacts().firmware);
      if (need !== null && here && here[0] < need) return { title: t2("tips.firmware.title", { need: `${need}.xx` }), action: t2("tips.firmware.action", { firmware: firmwareText(here) }) };
      if (!release.debrid && describeSource(release).group === "browser") return { title: t2("tips.browser.title", { host: describeSource(release).host }), action: t2(captureStanding(release) === "works" ? "tips.browser.capture" : "tips.browser.action") };
      // 0.5.1: a torrent picked without a debrid key: what to add.
      if (!release.debrid && describeSource(release).group === "torrent") return { title: t2("tips.torrent.title"), action: t2("tips.torrent.action") };
      return null;
    })();
    const sourceWarning = job2 || !release ? null : allGone ? { title: t2("links.allGone.title"), action: t2("links.allGone.action") } : hardHost ? { title: t2("capture.hard.title", { host: describeSource(release).host }), action: t2(debridSupports(release) ? "capture.hard.torbox" : "capture.hard.action") } : release.linkHealth?.status === "unreachable" ? { title: t2("links.unreachable.title", { host: describeSource(release).host }), action: t2("links.unreachable.action") } : tip;
    const installedVersion = installedHere?.version ? shownVersion(installedHere.version) : null;
    const installWarning = installGuard === "same" ? { title: t2("download.installedSame", { version: installedVersion ?? "" }), action: t2("download.installedSameAction") } : installGuard === "unknown" && installAsked ? { title: t2("download.installedAsk"), action: t2("download.installedAskAction") } : null;
    const problem = browser && !error2 ? {
      title: step ? t2("download.browser.partTitle", step) : t2("download.browser.title"),
      action: t2("download.browser.action")
    } : error2 ? job2?.retryAt ? { ...explainError(error2, Boolean(job2?.release.parts)), action: t2("downloads.retryingSoon") } : explainError(error2, Boolean(job2?.release.parts)) : lacking ? { title: t2("download.noFit"), action: spaceAdvice(roots, free, storage, need) } : installWarning ? installWarning : sourceWarning ? sourceWarning : shadowMount || status === "installed" ? null : { title: t2("shadowMount.offTitle"), action: t2("shadowMount.offAction") };
    const notice = job2?.message || download.notice || switched;
    const pick2 = (index, debrid = false) => {
      if ((index !== selected || debrid !== viaDebrid) && job2 && !written && ["awaiting-browser", "failed", "paused"].includes(job2.state)) downloadQueue().remove(job2.id);
      chosen.current = true;
      setSwitched(null);
      setSelected(index);
      setViaDebrid(debrid);
    };
    // A source's TorBox button: that source through TorBox, started at once.
    const pickDebrid = (index) => {
      pick2(index, true);
      setStartDebrid(true);
    };
    // Once the button shows the TorBox form and its own download (none yet, or one paused or failed).
    (0, useEffect)(() => {
      if (!startDebrid || !release?.debrid) return;
      if (job2 && (job2.requestedId ?? job2.release.id) !== release.id) return;
      setStartDebrid(false);
      if (["idle", "paused", "failed"].includes(status)) begin();
    }, [startDebrid, release?.id, job2?.id, status]);
    const chooseSource = (from) => onRequestDialog({
      kind: "source",
      title: game.title,
      // The catalog's own: the picker applies link health itself, so a check run from it shows as it goes.
      releases: game.releases || [],
      selected,
      submit: (index) => pick2(index),
      // A TorBox button on each source TorBox can take, once its API key is set (state/debrid.js).
      onDebrid: pickDebrid,
      from,
      editions,
      current: game.id,
      onEdition: (id) => openEdition(id),
      // Every link asked again, the dead ones too.
      checkLinks: () => checkLinksNow(game.id, game.releases || [])
    });
    // The copies' order on the page, best first, as it stood when the page opened: a link check that comes in later marks
    // its row and moves none under the player's hand.
    const [order] = (0, useState)(() => sourceOrder(releases));
    const saved = job2?.written ? formatBytes(job2.written) : null;
    const removal = { icon: "x", label: t2("download.remove.label"), detail: t2("download.remove.detail"), onSelect: remove };
    const deletion = job2 && {
      icon: "trash",
      label: t2("hints.delete"),
      detail: job2.artifact.destination,
      onSelect: deleteFromDisk,
      armed: { label: t2("hints.confirmDelete"), detail: t2("files.confirmDelete", { size: formatBytes((COMPLETE.includes(job2.state) ? job2.total : job2.written) || 0) }) }
    };
    // A title ShadowMount installs: what its logs say about the last launch (read-only).
    const diagnosis = job2?.artifact.nextAction === "shadowmount" && {
      icon: "alert",
      label: t2("download.diagnose.label"),
      detail: t2("download.diagnose.detail"),
      onSelect: () => onRequestDialog({ kind: "diagnosis", title: game.title, jobId: job2.id }),
      next: true
    };
    const options = COMPLETE.includes(status) ? [diagnosis, removal, deletion].filter(Boolean) : recoverable ? [
      stale || refused ? null : {
        icon: "restart",
        label: t2("download.restart.label"),
        detail: saved ? t2("download.restart.detailSaved", { size: saved }) : t2("download.restart.detail"),
        onSelect: restart
      },
      removal,
      releases.length > 1 ? {
        icon: "list",
        label: t2("download.otherSource.label"),
        detail: t2("download.otherSource.detail"),
        onSelect: () => chooseSource(),
        next: true
      } : null,
      // A stopped download's partial and extracted files go too, not only its entry.
      job2 ? deletion : null
    ].filter(Boolean) : [];
    const openOptions = () => onRequestDialog({ kind: "options", title: game.title, items: options });
    const latestActs = (0, useRef)(null);
    latestActs.current = { pick2, pickDebrid, focusLater };
    const [acts] = (0, useState)(() => ({
      pick: (index, debrid) => latestActs.current.pick2(index, debrid),
      debrid: (index) => latestActs.current.pickDebrid(index),
      check: () => checkLinksNow(game.id, game.releases || []),
      leave: () => latestActs.current.focusLater(`download:${game.id}`)
    }));
    const [pulse3, setPulse] = (0, useState)(false);
    // The fill comes in from the side the words start at.
    const full = rtl ? -WIDTH6 : WIDTH6;
    const hidden = (1 - progress) * full;
    const storageFocus = `download-storage:${game.id}`;
    const everythingFocus = `download-everything:${game.id}`;
    const contentFocus = `download-content:${game.id}`;
    const moreFocus = `download-more:${game.id}`;
    const browserFocus = `download-continue:${game.id}`;
    const queueFocus = `download-queue:${game.id}`;
    const roomFocus = `download-room:${game.id}`;
    const copiesFocus = `download-copies:${game.id}`;
    const mainFocus = `download:${game.id}`;
    const disabled = DISABLED.includes(status);
    // 1.0.2: "Get everything": the game with its newest update and every add-on, queued in that order (game/everything.js).
    // Pre Release 4: only what goes with this copy and this console; what is left out is said in one line.
    const plan = !job2 && release && kindOf(release) === "game" ? everythingPlan(releases, releases[selected], { titleId: game.titleId, firmware: deviceFacts().firmware }) : null;
    const everything = plan?.items ?? [];
    const getEverything = () => {
      const queue = downloadQueue();
      let queued = 0;
      const add = (item, others) => {
        try {
          queue.enqueue(game, item, roots[storage], others);
          queued++;
        } catch (failure) {
          console.log(`[download-ui] get everything: ${item.id} not queued: ${failure.message}`);
        }
      };
      if (installGuard !== "same") add(release, alternatives);
      for (const { release: item, index } of everything) add(item, fallbacks(releases, index));
      const left = skippedLine(t2, plan?.skipped, regionName);
      setSwitched(`${t2("download.everythingQueued", { count: queued })}${left ? ` ${left}` : ""}`);
    };
    // 1.0.2: an installed game's update or one add-on removed through ShadowMount (games/content/uninstall), asked for
    // only when the player presses it (the request pauses a download for a moment).
    const installedHereOrJob = Boolean(installedHere) || job2?.state === "installed";
    const removeContent = async () => {
      const title = job2?.consoleTitleId ?? game.titleId;
      let content = null;
      try {
        content = await downloadQueue().installedContent?.(title);
      } catch (failure) {
        setSwitched(failure.message);
        return;
      }
      if (!content) {
        setSwitched(t2("download.content.unsupported"));
        return;
      }
      const remove2 = (kind, contentId) => async () => {
        try {
          await downloadQueue().removeContent(title, kind, contentId);
          setSwitched(t2("download.content.removed"));
          refreshInstalled({ force: true });
        } catch (failure) {
          setSwitched(failure.message);
        }
      };
      const items = [
        content.patch && { icon: "trash", label: t2("download.content.update", { version: content.patch.version || "" }).trim(), detail: content.patch.size ? formatBytes(content.patch.size) : t2("download.content.updateDetail"), armed: { label: t2("hints.confirmDelete"), detail: t2("download.content.confirm") }, onSelect: remove2("patch") },
        ...content.dlc.map((item) => ({ icon: "trash", label: item.name, detail: [item.version && `v${item.version}`, item.size && formatBytes(item.size)].filter(Boolean).join(" \xB7 ") || t2("download.content.addOn"), armed: { label: t2("hints.confirmDelete"), detail: t2("download.content.confirm") }, onSelect: remove2("dlc", item.contentId) }))
      ].filter(Boolean);
      if (!items.length) setSwitched(t2("download.content.none"));
      else onRequestDialog({ kind: "options", title: game.title, items });
    };
    const chain = [
      mainFocus,
      everything.length > 0 && everythingFocus,
      installedHereOrJob && contentFocus,
      !job2 && release && roots.length > 1 && storageFocus,
      roomless && release && roomFocus,
      browser && browserFocus,
      job2 && queueFocus,
      options.length > 0 && moreFocus
    ].filter(Boolean);
    const after = (key) => chain[chain.indexOf(key) + 1] ?? nextDown;
    (0, useEffect)(() => {
      if (canDownload(game) && disabled) focusLater(roomless && release ? roomFocus : `favorite:${game.id}`);
    }, []);
    (0, useEffect)(() => {
      if (!COMPLETE.includes(status)) return;
      setPulse(true);
      onDownloaded();
    }, [status]);
    // Options: the whole list, with every detail of each source (SourcePicker.jsx), whenever one can be picked.
    const canPick = releases.length > 0 && (choosing || recoverable);
    const onAction = (action) => {
      if (action !== "options" || !canPick) return false;
      chooseSource(mainFocus);
      return true;
    };
    // (The game's own size stands in for a copy that gives none, never for an update, add-on or backport.)
    const bytes = need || (release?.sizeBytes ?? 0) || (sizeGb && release && kindOf(release) === "game" ? sizeGb * GB2 : 0);
    // What the button will fetch: what kind of file first (the game, or an update, add-on or backport picked in the
    // list), then the words of its row, a warning and where from (its size is under the bar).
    const word = release ? kindWord(release) : "", name = release ? copyName(release) : "";
    const what = choosing && release ? [name.startsWith(word) ? null : word, copyNameIn(rtl, release), regionName(regionIn(releases)(releases[selected])), linkTag, describeSource(release).host, release.debrid && t2("debrid.via").replace("TorBox", serviceName(release.debrid.service)), copyFormat(release)].filter(Boolean).join(" \xB7 ") : null;
    const drive = [t2("download.saveTo", { drive: driveName(roots[storage]) }), free[storage] !== null && t2("download.free", { size: formatBytes(free[storage]) })].filter(Boolean).join(" \xB7 ");
    // 1.0.2: "Download with TorBox" (or AllDebrid) when the chosen copy goes through the service: picked through it, or a
    // host page the queue sends through it on its own (state/download-queue.js throughDebrid).
    let via = null;
    try {
      via = release?.debrid ? serviceName(release.debrid.service) : release && ["browser", "torrent"].includes(access(release)) && debridSupports(release) ? serviceName(debridSource(release).debrid?.service) : null;
    } catch {
      via = null;
    }
    const face = (color, strong) => jsx(DownloadLabel, { status: shown, amount, color, strong, via });
    return jsx(FocusScope, { onAction, children: jsxs(View, { style: { flexDirection: "row", gap: 72 }, children: [
      jsx(PageHints, { canPick }),
      jsxs(View, { style: { width: COLUMN }, children: [
        cover,
        jsxs(View, { onPress: advance, autoFocus: canDownload(game) && !disabled, focusKey: mainFocus, nextFocusUp: "nav:current", nextFocusDown: after(mainFocus), style: { marginTop: cover ? 34 : 0, height: TALL, width: COLUMN, borderRadius: radius.md, backgroundColor: disabled ? GLASS : inProgress ? GLASS_STRONG : colors.fg }, children: [
          jsxs(motion.View, {
            style: { width: COLUMN, height: TALL, overflow: "hidden", roundedClip: true, borderRadius: radius.md },
            initial: false,
            animate: { scale: pulse3 ? 1.035 : 1 },
            transition: { duration: 0.225, ease: EASE_OUT },
            onAnimationComplete: () => setPulse(false),
            children: [
              face(disabled ? colors.muted : inProgress ? colors.fg : colors.canvas, !inProgress),
              // How far it is: white over the glass, its words dark where the white has passed them.
              inProgress && jsx(motion.View, {
                style: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, overflow: "hidden", backgroundColor: colors.fg },
                initial: { x: -full },
                animate: { x: -hidden },
                transition: glide,
                children: jsx(motion.View, { initial: { x: full }, animate: { x: hidden }, transition: glide, children: face(colors.canvas) })
              })
            ]
          }),
          jsx(FocusRing, {})
        ] }),
        jsxs(View, { style: { marginTop: 18, gap: 9 }, children: [
          what ? jsx(Text, { style: row(REGULAR, 22, colors.muted, { width: COLUMN }), children: what }) : null,
          // 1.0.2: installed on this console, and its version when the console says.
          installedHere && !job2 ? jsx(Text, { style: row(SEMIBOLD, 22, colors.fg, { width: COLUMN }), children: installedVersion ? t2("download.installedHere", { version: installedVersion }) : t2("download.installedHereNoVersion") }) : null,
          // 0.5.4: a long status ("Stopped, choose another source") is cut short, never run into the size.
          job2 || !release && !choose ? jsxs(View, { style: { flexDirection: "row", justifyContent: "space-between", gap: 12 }, children: [
            jsx(Text, { style: row(SEMIBOLD, 22, WAITING.includes(shown) ? colors.fg : colors.muted, { flexShrink: 1, numberOfLines: 2 }), children: state }),
            detail2 ? jsx(Text, { style: row(REGULAR, 22, colors.subtle, { flexShrink: 0 }), children: detail2 }) : null
          ] }) : null,
          !job2 && release && bytes ? jsx(SpaceBar, { drive: drives[storage], bytes, short: lacking, free: roots.length === 1 ? free[storage] : null }) : null,
          !job2 && release && !bytes && roots.length === 1 ? jsx(Text, { style: row(REGULAR, 21, colors.subtle, { width: COLUMN }), children: drive }) : null,
          everything.length > 0 ? jsx(TextAction, { focusKey: everythingFocus, nextFocusDown: after(everythingFocus), onPress: getEverything, text: t2("download.everything", { count: everything.length }) }) : null,
          installedHereOrJob ? jsx(TextAction, { focusKey: contentFocus, nextFocusDown: after(contentFocus), onPress: () => void removeContent(), text: t2("download.content.label"), more: true }) : null,
          !job2 && release && roots.length > 1 ? jsx(TextAction, { focusKey: storageFocus, nextFocusDown: after(storageFocus), onPress: () => setStorage((index) => (index + 1) % roots.length), text: drive, more: true }) : null,
          problem ? jsx(ProblemNote, { title: problem.title, action: problem.action, bad: Boolean(error2) || lacking }) : notice ? jsx(Text, { style: { width: COLUMN, fontFamily: REGULAR, fontSize: 21, color: colors.muted, numberOfLines: 3, ellipsizeMode: "tail", lineHeight: 28 }, children: notice.slice(0, 160) }) : null,
          roomless && release ? jsx(TextAction, { focusKey: roomFocus, nextFocusDown: after(roomFocus), onPress: openRoom, text: t2("download.makeRoom", { drive: driveName(roots[storage]) }) }) : null,
          browser ? jsx(TextAction, { focusKey: browserFocus, nextFocusDown: after(browserFocus), onPress: requestFile, text: step ? t2("download.enterPartLink", step) : t2("download.enterLink") }) : null,
          job2 ? jsx(TextAction, { focusKey: queueFocus, nextFocusDown: after(queueFocus), text: t2("download.openQueue"), onPress: () => push({ name: "downloads" }, queueFocus) }) : null,
          options.length ? jsx(TextAction, { focusKey: moreFocus, nextFocusDown: nextDown, onPress: openOptions, text: t2("download.moreOptions"), more: true }) : null
        ] })
      ] }),
      jsxs(View, { style: { flex: 1 }, children: [
        head,
        // The copies come a frame after the button (ui/later.js), so the page slides in without them all in one frame.
        jsx(HowItComes, { game, release, releases, editions, onEdition: openEdition }),
        releases.length ? jsx(Later, { turn: 0, children: jsx(Copies, { game, releases, order, selected, viaDebrid, open: canPick, acts, focusKey: copiesFocus, mainKey: mainFocus, nextDown }) }) : jsx(NoCopies, { game })
      ] })
    ] }) });
  }

export { DownloadButton };
