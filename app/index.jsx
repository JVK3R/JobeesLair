// ../pub-game-store/native/index.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: Jobee'sLair; catalog feeds refresh in the background once the store is up.
// MODIFIED: the phone companion starts with the store when Settings left it on.
// MODIFIED: pages run from under the floating top island to above the button hints (PAGE_TOP, PAGE_BOTTOM).
// MODIFIED (1.0.2 Pre Release 8): one shot from launch to store (ui/entrance/): the boot film, the terms every launch shows beside the
// mark, and, once the player accepts them, the store mounted in the dark and entered through the mark.
// MODIFIED (0.5.0 Pre Release 4): a one-time "What's new" panel (ui/WhatsNew.jsx) and the screen saver
// (ui/ScreenSaver.jsx) sit over the whole app.
// MODIFIED: the DualSense status light follows the download queue (ui/lightBar.js), and a theme chosen in
// Settings redraws the store in its accent when Settings closes (the store is keyed on the theme epoch).

import { jsx, jsxs } from 'react/jsx-runtime';
import { memo, useEffect, useState } from 'react';
import { AppRegistry, FileSystem, FocusScope, Platform, ReleaseImages, View, motion, useFocusActions } from '@ps5-react/core';
// First of the app's own imports: the earlier version's files are carried over before any module reads one.
import { migrationLog } from './state/title-migration-run.js';
// Second: light motion on the PS4 is set before anything animates.
import { LIGHT } from './ui/light-motion.js';
import { BrowsePage } from './browse/BrowsePage.jsx';
import { DownloadsScreen } from './downloads/DownloadsScreen.jsx';
import { FilesScreen } from './files/FilesScreen.jsx';
import { LibraryScreen } from './library/LibraryScreen.jsx';
import { HomebrewScreen } from './homebrew/HomebrewScreen.jsx';
import { HomebrewApp } from './homebrew/HomebrewApp.jsx';
import { SettingsScreen } from './ui/Settings.jsx';
import { startHomebrewRefresh } from './state/homebrew-store.js';
import { GameScreen } from './game/index.jsx';
import { LocaleProvider, useLocale } from './i18n/index.js';
import { SearchScreen } from './search/index.jsx';
import { getGame, warmCovers } from './state/catalog.js';
import { refreshFeeds } from './state/feeds.js';
import { startCompanionIfEnabled } from './companion/service.js';
import { startSandboxSweeper } from './state/sandbox-sweeper.js';
import { refreshDrives } from './state/drives.js';
import { downloadQueue, reportPastLaunches } from './state/downloads.js';
import { colors, useThemeEpoch } from './ui/colors.js';
import { watchQueue } from './ui/lightBar.js';
import { startInstaller, startUpdateChecks } from './state/update.js';
import { startOnline, watchInstalls } from './state/online.js';
import { startSharedLinks } from './state/links.js';
import { applySpeedLimit } from './state/speed-limit.js';
import { installLogger } from './services/logger.js';
import { TITLE_ID, VERSION } from './version.js';
import { HOMEBREW_ONLY } from './edition.js';
import { deviceFacts } from './state/device.js';
import { NavProvider, useIsImmersive, useNavActions, useNavState } from './state/nav.jsx';
import { StoreFreeze, StoreProvider } from './state/store.jsx';
import { Header } from './ui/Header.jsx';
import { Legend } from './ui/Legend.jsx';
import { Entrance } from './ui/entrance/Entrance.jsx';
import { end as endEntrance, enter as enterStore, live as entranceLive } from './ui/entrance/lair.js';
import { laterReady } from './ui/later.js';
import { UpdateDialog } from './ui/UpdateDialog.jsx';
import { AutoReportAsk } from './ui/AutoReportAsk.jsx';
import { UpdateGuardAsk } from './ui/UpdateGuardAsk.jsx';
import { checkSystemUpdate } from './state/update-guard.js';
import { refreshInstalled, setInstalledSource } from './state/installed-titles.js';
import { refreshHomePicture } from './state/home-picture.js';
import { startAutoReports } from './state/bug-report.js';
import { ScreenSaver } from './ui/ScreenSaver.jsx';
import { WhatsNew } from './ui/WhatsNew.jsx';
import { AnnouncementBar } from './ui/AnnouncementBar.jsx';
import { Room } from './ui/Room.jsx';
import { useInterfaceHaptics } from './ui/haptics.js';
import { useInterfaceSounds } from './ui/sounds.js';
import './state/picture-route.js';

  function Screen({ screen: screen2 }) {
    const { openGame, pop, push } = useNavActions();
    const openCard = (game) => openGame(game.id, `card:${game.id}`);
    if (screen2.name === "game") return /* @__PURE__ */ (0, jsx)(GameScreen, { game: getGame(screen2.id), download: screen2.download, onBack: pop, onOpenGame: openCard });
    if (screen2.name === "downloads") return /* @__PURE__ */ (0, jsx)(DownloadsScreen, { onBack: pop, onOpenGame: openGame });
    // The Files section opens on the library (the games); its files are one level down ("storage").
    if (screen2.name === "files") return /* @__PURE__ */ (0, jsx)(LibraryScreen, { onBack: pop, onOpenGame: openGame });
    if (screen2.name === "storage") return /* @__PURE__ */ (0, jsx)(FilesScreen, { onBack: pop });
    // The Homebrew section and one app's page in it (homebrew/).
    if (screen2.name === "homebrew") return /* @__PURE__ */ (0, jsx)(HomebrewScreen, { onBack: pop, onOpenApp: (id, from) => push({ name: "homebrew-app", id }, from) });
    if (screen2.name === "homebrew-app") return /* @__PURE__ */ (0, jsx)(HomebrewApp, { id: screen2.id, onBack: pop });
    // Settings, a section since 0.5.0 Pre Release 3.
    if (screen2.name === "settings") return /* @__PURE__ */ (0, jsx)(SettingsScreen, { onBack: pop });
    return /* @__PURE__ */ (0, jsx)(SearchScreen, { onBack: pop, onOpenGame: openCard });
  }
  // Pages start under the top island (Header.jsx: 24 from the top, 80 tall) with a gap, and end above
  // the button hints (Legend, 60 tall). 0.5.2: while announcements are up, they start under their bar too, and
  // glide there when it comes or goes (ui/AnnouncementBar.jsx, usePageGlide).
  // 1.0.2: Browse is laid out on the whole screen, as the PS4 app's pages are.
  var PAGE_TOP = 128, PAGE_BOTTOM = 84;
  // CURTAIN_MS only covers an entrance that never ends by itself: the scene is let go and the store is there.
  var CURTAIN_MS = 6e3;
  // The store's first frame, and the covers already on disk, before the door opens on it.
  var READY_MS = 140;
  // A screen slides in over the one it replaces: the full-screen container is translated, never faded or
  // scaled (a full-screen fade repaints every frame of it).
  var SCREEN_FADE = { type: "tween", duration: 0.32, ease: [0.22, 1, 0.36, 1] };
  // While another page is up, the store's art goes (ReleaseImages): the engine registers at most 256
  // images, and the Homebrew section alone draws a few dozen.
  function BrowseLayer({ shown }) {
    return /* @__PURE__ */ (0, jsx)(View, { style: shown ? { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } : { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, display: "none" }, children: /* @__PURE__ */ (0, jsx)(ReleaseImages, { when: !shown, children: /* @__PURE__ */ (0, jsx)(StoreFreeze, { frozen: !shown, children: /* @__PURE__ */ (0, jsx)(FocusScope, { focusKey: "page", autoFocus: true, inert: !shown, children: /* @__PURE__ */ (0, jsx)(BrowsePage, {}) }) }) }) });
  }
  // Any other page. It slides in over the one it replaces, and glides with the announcement bar; an immersive one
  // covers the whole screen (the bar is not shown then) and stays put.
  function ScreenFrame({ immersive, children }) {
    return jsx(motion.View, { initial: { x: 56 }, animate: { x: 0 }, transition: SCREEN_FADE, style: immersive ? { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } : { position: "absolute", left: 0, right: 0, top: PAGE_TOP, bottom: PAGE_BOTTOM }, children });
  }
  // 1.0: the root re-renders on every push and pop (it reads the navigation's top), and each of these re-rendered with it:
  // the whole Browse layer behind a game page, the legend, the bar, the dialogs and the screen saver, none of which
  // takes anything from the root but `shown` / `screen`. Each reads what it shows through its own hooks, so it still
  // updates when that changes.
  var RoomShown = memo(Room);
  var BrowseLayerShown = memo(BrowseLayer);
  var LegendShown = memo(Legend);
  var AnnouncementBarShown = memo(AnnouncementBar);
  var UpdateDialogShown = memo(UpdateDialog);
  var AutoReportAskShown = memo(AutoReportAsk);
  var UpdateGuardAskShown = memo(UpdateGuardAsk);
  var WhatsNewShown = memo(WhatsNew);
  var ScreenSaverShown = memo(ScreenSaver);
  var WARM_DELAY_MS = 3e3;
  // After the covers warm: a feed's new copy is only read at the next launch, so nothing here waits on it.
  var FEEDS_DELAY_MS = 8e3;
  function App() {
    useInterfaceSounds();
    useInterfaceHaptics();
    // 0.5.1: the homebrew-only edition has no catalog to warm, no feeds and no phone companion.
    (0, useEffect)(() => {
      if (HOMEBREW_ONLY) return void 0;
      const id = setTimeout(warmCovers, WARM_DELAY_MS);
      return () => clearTimeout(id);
    }, []);
    (0, useEffect)(() => {
      if (HOMEBREW_ONLY) return void 0;
      const id = setTimeout(() => void refreshFeeds(), FEEDS_DELAY_MS);
      return () => clearTimeout(id);
    }, []);
    (0, useEffect)(() => HOMEBREW_ONLY ? void 0 : startCompanionIfEnabled(), []);
    // The drives and their space are read once at launch, on the probe worker, so the first screen that
    // wants them finds them in the cache.
    (0, useEffect)(() => {
      void refreshDrives();
    }, []);
    // The light bar watches the queue from launch; a queue that cannot start leaves it breathing idle.
    (0, useEffect)(() => watchQueue((listener) => downloadQueue().subscribe(listener)), []);
    // 0.5.5: the logs go by themselves when something fails or the run before crashed, once the player says yes
    // (state/bug-report.js; the first failure asks, ui/AutoReportAsk.jsx).
    (0, useEffect)(() => HOMEBREW_ONLY ? void 0 : startAutoReports(downloadQueue()), []);
    // And each game installed, or not, for the dashboard, with stats on (state/online.js watchInstalls).
    (0, useEffect)(() => HOMEBREW_ONLY ? void 0 : watchInstalls(downloadQueue()), []);
    // 0.5.5: the dead links other players found, asked for once, a while after launch (state/shared-links.js).
    (0, useEffect)(() => {
      if (HOMEBREW_ONLY) return void 0;
      const id = setTimeout(startSharedLinks, 25e3);
      return () => clearTimeout(id);
    }, []);
    // 1.0.2: a system update the console downloaded is offered for deleting, once per file (state/update-guard.js).
    (0, useEffect)(() => {
      if (Platform.OS !== "ps5") return void 0;
      const id = setTimeout(() => checkSystemUpdate(FileSystem), 6e3);
      return () => clearTimeout(id);
    }, []);
    // 1.0.2: the console's installed games (state/installed-titles.js), read once a while after launch.
    (0, useEffect)(() => {
      if (Platform.OS !== "ps5" || HOMEBREW_ONLY) return void 0;
      setInstalledSource(FileSystem);
      const id = setTimeout(() => refreshInstalled({ force: true }), 12e3);
      return () => clearTimeout(id);
    }, []);
    // 1.0.2: this version's picture on the console's home screen (state/home-picture.js); an update alone never changes it.
    (0, useEffect)(() => {
      if (Platform.OS !== "ps5") return void 0;
      const id = setTimeout(() => void refreshHomePicture(FileSystem, TITLE_ID), 2e4);
      return () => clearTimeout(id);
    }, []);
    // The update check: once at launch (after the store is up), then every 24 hours.
    (0, useEffect)(() => startUpdateChecks(), []);
    // The Homebrew section's live index, fetched once a while after launch (state/homebrew-store.js).
    (0, useEffect)(() => startHomebrewRefresh(), []);
    // 0.5.2: the live count, announcements and (unless turned off) the anonymous stats (state/online.js).
    (0, useEffect)(() => {
      // 0.5.4: launches known from before go to the players' numbers, once (state/downloads.js).
      reportPastLaunches();
      return startOnline(() => downloadQueue().transferring?.() ?? false);
    }, []);
    const { top } = useNavState();
    const onBrowse = top.name === "browse";
    const key = top.name === "game" ? `game:${top.id}` : top.name === "homebrew-app" ? `homebrew-app:${top.id}` : top.name;
    const immersive = useIsImmersive();
    const { rtl } = useLocale();
    return (
      // Arabic and Urdu mirror every row and right-align every paragraph from here.
      /* @__PURE__ */ (0, jsxs)(View, { style: [{ width: 1920, height: 1080, backgroundColor: colors.canvas }, { direction: rtl ? "rtl" : "ltr" }], children: [
        jsx(RoomShown, {}),
        /* @__PURE__ */ (0, jsxs)(Header, { children: [
          HOMEBREW_ONLY ? null : /* @__PURE__ */ (0, jsx)(BrowseLayerShown, { shown: onBrowse }),
          onBrowse ? null : (
            // No background of its own: the root's canvas shows through, so a screen change does not
            // fill the whole screen twice. `screen` lets the header's Down return to where it was left.
            jsx(ScreenFrame, { immersive, children: /* @__PURE__ */ (0, jsx)(FocusScope, { focusKey: "screen", children: /* @__PURE__ */ (0, jsx)(Screen, { screen: top }) }) }, key)
          ),
          immersive ? null : /* @__PURE__ */ (0, jsx)(LegendShown, { screen: top.name }),
          immersive ? null : jsx(AnnouncementBarShown, {}),
          /* @__PURE__ */ (0, jsx)(UpdateDialogShown, {}),
          HOMEBREW_ONLY ? null : /* @__PURE__ */ (0, jsx)(AutoReportAskShown, {}),
          /* @__PURE__ */ (0, jsx)(UpdateGuardAskShown, {})
        ] }),
        // 0.5.0 Pre Release 4: the one-time What's new, and the screen saver over everything.
        HOMEBREW_ONLY ? null : /* @__PURE__ */ (0, jsx)(WhatsNewShown, {}),
        HOMEBREW_ONLY ? null : /* @__PURE__ */ (0, jsx)(ScreenSaverShown, {})
      ] })
    );
  }
  // Nothing in the store could take focus while it was inert: once the camera is through, the page's own first stop has it.
  function Arrive({ curtain }) {
    const { focus } = useFocusActions();
    (0, useEffect)(() => {
      if (!curtain) focus(HOMEBREW_ONLY ? "screen" : "page");
    }, [curtain]);
    return null;
  }
  // The entrance owns the screen until its terms are accepted: the store is mounted by its `onDone`, so no page, cover
  // or catalog work happens underneath it.
  function Boot() {
    const [booted, setBooted] = (0, useState)(false);
    // Up until the camera is through the mark; without a GPU scene the store comes up right after the terms. Until then
    // the store takes no presses: one more X on Accept opened the game in focus before anyone had seen it.
    const [curtain, setCurtain] = (0, useState)(true);
    const theme = useThemeEpoch();
    // This build says it started right away (state/update.js startInstaller): after an update the updater
    // waits for that, and the startup notice below can stay up for as long as the player likes.
    // The debug log (services/logger.js) opens first, so everything after it, the speed limit included, is in it.
    (0, useEffect)(() => {
      let facts = {};
      try {
        // Cycle 2: the true firmware once the sandbox sweeper has said it, and the engine's SDK reading beside it.
        facts = { version: VERSION, firmware: deviceFacts().firmware ?? "unknown", sdk: deviceFacts().sdkFirmware ?? "unknown" };
      } catch {
      }
      installLogger(facts);
      // What the title-ID migration did as the app loaded, now that the debug log is open.
      for (const line of migrationLog) console.log(line);
    }, []);
    // MODIFIED (0.5.0 Pre Release 4): the helper that clears this app's sandbox once it closes, so
    // ShadowMount+ can let go of the title (state/sandbox-sweeper.js). 0.5.3: from here, as the app starts,
    // not from the store: a launch closed before the store had been up 8 s was never cleared.
    (0, useEffect)(() => startSandboxSweeper(), []);
    (0, useEffect)(() => startInstaller(), []);
    // The saved download speed limit, handed to the engine before any download starts.
    (0, useEffect)(() => applySpeedLimit(), []);
    (0, useEffect)(() => {
      if (!booted) return void 0;
      if (!entranceLive()) {
        setCurtain(false);
        return void 0;
      }
      const lift = () => {
        endEntrance();
        setCurtain(false);
      };
      // The scene ends itself as the camera arrives; until it has, however slowly it was drawn, the store waits.
      let watch = null;
      const ids = [setTimeout(() => {
        enterStore();
        watch = setInterval(() => {
          if (entranceLive()) return;
          clearInterval(watch);
          setCurtain(false);
        }, 33);
      }, READY_MS), setTimeout(lift, CURTAIN_MS)];
      return () => {
        ids.forEach(clearTimeout);
        clearInterval(watch);
      };
    }, [booted]);
    // 0.5.3: once the entrance is over, the store's parts below its first screenful are built (ui/later.js).
    (0, useEffect)(() => {
      if (booted && !curtain) laterReady();
    }, [booted, curtain]);
    return /* @__PURE__ */ (0, jsx)(View, { style: { width: 1920, height: 1080, backgroundColor: colors.canvas }, children: booted
      ? [/* @__PURE__ */ (0, jsx)(View, { style: { width: 1920, height: 1080 }, children: /* @__PURE__ */ (0, jsx)(LocaleProvider, { children: /* @__PURE__ */ (0, jsx)(StoreProvider, { children: /* @__PURE__ */ (0, jsx)(NavProvider, { children: /* @__PURE__ */ (0, jsx)(FocusScope, { focusKey: "store", autoFocus: true, inert: curtain, children: [/* @__PURE__ */ (0, jsx)(App, {}, "app"), /* @__PURE__ */ (0, jsx)(Arrive, { curtain }, "arrive")] }) }) }) }) }, `store:${theme}`)]
      : /* @__PURE__ */ (0, jsx)(Entrance, { onDone: () => setBooted(true) }, "entrance") });
  }
  AppRegistry.registerComponent("jobeeslair", () => () => /* @__PURE__ */ (0, jsx)(Boot, {}));
