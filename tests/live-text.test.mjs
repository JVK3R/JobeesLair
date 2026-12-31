// 1.0.2: the moving numbers written onto their Text by the engine (app/ui/live-text.js, app/ui/LiveText.jsx), the
// stores they follow (app/downloads/useLive.js) and the bar's look (app/downloads/trace.js traceLook).
// Run with the repo's stub loader: node --import ./tests/stub-loader.mjs --test tests/live-text.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const { SPAN_BYTES, createStore, engineUpdateText, fitsSpan, followLive, utf8Length, writeLive } = await import('../app/ui/live-text.js');

test('a span holds 63 bytes of UTF-8, counted as the engine counts them', () => {
  assert.equal(SPAN_BYTES, 63);
  assert.equal(utf8Length('12.7 GB'), 7);
  assert.equal(utf8Length('\u00b7'), 2);                 // the point between facts
  assert.equal(utf8Length('\u200f'), 3);                 // the right-to-left mark
  assert.equal(utf8Length('\u0645\u064a\u062c\u0627'), 8); // Arabic, two bytes each
  assert.equal(utf8Length('\ud83d\ude00'), 4);           // one character in two halves
  assert.equal(fitsSpan('x'.repeat(63)), true);
  assert.equal(fitsSpan('x'.repeat(64)), false);
  assert.equal(fitsSpan('\u0645'.repeat(32)), false);
});

test('under the tests the engine has no updateText, so the line is drawn by React', () => {
  assert.equal(engineUpdateText(), null);
});

test('writeLive writes only with an update, a node and a text that fits one span', () => {
  const calls = [];
  const update = (handle, text) => calls.push([handle, text]);
  assert.equal(writeLive(null, 5, 'a'), false);
  assert.equal(writeLive(update, null, 'a'), false);
  assert.equal(writeLive(update, { current: 5 }, 'a'), false);
  assert.equal(writeLive(update, 5, 'y'.repeat(64)), false);
  assert.deepEqual(calls, []);
  assert.equal(writeLive(update, 5, '45%'), true);
  assert.deepEqual(calls, [[5, '45%']]);
  assert.equal(writeLive(() => { throw new Error('gone'); }, 5, 'a'), false);
});

// A store whose value the test sets.
function manualStore(value) {
  const listeners = new Set();
  return {
    get: () => value,
    set(next) { value = next; for (const listener of [...listeners]) listener(); },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    get count() { return listeners.size; }
  };
}

test('followLive writes each new text through updateText and never asks React to draw', () => {
  const store = manualStore(1);
  const calls = [], draws = [];
  const box = { text: '1 MB/s', spanned: false };
  const stop = followLive(store, { read: () => `${store.get()} MB/s`, handle: () => 9, update: () => (h, t) => calls.push([h, t]), draw: (...args) => draws.push(args), box });
  assert.deepEqual(calls, [], 'the text drawn by the render is not written again');
  store.set(2);
  store.set(2);
  store.set(3);
  assert.deepEqual(calls, [[9, '2 MB/s'], [9, '3 MB/s']]);
  assert.deepEqual(draws, []);
  assert.equal(box.text, '3 MB/s');
  assert.equal(box.spanned, true);
  stop();
  assert.equal(store.count, 0);
});

test('followLive falls back to drawing where the engine cannot write, and says when written text must go', () => {
  const store = manualStore('short');
  const draws = [], calls = [];
  let update = null;
  const box = { text: 'short', spanned: false };
  followLive(store, { read: () => store.get(), handle: () => 3, update: () => update, draw: (...args) => draws.push(args), box });
  store.set('next');
  assert.deepEqual(draws, [['next', false]], 'no updateText: React draws it');
  update = (h, t) => calls.push(t);
  store.set('written');
  assert.deepEqual(calls, ['written']);
  store.set('z'.repeat(80));
  assert.deepEqual(draws[1], ['z'.repeat(80), true], 'too long for a span, over text written by the engine');
  assert.equal(box.spanned, false);
  store.set('again');
  assert.deepEqual(calls, ['written', 'again']);
});

test('followLive catches what changed between the render and the subscription', () => {
  const store = manualStore('new');
  const calls = [];
  followLive(store, { read: () => store.get(), handle: () => 1, update: () => (h, t) => calls.push(t), draw() {}, box: { text: 'old' } });
  assert.deepEqual(calls, ['new']);
});

