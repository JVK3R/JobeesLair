// 1.0.2: a browser capture whose download moved on while the page was being prepared lets go of the browser
// (app/state/capture-flow.js letGo). On a PS5 it returned without a word and kept the session, so every later
// "Open the page" press did nothing and the page never opened.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCaptureFlow } from '../app/state/capture-flow.js';
import { cancellation } from '../app/state/download-sources.js';

test('capture: a download that moves on while the capture arms lets go of the browser, so the next press starts again', async () => {
  const PAGE = 'https://1fichier.com/?abc123def456';
  const job = { id: 'g/r', titleId: 'PPSA01234', state: 'awaiting-browser', browserUrl: PAGE, captureState: 'preparing' };
  const source = { id: 'r', provider: '1fichier.com', url: PAGE, browserUrl: PAGE };
  const captures = new Map();
  let arm = null, cancelled = 0, changes = 0;
  const opened = [];
  const browserCapture = {
    capture() {
      return {
        subscribe(fn) {
          fn({ state: 'queued' });
          arm = () => fn({ state: 'capturing' });
          return () => {};
        },
        done: new Promise(() => {}),
        cancel() { cancelled++; },
      };
    },
  };
  const flow = createCaptureFlow({
    captures, jobs: () => [job], active: () => null, change: () => changes++, pump() {}, continueJob() {},
    http: null, linking: { openURL: (url) => (opened.push(url), true) }, browserCapture, notifications: { show() {} }, onCapture() {},
  });
  const session = { cancel: cancellation(), task: null };
  captures.set(job.id, session);
  const logged = [];
  const log = console.log;
  console.log = (...parts) => logged.push(parts.join(' '));
  try {
    const running = flow.captureBrowserLink(job, source, session);
    for (let i = 0; i < 5 && !arm; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.ok(arm, 'the capture is arming');
    job.state = 'queued';
    arm();
    await running;
  } finally {
    console.log = log;
  }
  assert.deepEqual(opened, [], 'the page of a download that moved on is not opened');
  assert.equal(captures.has(job.id), false, 'the browser is free for the next press');
  assert.equal(job.captureState, undefined);
  assert.ok(cancelled >= 1, 'the capture task is cancelled');
  assert.ok(changes >= 1);
  assert.ok(logged.some((line) => /g\/r: stopped once the capture was ready \(state queued, listed, session its own\)/.test(line)), logged.join('\n'));
});

test('capture: a capture the player cancelled only says so; the session that replaced it stays', async () => {
  const job = { id: 'g/r', titleId: 'PPSA01234', state: 'awaiting-browser', browserUrl: 'https://1fichier.com/?x' };
  const captures = new Map();
  let arm = null;
  const browserCapture = { capture: () => ({ subscribe(fn) { fn({ state: 'queued' }); arm = () => fn({ state: 'capturing' }); return () => {}; }, done: new Promise(() => {}), cancel() {} }) };
  const flow = createCaptureFlow({
    captures, jobs: () => [job], active: () => null, change() {}, pump() {}, continueJob() {},
    http: null, linking: { openURL: () => true }, browserCapture, notifications: { show() {} }, onCapture() {},
  });
  const first = { cancel: cancellation(), task: null };
  captures.set(job.id, first);
  const log = console.log;
  console.log = () => {};
  try {
    const running = flow.captureBrowserLink(job, { id: 'r', url: job.browserUrl, browserUrl: job.browserUrl }, first);
    for (let i = 0; i < 5 && !arm; i++) await new Promise((resolve) => setImmediate(resolve));
    const second = { cancel: cancellation(), task: null };
    captures.set(job.id, second);
    arm();
    await running;
    assert.equal(captures.get(job.id), second, 'the newer session is left alone');
  } finally {
    console.log = log;
  }
});

// 12-30: AkiraBox, DataVaults, FileDitch and DataNodes links that ignore the one-byte range sent the whole file, which
// failed the probe at its 8 KiB cap before its headers could be read (1.0.1: 255 refusals). The link's headers decide.
test('capture: a server that ignores the range is asked for its headers, and its file passes on them', async () => {
  const { validateCapturedLink } = await import('../app/state/browser-links.js');
  const asked = [];
  const http = { async request(url, options) {
    asked.push(options.method);
    if (options.method === 'GET') throw new Error('Http.request: response exceeds maxBytes');
    return { ok: true, status: 200, url, headers: { 'content-length': '54255919283', 'content-type': 'application/octet-stream' } };
  } };
  const link = 'https://fileditchfiles.st/abc/PPSA01341.exfat';
  const log = console.log; console.log = () => {};
  let found;
  try {
    found = await validateCapturedLink(http, link, { anchor: 'PPSA01341', sizeBytes: null }, new AbortController().signal);
  } finally { console.log = log; }
  assert.deepEqual(asked, ['GET', 'HEAD']);
  assert.equal(found.expectedBytes, 54255919283);
  // A page answering the HEAD is still refused.
  const page = { async request(url, options) {
    if (options.method === 'GET') throw new Error('Http.request: response exceeds maxBytes');
    return { ok: true, status: 200, url, headers: { 'content-length': '90000', 'content-type': 'text/html; charset=utf-8' } };
  } };
  console.log = () => {};
  try {
    await assert.rejects(validateCapturedLink(page, link, { anchor: 'PPSA01341', sizeBytes: null }, new AbortController().signal), /failed validation/);
  } finally { console.log = log; }
  // Any other failure is not retried.
  const other = { async request() { throw new Error('Http.request: SSL connect error'); } };
  await assert.rejects(validateCapturedLink(other, link, { anchor: 'PPSA01341', sizeBytes: null }, new AbortController().signal), /SSL connect error/);
});
