// 1.0.2: a line of moving numbers (a download's speed, bytes, percent, time left) that follows a store by itself and is
// written straight onto its Text by the engine (ui/live-text.js): neither it nor the page around it is drawn again
// for a new number. Where the engine cannot write it (tests, the desktop inspector's own Text, a line longer than one
// span) it is an ordinary Text, drawn again by itself, and nothing else is.
//
//   <LiveText store={store} text={(value) => "12 MB/s"} style={...} />
//
// `store`: { get(), subscribe(listener) -> unsubscribe } (ui/live-text.js createStore). `text(value)` makes the line
// from the store's value; it is read again each time the store speaks, the latest one given.

import { jsx } from 'react/jsx-runtime';
import { useEffect, useRef, useState } from 'react';
import { Text } from '@ps5-react/core';
import { engineUpdateText, followLive } from './live-text.js';

// The engine's own Text is its host type, whose ref is the node's handle; the desktop inspector's (focus/inspect-text.js)
// is a component a ref cannot reach, so there the line is drawn by React.
var HOST = typeof Text === "string";

function LiveText({ store, text, style, ...rest }) {
  const box = useRef(null);
  if (!box.current) box.current = { text: "", spanned: false, committed: null };
  const handle = useRef(null);
  const latest = useRef(text);
  latest.current = text;
  // Drawn again by itself (`n`), and made anew (`key`) when what was written over it must go.
  const [drawn, setDrawn] = useState({ n: 0, key: 0 });
  const shown = String(text(store.get()) ?? "");
  // New words in a render replace whatever was written over the old ones.
  if (shown !== box.current.committed) box.current.spanned = false;
  box.current.text = box.current.committed = shown;
  useEffect(() => followLive(store, {
    read: () => latest.current(store.get()),
    handle: () => handle.current,
    update: engineUpdateText,
    draw: (_, spanned) => setDrawn((last) => ({ n: last.n + 1, key: spanned ? last.key + 1 : last.key })),
    box: box.current
  }), [store]);
  return jsx(Text, { ...rest, ref: HOST ? handle : void 0, style, children: shown }, drawn.key);
}

export { LiveText };
