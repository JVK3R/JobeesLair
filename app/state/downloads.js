// ../pub-game-store/native/state/downloads.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: the queue gets the browser capture on the PS5 (its file links read out of the console's browser).
// MODIFIED: storageRoots and freeBytes read state/drives.js, which keeps the drives and their space off the
// render thread (a drive waking up froze the screen when they were asked for synchronously).
// MODIFIED: the queue's resolver gets the debrid provider (state/debrid.js), for sources sent through TorBox.
// MODIFIED (1.0.2, Experimental): the queue's Downloads and Packages go through the download service while "Keep
// downloading when the app is closed" is on (state/download-service.js); off, they are the engine's own, unchanged.

import { t } from '../i18n/core.js';
import { getGame } from './catalog.js';
import { DATA_DIR } from './data-dir.js';
import { BUSY, createDownloadQueue } from './download-queue.js';
import { createDownloadService } from './download-service.js';
import { speedLimitNow } from './speed-limit.js';
import { createSourceResolver } from './download-sources.js';
import { debridResolver, debridSource, debridSupports, torboxClient } from './debrid.js';
import { recordCapture } from './capture-hosts.js';
import { createMockDownloadQueue } from './mock-download-queue.js';
import { freeBytes, storageRoots } from './drives.js';
import { createShadowClient, createShadowMountProbe } from './shadowmount.js';
import { createMountMonitor, mountMonitor } from './mount-monitor.js';
import { createPlaytime, playtimeStore } from './playtime.js';
import { parseStamp } from './clock.js';
import { deviceFacts } from './device.js';
import { OLD_TITLE_ID } from './title-migration.js';
import { TITLE_ID, VERSION } from '../version.js';
import { autoContinueParts } from './auto-continue.js';
import { online } from './online.js';
import { connectionLimitNow } from './connection-limit.js';
import { Archives, BrowserCapture, DeviceInfo, DownloadFormats, Downloads, FileSystem, Http, Linking, Notifications, Packages, Payloads, Platform, Power } from '@ps5-react/core';

  var instance;
  // Jobee'sLair's own launches (this version's title ID, and the one 0.4.0 and Overdrive use) are not games played.
  var OWN_TITLES = [TITLE_ID, OLD_TITLE_ID];
  var mocked = () => Platform.OS !== "ps5" && FileSystem.exists(`${DATA_DIR}/mock-downloads`);
  var stateDir = Platform.OS === "ps5" ? `/data/ps5-react/${TITLE_ID}/queue` : void 0;
  var utcOffset = (ms) => {
    try {
      return DeviceInfo.utcOffset(ms);
    } catch {
      return 0;
    }
  };
  // Hours played per title, beside the queue (whose ShadowMount log reads feed it).
  var playtime = playtimeStore(() => createPlaytime({ fs: FileSystem, file: `${stateDir ?? DATA_DIR}/playtime.json`, offsetMinutes: utcOffset }));
  // ShadowMount's mounts and each game's health, asked in the background (never behind a download).
  if (Platform.OS === "ps5") mountMonitor(() => createMountMonitor({
    client: createShadowClient({ http: Http, transferring: () => downloadQueue().transferring?.() ?? false, quiet: (reason, work) => downloadQueue().quietNetwork(reason, work) }),
    fs: FileSystem,
    parse: (value) => parseStamp(value, utcOffset(Date.now())),
    onLaunch: (title, at) => !OWN_TITLES.includes(title) && playtime.played(title, at)
  }));
  // 1.0.2: the download service (Experimental, off by default), and the queue's count of downloads still waiting.
  var serviceInstance;
  var downloadService = () => serviceInstance ?? (serviceInstance = createDownloadService({
    fs: FileSystem,
    http: Http,
    payloads: Payloads,
    platform: Platform.OS,
    version: VERSION,
    title: TITLE_ID,
    folder: `/data/ps5-react/${TITLE_ID}/service`,
    // The list the app's engine merged at launch (console + Mozilla), else the console's own.
    caPath: () => FileSystem.exists(`/data/ps5-react/${TITLE_ID}/cacert-merged.pem`) ? `/data/ps5-react/${TITLE_ID}/cacert-merged.pem` : "-",
    rateLimit: () => speedLimitNow() * 1024 ** 2,
    // Every download with work still coming by itself (queue workCount): queued, active, between parts, waiting for
    // its own next try. The service never turns the console off while the app says there is any.
    pending: () => instance ? workCount(instance) : 0,
    randomHex: (bytes) => typeof Downloads.randomHex === "function" ? Downloads.randomHex(bytes) : null,
    t
  }));
  // The queue's own count (download-queue.js workCount); the mock queue has none, so its busy jobs count.
  var workCount = (queue) => typeof queue.workCount === "function" ? queue.workCount() : queue.snapshot().filter((job2) => BUSY.includes(job2.state)).length;
  var watched = false;
  function watchWhenDone(queue) {
    if (watched || !queue.subscribe) return;
    watched = true;
    // With background downloads on, the service is looked for (or started) a moment after launch, so Settings shows it.
    if (downloadService().enabled()) setTimeout(() => downloadService().ensure().catch?.(() => {}), 8e3);
    let last = "";
    queue.subscribe(() => {
      const count = workCount(queue);
      const key = String(count);
      if (key === last) return;
      last = key;
      downloadService().queueChanged(count > 0).catch?.((error2) => console.log(`[downloads] when done: ${error2?.message}`));
    });
  }
  var createdQueue = () => instance ?? (instance = mocked() ? createMockDownloadQueue() : createDownloadQueue({
    fs: FileSystem,
    archives: Archives,
    downloads: Platform.OS === "ps5" ? downloadService().downloads(Downloads) : Downloads,
    http: Http,
    formats: DownloadFormats,
    dataDir: FileSystem.dataDir,
    stateDir,
    platform: Platform.OS,
    notifications: Notifications,
    power: Power,
    linking: Linking,
    browserCapture: Platform.OS === "ps5" ? BrowserCapture : null,
    onCapture: recordCapture,
    sources: createSourceResolver({ http: Http, debrid: debridResolver }),
    packages: Platform.OS === "ps5" ? downloadService().packages(Packages) : Packages,
    // 1.0.2: "Install packages while they download" (Experimental) is offered while this is on.
    streamInstall: () => downloadService().streamOn(),
    // 1.0.2 Pre Release 5: a new link for a file from the player's TorBox (My files) on Retry or Resume.
    relinkPersonal: (file, { signal } = {}) => torboxClient().getUnrestrictedLink(file.kind, file.id, file.fileId, { signal }),
    releasesOf: (id) => getGame(id)?.releases || [],
    firmware: () => deviceFacts().firmware,
    playtime,
    autoContinue: autoContinueParts,
    // 0.5.4: each launch learned goes to the players' numbers (state/online.js; only with stats on).
    onLaunch: (title, report) => !OWN_TITLES.includes(title) && online().launched({ title, ...report }),
    // 1.0.2: with TorBox set up, a host page it takes goes through it on its own.
    preferDebrid: (release) => debridSupports(release) ? debridSource(release) : null,
    // 1.0.2: the player's cap on connections (Settings).
    maxConnections: connectionLimitNow
  }));
  // 0.5.4: the first time with stats on, the launches known from before go to the players' numbers too.
  function reportPastLaunches() {
    try {
      online().launchedBefore((downloadQueue().launchHistory?.() ?? []).filter((report) => !OWN_TITLES.includes(report.title)));
    } catch (error2) {
      console.log(`[downloads] past launches not kept to send: ${error2?.message}`);
    }
  }
  var shadowMountUp = Platform.OS === "ps5" ? createShadowMountProbe({ http: Http, now: Date.now }) : async () => true;
  function driveName(root2) {
    if (root2 === "/data") return t("drives.internal");
    const mount = /^\/mnt\/(usb|ext)(\d+)$/.exec(root2);
    if (!mount) return t("drives.thisDevice");
    return t(mount[1] === "usb" ? "drives.usb" : "drives.extended", { number: String(Number(mount[2]) + 1) });
  }

  // The queue, once made, also tells the service when it is done (for "When downloads finish").
  function downloadQueue() {
    const queue = createdQueue();
    if (Platform.OS === "ps5") watchWhenDone(queue);
    return queue;
  }

export { downloadQueue, downloadService, driveName, freeBytes, reportPastLaunches, shadowMountUp, storageRoots };
