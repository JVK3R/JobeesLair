// How the last session ended (#19). The console closes the app (the PS button's Close Application) without telling
// it, and a crash leaves no word either, so each launch says how the one before it ended, from a note this session
// keeps in session.json: when it opened, the last ERROR line it logged, and, when the app closed itself (the
// restart that applies an update), why. The note is written at once, not batched as the log is, so it is there
// even when the log's last lines are not.

import { savedList } from '../state/saved.js';
import { log, logger, onLoggedError, timeOfDay, utcOffset } from './logger.js';

  var MAX_ERROR = 300;
  function describe(last, offsetMinutes) {
    const at = (ms) => timeOfDay(ms, offsetMinutes).slice(0, 8);
    const opened = `the last session (opened ${at(last.opened)}${last.version ? `, ${last.version}` : ""})`;
    if (typeof last.closed === "string") return `${opened} closed itself: ${last.closed}`;
    const error = typeof last.error === "string" ? `its last error (${at(last.errorAt)}): ${last.error}` : "no error was logged";
    return `${opened} did not close itself: the console closed it, or it stopped; ${error}`;
  }
  /**
   * Says how the last session ended and starts this one's note. `store` is a savedList; the rest is for tests.
   * Returns `error(category, body)`, for the logger's ERROR lines, and `closing(reason)`, for the app closing itself.
   */
  function startSession({ store, now = Date.now, offsetMinutes = utcOffset, version = "", say = (line) => log("app", line), flush = () => logger().flush() }) {
    const last = store.get();
    if (typeof last?.opened === "number") say(describe(last, offsetMinutes()));
    let note = { opened: now(), version };
    store.set(note);
    return {
      error(category, body) {
        const error = `${category} ${body}`.slice(0, MAX_ERROR);
        if (error === note.error) return;
        note = { ...note, error, errorAt: now() };
        store.set(note);
      },
      closing(reason) {
        note = { ...note, closed: reason };
        store.set(note);
        say(`closing: ${reason}`);
        flush();
      }
    };
  }
  var session = null;
  /** Starts the session once, as the app opens (index.jsx, after the log is open). */
  function openSession(facts = {}) {
    if (session) return session;
    session = startSession({ store: savedList("session.json", "session"), version: facts.version ?? "" });
    onLoggedError((category, body) => session.error(category, body));
    return session;
  }
  /** The app is about to close itself: the next launch reads that, with `reason`, instead of "did not close itself". */
  var closingSession = (reason) => session?.closing(reason);

export { closingSession, openSession, startSession };