test('createStore starts with its first listener, stops with its last, and peeks while nobody listens', () => {
  let starts = 0, stops = 0, set = null, peeked = 0;
  const store = createStore((give) => { starts++; set = give; return () => stops++; }, () => `peek ${++peeked}`);
  assert.equal(store.get(), 'peek 1');
  assert.equal(store.get(), 'peek 2');
  const heard = [];
  const a = store.subscribe(() => heard.push('a'));
  const b = store.subscribe(() => heard.push('b'));
  assert.equal(starts, 1);
  assert.equal(store.get(), 'peek 3', 'the value when it started');
  set('live');
  assert.equal(store.get(), 'live');
  assert.deepEqual(heard, ['a', 'b']);
  a();
  a();
  assert.equal(stops, 0);
  b();
  assert.equal(stops, 1);
  assert.equal(store.listening, 0);
});

test('followJob shows a download at most once a second, at once when its state changes, with the mean speed', async () => {
  const { createLiveStores, followJob } = await import('../app/downloads/live.js');
  let listener = null, now = 0;
  const shown = [];
  const stop = followJob('a', (value) => shown.push(value), (fn) => { listener = fn; return () => { listener = null; }; }, () => now);
  const job = (extra) => ({ id: 'a', state: 'downloading', written: 10, total: 100, bytesPerSecond: 4, ...extra });
  listener([job()]);
  assert.equal(shown.length, 1);
  now = 250; listener([job({ written: 20, bytesPerSecond: 2 })]);
  now = 500; listener([job({ written: 30, bytesPerSecond: 6 })]);
  assert.equal(shown.length, 1, 'not again within the second');
  now = 1000; listener([job({ written: 40, bytesPerSecond: 8 })]);
  assert.equal(shown.length, 2);
  assert.equal(shown[1].written, 40);
  assert.equal(shown[1].speed, (2 + 6 + 8) / 3, "the second's mean");
  now = 1100; listener([job({ state: 'paused', written: 41, bytesPerSecond: 0 })]);
  assert.equal(shown.length, 3, 'a new state at once');
  listener([{ id: 'b', state: 'downloading' }]);
  assert.equal(shown.length, 3);
  stop();
  assert.equal(listener, null);
  // One store a download, following the queue only while something follows it.
  let subscribed = 0, give = null;
  const liveOf = createLiveStores((fn) => { subscribed++; give = fn; return () => { subscribed--; }; }, (id) => ({ id, peeked: true }), 2);
  const store = liveOf('x');
  assert.equal(liveOf('x'), store);
  assert.notEqual(liveOf('y'), store);
  assert.deepEqual(store.get(), { id: 'x', peeked: true });
  const off = store.subscribe(() => {});
  assert.equal(subscribed, 1);
  give([job({ id: 'x' })]);
  assert.equal(store.get().written, 10);
  liveOf('z'); // past two: the ones nobody follows go, the followed one stays
  assert.equal(liveOf('x'), store);
  off();
  assert.equal(subscribed, 0);
});

test("the bar's look changes with what it draws and only with that", async () => {
  const { recordTraces, traceLook } = await import('../app/downloads/trace.js');
  const job = (written, speed) => ({ id: 'look', state: 'downloading', written, total: 6400, bytesPerSecond: speed });
  recordTraces([job(0, 100)]);
  const first = traceLook('look', 0, 6400, false);
  assert.equal(traceLook('look', 50, 6400, false), first, 'the same slice, the same pixels');
  assert.notEqual(traceLook('look', 50, 6400, true), first, 'held');
  assert.notEqual(traceLook('look', 150, 6400, false), first, 'the next slice');
  assert.notEqual(traceLook('look', 0, 0, false), first, 'no size known');
  recordTraces([job(150, 100)]);
  recordTraces([job(250, 400)]);
  const tall = traceLook('look', 250, 6400, false);
  recordTraces([job(260, 401)]);
  assert.equal(traceLook('look', 260, 6400, false), tall, 'a speed a pixel cannot show');
});

