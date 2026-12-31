// The entrance's cues (shaders.js draws it, Entrance.jsx is its page): what starts when, with its sound, the
// controller's pulse and its light. Where the GPU won't draw it (`live()` false) nothing here runs, and the page and
// the store simply come up.

import { Controller, Scene, Sound } from '@ps5-react/core';
import enterSound from '../../assets/sounds/lair-enter.wav';
import hitSound from '../../assets/sounds/lair-hit.wav';
import lockSound from '../../assets/sounds/lair-lock.wav';
import riseSound from '../../assets/sounds/lair-rise.wav';
import { pulse } from '../haptics.js';
import { bake, camera, finish, scene } from './shaders.js';

// The shot's own times, in seconds: the door cracks open, the words come in, the camera is through the gap. The same
// as HIT and SETTLE in shaders.js.
var HIT = 1.75, WORDS = 2.95, THROUGH = 1.42;
// The notice accepted, how long the lights take to go out: the store is built in the dark after it.
var OUT_MS = 230;
var DARK = { r: 0, g: 0, b: 0 }, RED = { r: 255, g: 14, b: 20 };

function play(sound) {
  try {
    Sound.play(sound);
  } catch (error) {
    console.log(`entrance: ${error?.message ?? error}`);
  }
}
function light(color) {
  try {
    if (color) Controller.setLightBar(color);
    else Controller.resetLightBar();
  } catch {
  }
}
var status = () => Scene.status();
var live = () => ["starting", "running"].includes(status().state);

// Before the first frame, so that frame is already the scene's. Says whether there is one.
function begin(rtl) {
  if (!Scene.supported) return false;
  try {
    Scene.start({ bake, camera, scene, finish, bakeWidth: 1024, bakeHeight: 768, clocks: { boot: 0, leave: -1, enter: -1 },
      values: { side: rtl ? -1 : 1 }, testClock: "boot", testAt: 9, mirrorClock: "enter", endClock: "enter", endAt: THROUGH });
    return true;
  } catch (error) {
    console.log(`entrance: ${error?.message ?? error}`);
    return false;
  }
}
// Follows the shot from its first frame until the words come in: `onWords(drawn)`, false when there is no scene to
// wait for. Returns what stops it.
function follow(onWords) {
  let rising = false, hit = false;
  const step = () => {
    const now = status(), at = now.clocks.boot ?? 0;
    if (now.state === "starting") return;
    if (now.state !== "running") {
      console.log(`entrance: no scene (${now.state}) ${now.error}`.trim());
      clearInterval(id);
      light(null);
      return onWords(false);
    }
    if (!rising) {
      rising = true;
      console.log(`entrance: built in ${Math.round(now.buildMs)} ms, ${now.costMs.toFixed(1)} ms a frame, ${now.scale.toFixed(2)} samples a side`);
      light(DARK);
      if (at < HIT) play(riseSound);
    }
    if (!hit && at >= HIT) {
      hit = true;
      play(hitSound);
      pulse([0.55, 170]);
      light(RED);
    }
    if (at >= WORDS) {
      clearInterval(id);
      onWords(true);
    }
  };
  const id = setInterval(step, 16);
  return () => clearInterval(id);
}
// Any press before the door opens goes straight to it.
function hurry() {
  if (live() && (status().clocks.boot ?? 0) < HIT) Scene.cue("boot", HIT);
}
// Accepted. `then` once it's dark (at once without a scene).
function leave(then) {
  if (!live()) return then();
  Scene.cue("leave");
  play(lockSound);
  pulse([0.35, 60]);
  light(DARK);
  setTimeout(then, OUT_MS);
}
// The store is up, behind the door.
function enter() {
  Scene.cue("enter");
  play(enterSound);
  light(null);
  setTimeout(() => pulse([0.3, 220]), 640);
}
function end() {
  Scene.stop();
}

export { begin, end, enter, follow, hurry, leave, live };
