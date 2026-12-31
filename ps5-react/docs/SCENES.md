# Scenes

`Scene` (ABI v25) draws one GPU scene with the app's own GLSL, for the moments the CPU renderer can't make: a launch
film, a page that stands in a 3D room, a way from one page into another. The interface lies over it, or stands inside
it as a picture. While none is up it costs nothing.

```jsx
import {Scene, SceneBackdrop} from '@ps5-react/core';

if (Scene.supported) Scene.start({bake, camera, scene, finish, bakeWidth: 1024, bakeHeight: 768,
  clocks: {boot: 0, enter: -1}, values: {side: 1}, mirrorClock: 'enter', endClock: 'enter', endAt: 1.4});
// First in the page: the framebuffer stays clear there, so the scene shows wherever nothing is drawn over it.
<SceneBackdrop />
Scene.cue('enter');
```

| Shader | What it does |
| --- | --- |
| `bake` | Fragment. Drawn once into a `bakeWidth` x `bakeHeight` RG16F texture, `baked`, for whatever is dear to work out |
| `camera` | Vertex, for a triangle that covers the screen (three vertices, no buffers). What moves is worked out here, once a frame, and handed over `flat` |
| `scene` | Fragment. Linear HDR into RGBA16F, at more samples than the screen has pixels where the GPU has time |
| `finish` | Fragment. Tone mapping, and the interface over it |

GLSL 4.10 without the `#version` line. Uniforms, by name, all optional: every clock (seconds, -1 until cued) and every
value as a `float`; `resolution`; `frame_no`; the samplers `baked`, `ui` (the interface's frame, premultiplied, clear
where nothing is drawn; its mipmaps are made while `mirrorClock` runs), and in `finish` `drawn` (read it at
`uv * part`), `blur0`..`blur3` (halves of its bright parts) and `corner`.

Clocks move by whole display frames, at most 50 ms a frame: a frame the app holds up pauses the scene. The first frame
builds the shaders and times the scene at `testClock` = `testAt` to pick 0.6 to 2 samples a side; frames that come late
lower it. `Scene.status()` has the state, the clocks, `scale`, `costMs` and `buildMs`. A scene that cannot be built is
`failed`, with `error`, and the interface is presented as always: have a page that stands without one.
