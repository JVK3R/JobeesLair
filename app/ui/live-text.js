// 1.0.2: the moving numbers (a download's speed, its bytes, its percent, the time left) written straight onto their Text
// by the engine's updateText (embedded-react, re-exported by @ps5-react/core), not by drawing the page again: React
// skips the line entirely, and only the line's own pixels are drawn. The component is ui/LiveText.jsx; this is its
// logic, kept apart so a test can load it under plain Node.
//
// The engine writes such text as one span, and keeps a span to SPAN_BYTES bytes of UTF-8 (ER_SPAN_TEXT_MAX in
// embedded-react's er_scene.h): a longer line (Arabic, a long sentence) is drawn by React instead, so it is never cut.

import * as Core from '@ps5-react/core';

var SPAN_BYTES = 63;

// The UTF-8 length of `text` (QuickJS has no TextEncoder in every build): 1 to 4 bytes a character.
function utf8Length(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4; // a pair of surrogates, one character
      i++;
    } else bytes += 3;
  }
  return bytes;
}
var fitsSpan = (text) => utf8Length(text) <= SPAN_BYTES;

/** The engine's updateText, or null where it is not there (tests, an older engine). */
function engineUpdateText() {
  const update = Core.updateText;
  return typeof update === "function" ? update : null;
}

/**
 * Writes `text` onto the Text node `handle` through `update` (the engine's updateText) when it can: there is an
 * update, a node, and the text fits one span. Returns whether it did; when it did not, the caller draws the text.
 */
function writeLive(update, handle, text) {
  if (typeof update !== "function" || handle == null || typeof handle === "object" || !fitsSpan(text)) return false;
  try {
    update(handle, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Follows `store` ({ get(), subscribe(listener) -> unsubscribe }) for one Text: each time it speaks, `read()` makes the
 * line's text from it, and a text that changed is written through `update` onto `handle()`, or, where that cannot be
 * done, handed to `draw(text, spanned)` for React to draw (`spanned`: the node shows text written here, which a
 * plain redraw of the same words would not replace). `box.text` is the text on screen, shared with the render.
 * Returns the unsubscribe.
 */
function followLive(store, { read, handle, update, draw, box }) {
  const push = () => {
    let next;
    try {
      next = String(read() ?? "");
    } catch {
      return;
    }
    if (next === box.text) return;
    box.text = next;
    if (writeLive(update(), handle(), next)) {
      box.spanned = true;
      return;
    }
    const spanned = Boolean(box.spanned);
    box.spanned = false;
    draw(next, spanned);
  };
  // What changed between the render and now.
  push();
  const stop = store.subscribe(push);
  return () => {
    if (typeof stop === "function") stop();
  };
}

/**
 * A store of one value that tells its listeners when it changes; `start(set)` is called with the first listener and
 * its result (a stop function) with the last one gone. `get()` while nobody listens asks `peek()` afresh.
 */
function createStore(start, peek = () => void 0) {
  const listeners = new Set();
  let value, stop = null, live = false;
  const set = (next) => {
    value = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => live ? value : peek(),
    subscribe(listener) {
      listeners.add(listener);
      if (!live) {
        live = true;
        value = peek();
        stop = start(set) ?? null;
      }
      return () => {
        if (!listeners.delete(listener) || listeners.size) return;
        live = false;
        const last = stop;
        stop = null;
        if (typeof last === "function") last();
      };
    },
    get listening() {
      return listeners.size;
    }
  };
}

export { SPAN_BYTES, createStore, engineUpdateText, fitsSpan, followLive, utf8Length, writeLive };
