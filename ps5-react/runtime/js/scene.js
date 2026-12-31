// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
// A scene the app draws on the GPU with its own GLSL (ABI v25), under or around the interface. See docs/SCENES.md.
import {createElement} from 'react';

const api = () => globalThis.__ps5ReactNative?.scene;
const FULL = {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0};

export const Scene = Object.freeze({
  /** Whether this host can draw one at all; whether the GPU takes the shaders is `status().state`. */
  get supported() { return typeof api()?.start === 'function'; },
  /**
   * Starts a scene (one at a time; a new one replaces it). `bake`, `camera` (a vertex shader), `scene` and `finish` are
   * GLSL 4.10 without the #version line; `clocks` maps each clock's name to its first second (-1 waits for `cue`) and
   * `values` the app's own float uniforms. It ends by itself when `endClock` passes `endAt`.
   */
  start({clocks = {}, values = {}, ...rest}) {
    const scene = api();
    scene.start(rest);
    for (const [name, at] of Object.entries(clocks)) scene.cue(name, at);
    for (const [name, value] of Object.entries(values)) scene.set(name, value);
  },
  /** Sets a clock going from `at` seconds. */
  cue(name, at = 0) { api()?.cue(name, at); },
  /** Sets a float uniform. */
  set(name, value) { api()?.set(name, value); },
  stop() { api()?.stop(); },
  /** `{state: 'off' | 'starting' | 'running' | 'failed' | 'ended', error, clocks, scale, costMs, buildMs}` */
  status() { return api()?.status() ?? {state: 'off', error: '', clocks: {}, scale: 0, costMs: 0, buildMs: 0}; },
});

/** Laid first in a page, it leaves the framebuffer clear, so the scene shows wherever nothing is drawn over it. */
export function SceneBackdrop({style}) {
  const name = api()?.backdrop;
  return name ? createElement('Image', {style: [FULL, style], imageName: name, layer: true, resizeMode: 'stretch'}) : null;
}
