// 1.0.2: the system update guard. A PS5 that downloads system software keeps it in /update (PS5UPDATE.PUP, and
// PS5UPDATE.PUP.net.temp while it comes) until it installs; once installed, a newer firmware can end the jailbreak.
// When such a file is there, the player is asked once per file (its name, size and time) whether to delete it, with
// why; nothing is deleted unless they say yes. The answer is kept in settings.json ("updateGuard").

import { loadList, saveList } from './saved.js';
import { log } from '../services/logger.js';

  var UPDATE_DIRS = ["/update"];
  var UPDATE_FILE = /^PS5UPDATE\.PUP(?:\.net\.temp)?$/i;
  var SETTINGS = "settings.json";
  /** The downloaded system update files on this console: [{ path, size, modified }] (none when it can't be read). */
  function findSystemUpdate(fs) {
    const found = [];
    for (const dir of UPDATE_DIRS) {
      let entries = [];
      try {
        entries = fs.exists(dir) ? fs.readDir(dir) : [];
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isDirectory || !UPDATE_FILE.test(entry.name || "")) continue;
        found.push({ path: `${dir}/${entry.name}`, size: Number(entry.size) || 0, modified: Number(entry.modified) || 0 });
      }
    }
    return found;
  }
  // One file as the answer remembers it: a new download (another size or time) is asked about again.
  var stamp = (files) => files.map((file) => `${file.path}|${file.size}|${file.modified}`).sort().join(";");
  /** The update to ask about now, or null: there is one, and the player hasn't answered for these files. */
  function updateToAsk(fs, settings = loadList(SETTINGS, "settings")) {
    const files = findSystemUpdate(fs);
    if (!files.length) return null;
    return settings.updateGuard?.answered === stamp(files) ? null : { files, size: files.reduce((sum, file) => sum + file.size, 0) };
  }
  function remember(files, answer) {
    const settings = loadList(SETTINGS, "settings");
    saveList(SETTINGS, "settings", { ...settings, updateGuard: { answered: stamp(files), answer } });
  }
  /** The player said no: kept, and not asked again for these files. */
  function keepSystemUpdate(files) {
    remember(files, "kept");
    log("update-guard", `downloaded system update kept (${files.map((file) => file.path).join(", ")})`);
  }
  /** The player said yes: each file deleted. Returns the paths it could not delete (an empty list when all went). */
  function deleteSystemUpdate(fs, files) {
    const failed = [];
    for (const file of files) {
      try {
        fs.remove(file.path);
      } catch (error) {
        failed.push(file.path);
        log("update-guard", `${file.path} not deleted: ${error?.message || error}`);
      }
    }
    if (!failed.length) remember(files, "deleted");
    log("update-guard", failed.length ? `${failed.length} of ${files.length} update files left` : `downloaded system update deleted (${files.map((file) => file.path).join(", ")})`);
    return failed;
  }

  var listeners = /* @__PURE__ */ new Set();
  var asking = null;
  /** Looks once (at launch, on the PS5): an update to ask about opens the question (ui/UpdateGuardAsk.jsx). */
  function checkSystemUpdate(fs) {
    try {
      asking = updateToAsk(fs);
    } catch (error) {
      asking = null;
      console.log(`[update-guard] not checked: ${error?.message || error}`);
    }
    if (asking) log("update-guard", `a downloaded system update is waiting (${asking.files.map((file) => file.path).join(", ")})`);
    for (const listener of [...listeners]) listener(asking);
    return asking;
  }
  var askingNow = () => asking;
  function answered() {
    asking = null;
    for (const listener of [...listeners]) listener(null);
  }
  function subscribeUpdateGuard(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

export { UPDATE_FILE, answered as closeUpdateGuard, askingNow as updateGuardQuestion, checkSystemUpdate, deleteSystemUpdate, findSystemUpdate, keepSystemUpdate, subscribeUpdateGuard, updateToAsk };
