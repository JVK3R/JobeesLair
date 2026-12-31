// ../pub-game-store/native/game/index.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: no Vikingfile capture dialog.

import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';
import { URLDialog } from '../downloads/URLDialog.jsx';
import { BrowserCaptureDialog } from '../downloads/BrowserCaptureDialog.jsx';
import { About } from './About.jsx';
import { GameFacts } from './GameFacts.jsx';
import { GameHero } from './GameHero.jsx';
import { Heading } from './Heading.jsx';
import { InstallToast, TOAST_MS } from './InstallToast.jsx';
import { MediaGallery } from './MediaGallery.jsx';
import { OptionsSheet } from './OptionsSheet.jsx';
import { DiagnosisSheet } from './DiagnosisSheet.jsx';
import { MakeRoomSheet } from '../library/MakeRoomSheet.jsx';
import { ShotViewer } from './ShotViewer.jsx';
import { usablePicture, useSonyRefused } from '../state/picture-route.js';
import { SourcePicker } from './SourcePicker.jsx';
import { VersionSheet } from './VersionSheet.jsx';
import { useT } from '../i18n/index.js';
import { featureLabel, relatedGames } from '../state/catalog.js';
import { downloadQueue } from '../state/downloads.js';
import { useLinkWatch } from '../state/links.js';
import { useNavActions } from '../state/nav.jsx';
import { GameCard, useFavoriteAction } from '../ui/GameCard.jsx';
import { colors } from '../ui/colors.js';
import { EDGE, Tag } from '../ui/joui.jsx';
import { lightGame, unlight } from '../ui/lightBar.js';
import { playNotify } from '../ui/sounds.js';
import { AnimatePresence, FocusScope, ScrollView, View } from '@ps5-react/core';
import { Later } from '../ui/later.js';

  // Below the first screenful: the pictures, story and features at the left, the details in a column beside them.
  var MAIN = 1308, SIDE = 1920 - 2 * EDGE - MAIN - 60, CARD_WIDTH2 = 178;
  function Features({ features: features2 }) {
    const t2 = useT();
    return jsxs(View, { children: [
      jsx(Heading, { children: t2("game.features") }),
      jsx(View, { style: { marginTop: 20, flexDirection: "row", flexWrap: "wrap", gap: 12 }, children: features2.map((feature) => jsx(Tag, { label: featureLabel(feature) }, feature)) })
    ] });
  }
  function Related({ games: games2, onOpenGame }) {
    const t2 = useT();
    return jsxs(View, { scrollAnchor: true, style: { marginTop: 84 }, children: [
      jsx(Heading, { children: t2("game.moreLikeThis") }),
      jsx(View, { style: { marginTop: 24, flexDirection: "row", columnGap: 24 }, children: games2.map((other) => jsx(GameCard, { game: other, width: CARD_WIDTH2, onPress: () => onOpenGame(other) }, other.id)) })
    ] });
  }
  // The related games, worked out when their turn comes (relatedGames walks the whole catalog the first time).
  function RelatedPart({ game, onOpenGame }) {
    const related = relatedGames(game);
    return related.length > 0 ? jsx(Related, { games: related, onOpenGame }) : null;
  }
  var SHADE = { position: "absolute", left: -60, right: 0, top: -128, bottom: -84, backgroundColor: `${colors.canvas}80` };
  function GameScreen({ game, download, onBack, onOpenGame }) {
    const [dialog, setDialog] = (0, useState)(null);
    const [toast, setToast] = (0, useState)(null);
    const [viewing, setViewing] = (0, useState)(null);
    const { focusLater } = useNavActions();
    const Dialog = { source: SourcePicker, options: OptionsSheet, version: VersionSheet, diagnosis: DiagnosisSheet, makeRoom: MakeRoomSheet }[dialog?.kind] ?? URLDialog;
    const about = game.about.filter((text) => text.trim());
    // Cycle 2: once Sony's picture hosts refused, their screenshots leave the strip (an empty one is not shown).
    const sonyOff = useSonyRefused();
    const shots = sonyOff ? game.shots.filter((shot) => usablePicture(shot.url) && usablePicture(shot.thumb)) : game.shots;
    // Its download links checked in the background while the page is open (state/links.js).
    useLinkWatch(game.id, game);
    (0, useEffect)(() => {
      const key = `page:${game.id}`;
      lightGame(key, game);
      return () => unlight(key);
    }, [game.id]);
    (0, useEffect)(() => {
      if (!toast) return void 0;
      playNotify();
      const timer = setTimeout(() => setToast(null), TOAST_MS);
      return () => clearTimeout(timer);
    }, [toast]);
    // A download of this game whose file link is being captured from the browser (BrowserCaptureDialog).
    const [captureJob, setCaptureJob] = (0, useState)(null);
    (0, useEffect)(() => {
      let known;
      const queued = (jobs) => jobs.filter((job2) => job2.gameId === game.id).length;
      try {
        return downloadQueue().subscribe((jobs) => {
          const count = queued(jobs);
          if (known !== void 0 && count > known) setToast("started");
          known = count;
          setCaptureJob(jobs.find((job2) => job2.gameId === game.id && job2.captureState) || null);
        });
      } catch {
        return void 0;
      }
    }, [game.id]);
    const onAction = useFavoriteAction(game);
    const back2 = () => {
      onBack();
      return true;
    };
    return /* @__PURE__ */ (0, jsx)(FocusScope, { trap: true, autoFocus: true, onBack: back2, onAction, children: /* @__PURE__ */ (0, jsxs)(View, { style: { position: "relative", flex: 1 }, children: [
      // The room dimmed behind the page, bar and all: its columns run across the brightest part of a light cover's room.
      jsx(View, { pointerEvents: "none", style: SHADE }),
      /* @__PURE__ */ (0, jsxs)(ScrollView, { style: { flex: 1 }, children: [
        jsx(GameHero, { onRequestDialog: setDialog, game, download, onDownloaded: () => setToast("complete"), below: shots.length > 0 ? "game:shots" : about.length > 0 ? "game:about" : void 0 }),
        jsxs(View, { style: { paddingHorizontal: EDGE, paddingBottom: 72 }, children: [
          !shots.length && !about.length && !game.features.length ? jsx(Later, { turn: 1, children: jsx(GameFacts, { game, width: 720 }) }) : jsxs(View, { style: { flexDirection: "row", gap: 60 }, children: [
            // 1.0: what is below the first screenful comes a part a frame after it (ui/later.js), so the frame that slides
            // the page in builds the hero and the download button only (the whole page took the console 100 to 300 ms).
            jsxs(View, { style: { width: MAIN, gap: 72 }, children: [
              shots.length > 0 ? jsx(Later, { turn: 1, children: jsx(MediaGallery, { shots, nextDown: about.length > 0 ? "game:about" : void 0, onOpen: setViewing }) }) : null,
              about.length > 0 ? jsx(Later, { turn: 2, children: jsx(About, { paragraphs: about }) }) : null,
              game.features.length > 0 ? jsx(Later, { turn: 3, children: jsx(Features, { features: game.features }) }) : null
            ] }),
            // (Its heading starts below the pictures' top edge, the one thing that shows above the fold.)
            jsx(View, { style: { width: SIDE, marginTop: shots.length ? 44 : 0 }, children: jsx(Later, { turn: 2, children: jsx(GameFacts, { game, width: SIDE }) }) })
          ] }),
          jsx(Later, { turn: 4, children: jsx(RelatedPart, { game, onOpenGame }) })
        ] })
      ] }),
      viewing === null ? null : /* @__PURE__ */ (0, jsx)(ShotViewer, { shots, start: viewing, onClose: (index) => {
        setViewing(null);
        focusLater(`game:shot:${index}`);
      } }),
      // 0.5.1: inside an AnimatePresence, so a sheet's exit (SideSheet) plays as it closes.
      /* @__PURE__ */ (0, jsx)(AnimatePresence, { children: dialog ? /* @__PURE__ */ (0, jsx)(Dialog, { ...dialog, onClose: () => {
        setDialog(null);
        focusLater(dialog.from ?? `download:${game.id}`);
      } }, dialog.kind ?? "url") : null }),
      captureJob ? /* @__PURE__ */ (0, jsx)(BrowserCaptureDialog, { job: captureJob }, captureJob.id) : null,
      /* @__PURE__ */ (0, jsx)(AnimatePresence, { children: toast ? /* @__PURE__ */ (0, jsx)(InstallToast, { game, started: toast === "started" }, toast) : null })
    ] }) });
  }

export { GameScreen };
