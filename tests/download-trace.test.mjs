// The download bar made of its own speed (app/downloads/trace.js): each stretch's mean speed, kept while the app is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SLICES, barsOf, recordTraces, traceOf } from '../app/downloads/trace.js';

const job = (written, bytesPerSecond, extra = {}) => ({ id: 'a/r', state: 'downloading', total: 6400, written, bytesPerSecond, ...extra });

test('download bar: a stretch is as tall as it was fast, what came before the app was opened runs low as one', () => {
  recordTraces([job(1000, 10), job(1010, 30, { id: 'b/r', state: 'paused' })]);
  recordTraces([job(1050, 30)]);
  recordTraces([job(1100, 40)]);
  const { bars, plain, head } = barsOf(traceOf('a/r'), 11);
  assert.deepEqual(bars, [{ at: 10, height: 0.5 }], 'the mean of what was heard in it');
  assert.deepEqual(plain, [{ from: 0, count: 10 }]);
  assert.deepEqual(head, { at: 11, height: 1 });
  assert.ok(traceOf('b/r').every((speed) => speed === 0) && traceOf('b/r').length === SLICES, 'nothing of a stopped one');
});

test('download bar: one started over is a new bar, one gone is forgotten', () => {
  recordTraces([job(100, 20)]);
  assert.equal(traceOf('a/r').filter(Boolean).length, 1);
  recordTraces([]);
  assert.equal(traceOf('a/r').filter(Boolean).length, 0);
});
