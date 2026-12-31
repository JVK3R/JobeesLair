// 1.0.2 (Experimental, off by default): the app's side of the download service (download-service.elf,
// ps5-react/native/ps5/payloads/service/), which carries downloads on while the app is closed or a game runs.
//
// The split: the download queue (state/download-queue.js) still decides everything. Only its two engine calls change:
// with "Keep downloading when the app is closed" on, `downloads.enqueue` and `packages.install` (and installStream, for
// "Install packages while they download") go to the service over 127.0.0.1 instead of the app's own engine. The tasks
// they return look exactly like the engine's (snapshot, subscribe, done, cancel), so the queue cannot tell them apart.
// Whatever goes wrong before the service took a job (no payload loader, the service refused it, it stopped answering
// part-way) falls back to the app's own engine with the same options: the same transfer code on both sides keeps the
// same checkpoint, so a download carries on from where either left it.
//
// The service is started through the payload loader like the app's other payloads, with a random token the app keeps
// in settings.json and writes to <service folder>/token; every request carries it. A service of another version (an
// older app's) is replaced: the new one asks it to hand over (its transfers keep their checkpoints) and takes the port.
//
// Also here: "When downloads finish" (stay on, rest mode, power off), which only a payload can do: with the service off
// the app starts it just for that once its queue is done.