// ---- the component, under a few lines of hooks: a ref on the host Text is the node's handle (42) ----
const miniReact = `
let current = null;
export function __mount(component, props) {
  const inst = { hooks: [], component, props, element: null, renders: 0, pending: [] };
  inst.render = () => {
    const outer = current;
    current = inst; inst.i = 0; inst.pending = [];
    inst.element = component(inst.props);
    current = outer;
    inst.renders++;
    const ref = inst.element.props.ref;
    if (ref && globalThis.__host) ref.current = 42;
    const effects = inst.pending; inst.pending = [];
    for (const effect of effects) effect();
  };
  inst.render();
  return inst;
}
export function useRef(value) { const i = current.i++; if (!(i in current.hooks)) current.hooks[i] = { current: value }; return current.hooks[i]; }
export function useState(value) {
  const inst = current, i = inst.i++;
  if (!(i in inst.hooks)) inst.hooks[i] = { value: typeof value === 'function' ? value() : value };
  const slot = inst.hooks[i];
  return [slot.value, (next) => { const v = typeof next === 'function' ? next(slot.value) : next; if (Object.is(v, slot.value)) return; slot.value = v; inst.render(); }];
}
export function useEffect(fn, deps) {
  const inst = current, i = inst.i++, slot = inst.hooks[i];
  if (slot && deps && slot.deps && deps.length === slot.deps.length && deps.every((d, k) => Object.is(d, slot.deps[k]))) return;
  inst.pending.push(() => { slot?.cleanup?.(); const next = { deps }; inst.hooks[i] = next; next.cleanup = fn(); });
}
export const memo = (c) => c;
export default {};`;
const jsxRuntime = `export const jsx = (type, props, key) => ({ type, props, key }); export const jsxs = jsx; export const Fragment = 'Fragment';`;
const core = `export const Text = 'Text'; export const updateText = (handle, text) => globalThis.__updateText(handle, text);`;
const url = (source) => 'data:text/javascript,' + encodeURIComponent(source);
register(url(`
const urls = ${JSON.stringify({ react: url(miniReact), 'react/jsx-runtime': url(jsxRuntime), '@ps5-react/core': url(core) })};
const MARK = '?live-component';
export async function resolve(specifier, context, next) {
  const parent = context.parentURL || '';
  if (!parent.endsWith(MARK)) return next(specifier, context);
  if (urls[specifier]) return { url: urls[specifier], shortCircuit: true };
  const found = await next(specifier, context);
  return { ...found, url: found.url.endsWith(MARK) ? found.url : found.url + MARK, shortCircuit: true };
}
export async function load(href, context, next) {
  if (href.endsWith('.jsx' + MARK)) {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    return { format: 'module', source: readFileSync(fileURLToPath(href.slice(0, -MARK.length)), 'utf8'), shortCircuit: true };
  }
  return next(href, context);
}`));
const { LiveText } = await import(new URL('../app/ui/LiveText.jsx?live-component', import.meta.url).href);
const { __mount } = await import(url(miniReact)); // the same module LiveText.jsx was given

test('LiveText writes new numbers onto its node with no render, while the engine can', () => {
  globalThis.__host = true;
  const calls = [];
  globalThis.__updateText = (handle, text) => calls.push([handle, text]);
  const store = manualStore(1);
  const long = (n) => `${n} ${'long words '.repeat(8)}`;
  const view = __mount(LiveText, { store, text: (n) => n < 5 ? `${n} MB/s` : long(n), style: { fontSize: 30 } });
  assert.equal(view.element.type, 'Text');
  assert.equal(view.element.props.children, '1 MB/s');
  assert.deepEqual(view.element.props.style, { fontSize: 30 });
  store.set(2);
  store.set(3);
  assert.deepEqual(calls, [[42, '2 MB/s'], [42, '3 MB/s']]);
  assert.equal(view.renders, 1, 'never drawn again by React');
  // Too long for one span: React draws it, on a new node, so the text written over the old one goes with it.
  const key = view.element.key;
  store.set(5);
  assert.equal(view.renders, 2);
  assert.equal(view.element.props.children, long(5));
  assert.notEqual(view.element.key, key);
  const newKey = view.element.key;
  store.set(6);
  assert.equal(view.renders, 3);
  assert.equal(view.element.key, newKey, 'nothing written over it this time: the same node');
  store.set(2);
  assert.deepEqual(calls.at(-1), [42, '2 MB/s']);
  assert.equal(view.renders, 3);
  // A render with new words (new props) shows the latest, whatever was written before.
  view.props = { ...view.props, text: (n) => `${n} GB` };
  view.render();
  assert.equal(view.element.props.children, '2 GB');
});

test('LiveText is an ordinary Text drawn again by itself where the engine cannot write', () => {
  globalThis.__host = true;
  globalThis.__updateText = undefined; // calling it throws, as a missing engine would fail
  const store = manualStore(10);
  const view = __mount(LiveText, { store, text: (n) => `${n}%` });
  store.set(11);
  store.set(11);
  store.set(12);
  assert.equal(view.renders, 3);
  assert.equal(view.element.props.children, '12%');
  assert.equal(view.element.key, 0, 'the same node throughout');
  globalThis.__host = false;
  const plain = __mount(LiveText, { store, text: (n) => `${n} left` });
  store.set(13);
  assert.equal(plain.element.props.children, '13 left');
});
