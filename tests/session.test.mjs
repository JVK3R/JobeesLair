// How the last session ended (services/session.js, #19): the console closes the app without telling it, so each
// launch says how the one before it ended, from a note the session keeps up to date (session.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const { startSession } = await load('app/services/session.js');
const { createLogger } = await load('app/services/logger.js');

// A saved file kept in memory, a clock the test moves, and the lines the session says.
function world(saved = null) {
  let value = saved;
  let clock = Date.UTC(2026, 10, 29, 12, 44, 50);
  const said = [];
  const writes = [];
  const store = { get: () => value, set: (next) => { value = next; writes.push(next); } };
  const open = (version = '0.5.7') => startSession({ store, now: () => clock, offsetMinutes: () => 60, version, say: (line) => said.push(line), flush() {} });
  return { open, said, writes, saved: () => value, tick: (ms) => { clock += ms; } };
}

test('a first launch says nothing about a session before it and starts the note', () => {
  const w = world();
  w.open();
  assert.deepEqual(w.said, []);
  assert.equal(w.saved().opened, Date.UTC(2026, 10, 29, 12, 44, 50));
  assert.equal(w.saved().version, '0.5.7');
  assert.equal(w.saved().closed, undefined);
});

test('a session the console closed, or that stopped, is said as such at the next launch, with its last error', () => {
  const w = world();
  const first = w.open();
  w.tick(4e3);
  first.error('queue', 'out of memory');
  w.tick(20e3);
  w.open();
  assert.equal(w.said.length, 1);
  assert.match(w.said[0], /the last session \(opened 13:44:50, 0\.5\.7\) did not close itself: the console closed it, or it stopped/);
  assert.match(w.said[0], /its last error \(13:44:54\): queue out of memory/);
});

test('a session that ended with no error says so', () => {
  const w = world();
  w.open();
  w.tick(15e3);
  w.open();
  assert.match(w.said[0], /did not close itself.*; no error was logged/);
});

test('a session the app closed itself says why, and the closing is said as it happens', () => {
  const w = world();
  const first = w.open();
  first.closing('restarting to apply the update');
  assert.match(w.said.at(-1), /^closing: restarting to apply the update$/);
  w.open('0.5.8');
  assert.match(w.said.at(-1), /the last session \(opened 13:44:50, 0\.5\.7\) closed itself: restarting to apply the update/);
  assert.equal(w.saved().version, '0.5.8');
  assert.equal(w.saved().closed, undefined, 'the new session starts open');
});

test('the same error again is not written again; a note that does not read is a first launch', () => {
  const w = world();
  const s = w.open();
  const before = w.writes.length;
  s.error('app', 'boom');
  s.error('app', 'boom');
  assert.equal(w.writes.length, before + 1);
  const odd = world({ opened: 'yesterday' });
  odd.open();
  assert.deepEqual(odd.said, []);
});

test('each ERROR line reaches the logger\'s onError, redacted; other levels do not', () => {
  const seen = [];
  const fs = { exists: () => false, mkdir() {}, stat: () => null, appendFile() {}, rename() {}, remove() {} };
  const logger = createLogger({ fs, dir: '/logs', timer: () => 1, clear() {}, onError: (category, body) => seen.push(`${category} ${body}`) });
  logger.error('torbox', 'failed with token=abcd1234');
  logger.log('app', 'fine');
  logger.warn('app', 'careful');
  logger.error('app', 'boom');
  assert.deepEqual(seen, ['torbox failed with token=…', 'app boom']);
});

// Final review (#19): the note never stops the app, survives a cut-off write, carries nothing secret, and follows
// launch -> killed -> launch -> restart to apply -> launch.
const { savedList } = await load('app/state/saved.js');
const NOTE = '/download0/JobeesLair/session.json';

test('a store that throws on every read and write stops nothing: the session starts, notes errors and closes', () => {
  const said = [];
  let flushed = 0;
  const store = { get() { throw new Error('read refused'); }, set() { throw new Error('write refused'); } };
  let session;
  assert.doesNotThrow(() => { session = startSession({ store, now: () => 1, offsetMinutes: () => 0, say: (l) => said.push(l), flush: () => flushed++ }); });
  assert.doesNotThrow(() => session.error('app', 'boom'));
  assert.doesNotThrow(() => session.closing('restarting to apply the update'));
  assert.deepEqual(said, ['closing: restarting to apply the update'], 'the closing line is still said');
  assert.equal(flushed, 1, 'and the log still flushed before the exit');
  const failingSay = startSession({ store: { get: () => ({ opened: 1 }), set() {} }, now: () => 2, offsetMinutes: () => 0, say() { throw new Error('log gone'); }, flush() { throw new Error('flush gone'); } });
  assert.doesNotThrow(() => failingSay.closing('x'));
});