import { loadList, saveList } from './saved.js';
import { log } from '../services/logger.js';

  var PORT = 34200;
  var PROTOCOL = 1;
  var ELF = "/app0/download-service.elf";
  var SETTINGS = "settings.json";
  var POLL_MS = 500;
  // Polls in a row that may fail (the service busy handing over, say) before a task falls back to the app's engine.
  var FAILURES = 20;
  var WHEN_DONE = ["none", "rest", "off"];
  // 1.0.2 Pre Release 4: the engine's refusal of a partial file another writer holds (network.hpp PARTIAL_IN_USE): the
  // service still stopping it, or an older one handing over. The app's engine asks again each second for two minutes.
  var IN_USE = /partial file is in use by another download/;
  var LOCK_WAIT_MS = 1e3, LOCK_TRIES = 120;
  var TERMINAL = ["completed", "failed", "cancelled", "paused"];
  // The engine's own snapshot of a task the service runs.
  var engineSnapshot = (s, destination) => ({
    id: s.id,
    destination,
    state: s.state === "installing" ? "installing" : s.state,
    received: s.received ?? 0,
    written: s.written ?? 0,
    total: s.total ?? null,
    bytesPerSecond: s.bytesPerSecond ?? 0,
    connections: s.connections ?? 0,
    retries: s.retries ?? 0,
    bufferedBytes: 0,
    ...s.status !== void 0 && { status: s.status },
    ...s.contentId !== void 0 && { contentId: s.contentId },
    ...s.needsLink !== void 0 && { needsLink: s.needsLink, served: s.served ?? 0, fetched: s.fetched ?? 0, relinks: s.relinks ?? 0 },
    ...s.error ? { error: s.error } : {}
  });
  function hex(random, bytes) {
    let out = "";
    for (let i = 0; i < bytes; i++) out += Math.floor(random() * 256).toString(16).padStart(2, "0");
    return out;
  }
  /**
   * @param {object} options
   * @param {object} options.fs FileSystem
   * @param {object} options.http Http (requests to 127.0.0.1)
   * @param {object} options.payloads Payloads (send the ELF to the loader)
   * @param {string} options.platform Platform.OS; the service is the PS5's only
   * @param {string} options.version the app's version (VERSION): a service of another one is replaced
   * @param {string} options.title the title ID
   * @param {string} options.folder the service's folder (its state, token, answer and log)
   * @param {() => string} [options.caPath] the certificate file the app's engine uses ("-" for the console's own)
   * @param {{load: () => object, save: (settings: object) => void}} [options.settings] settings.json
   * @param {() => number} [options.rateLimit] bytes per second, 0 for none (the speed limit)
   * @param {() => number} [options.pending] downloads in the app's queue with work still coming by themselves (queue workCount, for "When downloads finish")
   * @param {(bytes: number) => string | null} [options.randomHex] the engine's cryptographic random hex (Downloads.randomHex)
   * @param {(key: string, values?: object) => string} [options.t]
   */
  function createDownloadService({
    fs,
    http,
    payloads,
    platform,
    version,
    title,
    folder,
    caPath = () => "-",
    settings = { load: () => loadList(SETTINGS, "settings"), save: (value) => saveList(SETTINGS, "settings", value) },
    rateLimit = () => 0,
    pending = () => 0,
    t = (key) => key,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random = Math.random,
    // 1.0.2 Pre Release 4: the engine's cryptographic source (Downloads.randomHex), hex or null; `random` only without one.
    randomHex = () => null,
    now = Date.now,
    port = PORT,
    say = (line) => log("service", line)
  }) {
    const listeners = new Set();
    let status = { state: "off", version: "", error: "" };
    let checkedAt = 0, starting = null, sentLimit = null, sentWhenDone = "";
    const read = () => settings.load() || {};
    const flag = (name) => read()[name] === true;
    const enabled = () => platform === "ps5" && flag("backgroundDownloads");
    const streamOn = () => platform === "ps5" && flag("streamInstall");
    const whenDone = () => WHEN_DONE.includes(read().whenDone) ? read().whenDone : "none";
    const changed = () => {
      for (const listener of [...listeners]) {
        try {
          listener(status);
        } catch (error) {
          console.log(`[download-service] listener: ${error.message}`);
        }
      }
    };
    const setStatus = (next) => {
      status = { ...status, ...next };
      changed();
    };
    const freshToken = () => {
      let secure = null;
      try {
        secure = randomHex(16);
      } catch {
      }
      return typeof secure === "string" && /^[0-9a-f]{32}$/.test(secure) ? secure : hex(random, 16);
    };
    function token() {
      const saved = read().serviceToken;
      if (typeof saved === "string" && /^[0-9a-f]{32}$/.test(saved)) return saved;
      const fresh = freshToken();
      settings.save({ ...read(), serviceToken: fresh });
      return fresh;
    }
    async function call(method, path, body) {
      const response = await http.request(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { "X-JL-Token": token(), "Content-Type": "application/json" },
        body: body === void 0 ? void 0 : JSON.stringify(body),
        maxBytes: 1024 * 1024,
        followRedirects: false
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
      }
      return { status: response.status, data };
    }
    async function hello() {
      try {
        return await call("GET", "/v1/hello");
      } catch {
        return null;
      }
    }
    function readAnswer() {
      try {
        const path = `${folder}/answer.txt`;
        return fs.exists(path) ? String(fs.readFile(path)).trim() : "";
      } catch {
        return "";
      }
    }
    async function launch() {
      try {
        fs.mkdir(folder, { recursive: true });
        // A new token for each service started (so once a boot at the least): the running one reads it here too.
        const fresh = freshToken();
        settings.save({ ...read(), serviceToken: fresh });
        fs.writeFile(`${folder}/token`, `${fresh}\n`);
        if (fs.exists(`${folder}/answer.txt`)) fs.remove(`${folder}/answer.txt`);
      } catch (error) {
        return { ok: false, error: error.message };
      }
      const request = ["JLS1", String(PROTOCOL), version, token(), folder, caPath() || "-", title, String(port)].join("\n") + "\n";
      // Off the moment of the press: the send is a quick local copy, but it blocks the thread it runs on.
      await wait(50);
      let sent;
      try {
        sent = payloads.send(ELF, { request, answer: false });
      } catch (error) {
        return { ok: false, error: error.message };
      }
      if (!sent?.ok) return { ok: false, error: sent?.error || "not sent" };
      for (let waited = 0; waited < 40; waited++) {
        await wait(250);
        const answer = readAnswer();
        if (answer) return { ok: true, answer };
      }
      return { ok: false, error: "no answer" };
    }
    /** Starts the service, or finds this version running. True when it takes jobs. */
    async function ensure({ force = false } = {}) {
      if (platform !== "ps5") return false;
      if (!force && status.state === "running" && now() - checkedAt < 30e3) return true;
      if (starting) return starting;
      starting = (async () => {
        let reply = await hello();
        if (reply?.status === 401) {
          // The service has another token: the app's copy may be newer than what it read; written again.
          try {
            fs.mkdir(folder, { recursive: true });
            fs.writeFile(`${folder}/token`, `${token()}\n`);
          } catch {
          }
          await wait(1100);
          reply = await hello();
        }
        const theirs = reply?.status === 200 ? reply.data : null;
        if (theirs && theirs.protocol === PROTOCOL && theirs.version === version && !theirs.handingOver) {
          checkedAt = now();
          setStatus({ state: "running", version: theirs.version, error: "" });
          return true;
        }
        setStatus({ state: "starting", error: "" });
        const launched = await launch();
        if (!launched.ok) {
          setStatus({ state: "failed", error: launched.error });
          say(`not started: ${launched.error}`);
          return false;
        }
        say(`answered: ${launched.answer}`);
        const [word, which] = launched.answer.split(" ");
        if (word === "error") {
          setStatus({ state: "failed", error: launched.answer.slice(6) });
          return false;
        }
        reply = await hello();
        const running = reply?.status === 200 ? reply.data : null;
        if (!running || running.protocol !== PROTOCOL) {
          setStatus({ state: "failed", error: reply ? `HTTP ${reply.status}` : "no answer" });
          return false;
        }
        checkedAt = now();
        // "busy": an older one finishing an install keeps the port; it is used (same protocol) and replaced later.
        setStatus({ state: word === "busy" ? "older" : "running", version: running.version || which || "", error: "" });
        return true;
      })().finally(() => {
        starting = null;
      });
      return starting;
    }
    async function limit() {
      const bytes = Math.max(0, Math.floor(rateLimit() || 0));
      if (bytes === sentLimit) return;
      try {
        if ((await call("POST", "/v1/limit", { bytesPerSecond: bytes })).status === 200) sentLimit = bytes;
      } catch {
      }
    }
    // ---- Tasks ----------------------------------------------------------------------------------------------------
    // One task the service runs (or, failing that, the app's engine): `start` posts it and gives the service's job,
    // `path` is where its snapshots are read, `fallback` makes the app engine's task with the same options.
    function serviceTask({ call: name, destination, start, path, fallback }) {
      let snapshot = Object.freeze({ id: 0, destination, state: "queued", received: 0, written: 0, total: null, bytesPerSecond: 0, connections: 0, retries: 0, bufferedBytes: 0 });
      const subscribers = new Set();
      let resolve, reject;
      const done = new Promise((ok, no) => {
        resolve = ok;
        reject = no;
      });
      done.catch(() => {});
      let remote = null, local = null, cancelled = false, finished = false;
      const emit = (next) => {
        snapshot = Object.freeze({ ...next, destination });
        for (const listener of [...subscribers]) {
          try {
            listener(snapshot);
          } catch (error) {
            console.error("Download progress listener failed:", error);
          }
        }
      };
      const finish = (ok, value) => {
        if (finished) return;
        finished = true;
        subscribers.clear();
        if (ok) resolve(value);
        else reject(value);
      };
      const failure = (state, error) => {
        const failed = new Error(`${name}${destination ? ` ${destination}` : ""}: ${error || state}`);
        if (state === "cancelled" || state === "paused") failed.name = "AbortError";
        return failed;
      };
      // The app's engine takes the task. One writer per partial: while the service (or an older one handing over) still
      // has the file open, the engine refuses it (IN_USE) and nothing is written; it is asked again until let go.
      const useLocal = (reason) => {
        if (finished) return;
        say(`${name} ${destination}: the app's own engine takes it (${reason})`);
        let tries = 0;
        const begin = () => {
          let mine;
          try {
            mine = local = fallback();
          } catch (error) {
            return finish(false, error);
          }
          if (cancelled) mine.cancel();
          mine.subscribe((next) => {
            if (!finished && local === mine && !(next?.state === "failed" && IN_USE.test(next.error || ""))) emit(next);
          });
          mine.done.then((value) => finish(true, value), async (error) => {
            if (cancelled || finished || !IN_USE.test(error?.message || "") || ++tries > LOCK_TRIES) return finish(false, error);
            if (tries === 1) say(`${name} ${destination}: the service still has the file; waiting for it to let go`);
            await wait(LOCK_WAIT_MS);
            if (cancelled) return finish(false, failure("cancelled"));
            begin();
          });
        };
        begin();
      };
      (async () => {
        let job = null;
        try {
          if (!(await ensure())) return useLocal(status.error || "the service is not running");
          await limit();
          const reply = await start();
          if (reply.status !== 200 || !reply.data?.id) return useLocal(reply.data?.error || `HTTP ${reply.status}`);
          job = reply.data;
        } catch (error) {
          return useLocal(error.message);
        }
        remote = job.id;
        say(`${name} ${destination}: the service ${job.attached ? "already has it" : "takes it"} (${job.id})`);
        if (cancelled) {
          call("POST", `${path(remote)}/cancel`, {}).catch(() => {});
        }
        let misses = 0;
        for (let current = job; !finished;) {
          emit(engineSnapshot(current, destination));
          if (TERMINAL.includes(current.state)) {
            if (current.state === "completed") return finish(true, { ...engineSnapshot(current, destination), destination });
            // Stopped by the service, not by us (the app turned it off, or it handed over and the new one lost it):
            // the app's engine carries on from the checkpoint.
            if (current.state === "paused" && !cancelled) return useLocal("the service let it go");
            if (current.state === "failed" && current.error === "permission") return useLocal("permission");
            // Another writer had the partial when the service went to resume it (the app's engine still letting go):
            // the app's engine carries it on once that one has.
            if (current.state === "failed" && IN_USE.test(current.error || "")) return useLocal("the file was in use");
            return finish(false, failure(cancelled && current.state !== "failed" ? "cancelled" : current.state, current.error));
          }
          await wait(POLL_MS);
          try {
            const reply = await call("GET", path(remote));
            if (reply.status === 404) return useLocal("the service no longer knows it");
            if (reply.status !== 200 || !reply.data) throw new Error(`HTTP ${reply.status}`);
            current = reply.data;
            misses = 0;
          } catch (error) {
            if (++misses >= FAILURES) return useLocal(`the service stopped answering: ${error.message}`);
          }
          if (misses === 0 && now() - checkedAt > 5e3) {
            checkedAt = now();
            limit();
          }
        }
      })();
      return Object.freeze({
        get id() {
          return local ? local.id : remote ?? 0;
        },
        done,
        cancel() {
          cancelled = true;
          if (local) local.cancel();
          else if (remote) call("POST", `${path(remote)}/cancel`, {}).catch(() => {});
        },
        get snapshot() {
          return snapshot;
        },
        subscribe(listener) {
          if (typeof listener !== "function") throw new TypeError("Downloads.subscribe: expected a function");
          listener(snapshot);
          if (!finished) subscribers.add(listener);
          return () => subscribers.delete(listener);
        }
      });
    }
    /** The engine's Downloads, through the service while it is on. `thenInstall`/`thenName` (the queue's own keys)
     * ask the service to install a finished .pkg itself. */
    function downloads(engine) {
      return {
        ...engine,
        enqueue(options) {
          const { thenInstall, thenName, ...rest } = options;
          if (!enabled() || rest.pieces || !rest.url) return engine.enqueue(rest);
          return serviceTask({
            call: "Downloads.enqueue",
            destination: rest.destination,
            start: () => call("POST", "/v1/transfers", { ...rest, thenInstall: Boolean(thenInstall), thenName: thenName || "" }),
            path: (id) => `/v1/transfers/${id}`,
            fallback: () => engine.enqueue(rest)
          });
        },
        setRateLimit(bytes) {
          engine.setRateLimit?.(bytes);
          if (enabled()) limit();
        }
      };
    }
    function packages(engine) {
      const remoteIds = new Set();
      return {
        ...engine,
        install(options) {
          if (!enabled()) return engine.install(options);
          return serviceTask({
            call: "Packages.install",
            destination: options.path,
            start: () => call("POST", "/v1/installs", { path: options.path, name: options.name || "" }),
            path: (id) => (remoteIds.add(id), `/v1/installs/${id}`),
            fallback: () => engine.install(options)
          });
        },
        installStream(options) {
            if (!enabled()) {
              if (!engine.installStream) throw new Error("Installing while downloading needs a newer engine.");
              return engine.installStream(options);
            }
            const headers = Object.fromEntries((options.headers || []).map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]));
            return serviceTask({
              call: "Packages.install",
              destination: options.url,
              start: () => call("POST", "/v1/installs", { url: options.url, key: options.key || options.url, name: options.name || "", size: options.size || 0, headers, connections: options.connections || 4, ringMiB: options.ringMiB || 96 }),
              path: (id) => (remoteIds.add(id), `/v1/installs/${id}`),
              fallback: () => {
                if (!engine.installStream) throw new Error("Installing while downloading needs a newer engine.");
                return engine.installStream(options);
              }
            });
        },
        relink(id, url) {
          if (typeof id === "string" && remoteIds.has(id)) {
            call("POST", `/v1/installs/${id}/link`, { url: url || "" }).catch(() => {});
            return true;
          }
          return engine.relink?.(id, url) ?? false;
        }
      };
    }
    // ---- When downloads finish ---------------------------------------------------------------------------------------
    let hadWork = false, idleSent = false, postedAction = "none";
    /** The queue changed: `busy` whether it downloads, installs or waits on anything now. */
    async function queueChanged(busy) {
      const action = whenDone();
      if (busy) {
        hadWork = true;
        idleSent = false;
      }
      if (action === "none") {
        if (postedAction !== "none") {
          postedAction = "none";
          sentWhenDone = "";
          if (status.state === "running" || status.state === "older") await call("POST", "/v1/whendone", { action: "none" }).catch(() => {});
        }
        return;
      }
      const notice = t(action === "off" ? "downloads.whenDone.notice.off" : "downloads.whenDone.notice.rest", { seconds: "{seconds}" });
      if (enabled()) {
        // The service sees its own work; the app tells it how many more wait in the queue.
        const key = `${action}:${pending()}`;
        if (key === sentWhenDone || !(await ensure())) return;
        sentWhenDone = key;
        postedAction = action;
        await call("POST", "/v1/whendone", { action, pending: pending(), notice }).catch(() => {});
        return;
      }
      // The app's own engine did the work: once the queue is done, the service is started just to turn the console off.
      if (busy) {
        // New work after a countdown was asked for: the service waits for the queue again (the app runs, one pending).
        if (postedAction !== "none" && sentWhenDone !== `${action}:busy`) {
          sentWhenDone = `${action}:busy`;
          await call("POST", "/v1/whendone", { action, pending: 1, notice }).catch(() => {});
        }
        return;
      }
      if (!hadWork || idleSent) return;
      idleSent = true;
      if (!(await ensure())) return;
      sentWhenDone = `${action}:0`;
      postedAction = action;
      await call("POST", "/v1/whendone", { action, pending: 0, worked: true, notice }).catch(() => {});
    }
    // ---- Settings ------------------------------------------------------------------------------------------------------
    function set(name, value) {
      settings.save({ ...read(), [name]: value });
      changed();
    }
    async function setEnabled(on) {
      set("backgroundDownloads", on);
      say(on ? "background downloads on" : "background downloads off");
      if (on) return ensure({ force: true });
      // Off: the service lets its transfers go (checkpoints kept); the app's engine carries each on.
      if (status.state === "running" || status.state === "older") await call("POST", "/v1/stop", {}).catch(() => {});
      setStatus({ state: "off", error: "" });
      return false;
    }
    return {
      downloads,
      packages,
      ensure,
      queueChanged,
      enabled,
      streamOn,
      whenDone,
      setEnabled,
      setStreamInstall: (on) => set("streamInstall", Boolean(on)),
      setWhenDone: (action) => {
        if (!WHEN_DONE.includes(action)) return;
        set("whenDone", action);
        sentWhenDone = "";
        idleSent = false;
        queueChanged(false);
      },
      status: () => status,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      }
    };
  }

export { ELF as SERVICE_ELF, PORT as SERVICE_PORT, PROTOCOL as SERVICE_PROTOCOL, WHEN_DONE, createDownloadService, engineSnapshot };
