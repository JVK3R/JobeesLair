// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
// A scene the app draws on the GPU with its own shaders (ABI v25 `scene.*`, docs/SCENES.md): the interface lies over it,
// or stands inside it as a picture. One at a time; it costs nothing while none is up.
#pragma once

#include <chrono>
#include <cstdint>
#include <map>
#include <string>

// What the app asked for, and where it stands. The JavaScript side writes it and the presenter reads it, both on the
// render thread.
namespace gpu_scene {
// The image an app lays behind its words, so the framebuffer is clear there and the scene shows through.
inline constexpr const char* kBackdrop = "scene:backdrop";
struct Sources { std::string bake, camera, scene, finish; };
struct State {
  enum class Phase { off, starting, running, failed, ended } phase = Phase::off;
  Sources sources;
  int bake_width = 0, bake_height = 0;
  std::map<std::string, float> values;  // uniforms the app set
  std::map<std::string, double> clocks; // seconds since each was cued; -1 until it is
  std::string end_clock;                // the scene ends by itself when this clock passes end_at
  double end_at = 0;
  std::string test_clock;               // the moment that costs most, drawn first to see how fast this GPU is
  double test_at = 0;
  // Which picture of the interface the shaders need: with mipmaps from the moment this clock runs.
  std::string mirror_clock;
  std::uint32_t generation = 0;         // a new scene: whatever was compiled is another's
  std::string error;
  float scale = 0, cost_ms = 0;
  std::uint32_t build_ms = 0;
};
State& state();
inline bool wanted() { return state().phase == State::Phase::starting || state().phase == State::Phase::running; }
const char* phase_name();
} // namespace gpu_scene

// Draws it: the app's `bake` once into a small texture, `scene` in HDR at `scale` samples a side, four blurred halves
// of its bright parts, and `finish` onto the screen with the interface's own frame to lay over it.
class GlScene {
public:
  GlScene() = default;
  GlScene(const GlScene&) = delete;
  GlScene& operator=(const GlScene&) = delete;
  // Ready to draw this frame: builds everything the first time. False (and the state says why) when it can't.
  bool prepare(int ui_width, int ui_height, int surface_width, int surface_height);
  // Where the presenter composites the interface first, premultiplied over nothing.
  unsigned int interface_target() const { return ui_fbo_; }
  bool draw(int x, int y, int w, int h);
  void release();

private:
  unsigned int bake_ = 0, scene_ = 0, down_ = 0, finish_ = 0, vao_ = 0;
  unsigned int baked_ = 0, baked_fbo_ = 0, ui_ = 0, ui_fbo_ = 0, hdr_ = 0, hdr_fbo_ = 0;
  static constexpr int kBlurs = 4;
  unsigned int blur_[kBlurs] = {}, blur_fbo_[kBlurs] = {};
  int blur_w_[kBlurs] = {}, blur_h_[kBlurs] = {};
  int ui_w_ = 0, ui_h_ = 0, w_ = 0, h_ = 0;
  std::uint32_t generation_ = 0, frame_ = 0;
  float scale_ = 1;
  std::chrono::steady_clock::time_point last_{};
  bool timed_ = false;
  int late_ = 0, watched_ = 0;

  bool build();
  void tick();
  void draw_scene();
  void uniforms(unsigned int program, float width, float height);
};
