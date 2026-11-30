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