test('on disk: written whole through a .tmp file; a cut-off .tmp, a broken note or a refused write is a first launch at worst', () => {
  const files = new Map();
  globalThis.__stubFiles = files;
  try {
    const say = [];
    const open = () => startSession({ store: savedList('session.json', 'session'), now: () => Date.UTC(2026, 10, 29, 12, 0, 0), offsetMinutes: () => 0, version: '0.5.7', say: (l) => say.push(l), flush() {} });
    open().error('app', 'boom');
    assert.equal(files.has(`${NOTE}.tmp`), false, 'the .tmp is renamed over the note');
    assert.equal(JSON.parse(files.get(NOTE)).error, 'app boom');
    // Killed mid-write: a half .tmp next to the last whole note. The note still reads.
    files.set(`${NOTE}.tmp`, '{"opened":17');
    open();
    assert.match(say.at(-1), /did not close itself.*app boom/);
    // A note that is not JSON (cut off by a power loss): set aside, read as a first launch, no line, no throw.
    say.length = 0;
    files.set(NOTE, '{"opened":17');
    assert.doesNotThrow(open);
    assert.deepEqual(say, []);
    assert.ok([...files.keys()].some((name) => name.startsWith(`${NOTE}.unreadable-`)), 'kept aside, as every saved file is');
    // A drive that refuses writes: the app goes on.
    const original = files.set.bind(files);
    files.set = () => { throw new Error('read-only drive'); };
    assert.doesNotThrow(() => { const s = open(); s.error('app', 'again'); s.closing('x'); });
    files.set = original;
  } finally {
    delete globalThis.__stubFiles;
  }
});

test('nothing secret reaches the note: errors come redacted by the logger, its known secrets too, and are capped', () => {
  const seen = [];
  const fs = { exists: () => false, mkdir() {}, stat: () => null, appendFile() {}, rename() {}, remove() {} };
  const logger = createLogger({ fs, dir: '/logs', timer: () => 1, clear() {}, onError: (category, body) => seen.push(body) });
  logger.addSecret('TBX-very-secret-key-1234');
  logger.error('torbox', 'refused TBX-very-secret-key-1234 at https://api.torbox.app/v1/x?token=abc&user=me Bearer abcdefghijkl me@example.com');
  assert.equal(seen.length, 1);
  for (const leak of ['TBX-very-secret-key-1234', 'token=abc', 'abcdefghijkl', 'me@example.com']) assert.ok(!seen[0].includes(leak), `${leak} kept out`);
  const w = world();
  w.open().error('app', 'x'.repeat(5000));
  assert.ok(w.saved().error.length <= 300, 'capped');
});

test('an old or edited note with odd fields is told as best it can be, never thrown on', () => {
  const w = world({ opened: Date.UTC(2026, 10, 29, 11, 0, 0), version: 7, error: 'app boom', errorAt: 'later' });
  assert.doesNotThrow(() => w.open());
  assert.match(w.said[0], /opened 12:00:00\) did not close itself.*its last error \(\?\): app boom/);
});

test('the lifecycle: killed, then restart to apply, then a normal launch, each told by the next', () => {
  const w = world();
  w.open('0.5.6').error('catalog', 'out of memory');   // launch 1: killed by the console after an error
  w.tick(30e3);
  const second = w.open('0.5.6');                        // launch 2: says launch 1 did not close itself
  assert.match(w.said.at(-1), /0\.5\.6\) did not close itself.*catalog out of memory/);
  assert.equal(w.saved().error, undefined, 'launch 1\'s error is not carried into launch 2\'s note');
  second.closing('restarting to apply the update');      // Restart to apply
  second.error('app', 'during the 400 ms before the exit');
  assert.equal(w.saved().closed, 'restarting to apply the update', 'a late error keeps the closing');
  w.tick(5e3);
  w.open('0.5.7');                                       // launch 3, the new version
  assert.match(w.said.at(-1), /0\.5\.6\) closed itself: restarting to apply the update$/);
  assert.equal(w.saved().version, '0.5.7');
  assert.equal(w.saved().closed, undefined);
});
