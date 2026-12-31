// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#include "host_api.hpp"
#include "gl_scene.hpp"
#include "er_scene.h"
#include <cmath>

namespace {
using gpu_scene::state;
using Phase = gpu_scene::State::Phase;

bool text(JSContext* ctx, JSValueConst from, const char* name, std::string& out) {
  JSValue value = JS_GetPropertyStr(ctx, from, name);
  const char* chars = JS_IsString(value) ? JS_ToCString(ctx, value) : nullptr;
  if (chars) out = chars;
  JS_FreeCString(ctx, chars);
  JS_FreeValue(ctx, value);
  return chars && !out.empty();
}
double number(JSContext* ctx, JSValueConst from, const char* name, double fallback) {
  JSValue value = JS_GetPropertyStr(ctx, from, name);
  double out = fallback;
  if (JS_IsNumber(value)) JS_ToFloat64(ctx, &out, value);
  JS_FreeValue(ctx, value);
  return std::isfinite(out) ? out : fallback;
}
bool name_of(JSContext* ctx, JSValueConst value, std::string& out) {
  const char* chars = JS_IsString(value) ? JS_ToCString(ctx, value) : nullptr;
  if (chars) out = chars;
  JS_FreeCString(ctx, chars);
  return chars && !out.empty();
}

JSValue start(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  gpu_scene::State next;
  if (argc < 1 || !JS_IsObject(argv[0]) || !text(ctx, argv[0], "bake", next.sources.bake) ||
      !text(ctx, argv[0], "camera", next.sources.camera) || !text(ctx, argv[0], "scene", next.sources.scene) ||
      !text(ctx, argv[0], "finish", next.sources.finish))
    return JS_ThrowTypeError(ctx, "scene.start: expected {bake, camera, scene, finish} shader sources");
  next.bake_width = int(number(ctx, argv[0], "bakeWidth", 512));
  next.bake_height = int(number(ctx, argv[0], "bakeHeight", 512));
  if (next.bake_width < 1 || next.bake_height < 1 || next.bake_width > 4096 || next.bake_height > 4096)
    return JS_ThrowTypeError(ctx, "scene.start: bakeWidth and bakeHeight are 1..4096");
  text(ctx, argv[0], "endClock", next.end_clock);
  text(ctx, argv[0], "mirrorClock", next.mirror_clock);
  text(ctx, argv[0], "testClock", next.test_clock);
  next.test_at = number(ctx, argv[0], "testAt", 0);
  next.end_at = number(ctx, argv[0], "endAt", 0);
  next.generation = state().generation + 1;
  next.phase = Phase::starting;
  // An opaque dot: the engine clears the framebuffer where it lies, and the presenter leaves it out.
  static const std::uint32_t dot[16] = {0xff000000, 0xff000000, 0xff000000, 0xff000000, 0xff000000, 0xff000000,
                                        0xff000000, 0xff000000, 0xff000000, 0xff000000, 0xff000000, 0xff000000,
                                        0xff000000, 0xff000000, 0xff000000, 0xff000000};
  static bool backdrop = false;
  if (!backdrop) backdrop = er_image_load_argb(gpu_scene::kBackdrop, dot, 4, 4, true);
  state() = std::move(next);
  return JS_UNDEFINED;
}
JSValue cue(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  std::string name;
  double at = 0;
  if (argc < 1 || !name_of(ctx, argv[0], name) || (argc > 1 && JS_IsNumber(argv[1]) && JS_ToFloat64(ctx, &at, argv[1])))
    return JS_ThrowTypeError(ctx, "scene.cue: expected a clock's name and seconds");
  state().clocks[name] = std::isfinite(at) ? at : 0;
  return JS_UNDEFINED;
}
JSValue set(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  std::string name;
  double value = 0;
  if (argc < 2 || !name_of(ctx, argv[0], name) || JS_ToFloat64(ctx, &value, argv[1]))
    return JS_ThrowTypeError(ctx, "scene.set: expected a uniform's name and a number");
  state().values[name] = float(value);
  return JS_UNDEFINED;
}
JSValue stop(JSContext*, JSValueConst, int, JSValueConst*) {
  if (gpu_scene::wanted()) state().phase = Phase::ended;
  return JS_UNDEFINED;
}
JSValue status(JSContext* ctx, JSValueConst, int, JSValueConst*) {
  const gpu_scene::State& s = state();
  JSValue out = JS_NewObject(ctx), clocks = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, out, "state", JS_NewString(ctx, gpu_scene::phase_name()));
  JS_SetPropertyStr(ctx, out, "error", JS_NewString(ctx, s.error.c_str()));
  JS_SetPropertyStr(ctx, out, "scale", JS_NewFloat64(ctx, s.scale));
  JS_SetPropertyStr(ctx, out, "costMs", JS_NewFloat64(ctx, s.cost_ms));
  JS_SetPropertyStr(ctx, out, "buildMs", JS_NewFloat64(ctx, s.build_ms));
  for (const auto& [name, seconds] : s.clocks) JS_SetPropertyStr(ctx, clocks, name.c_str(), JS_NewFloat64(ctx, seconds));
  JS_SetPropertyStr(ctx, out, "clocks", clocks);
  return out;
}
} // namespace

JSValue ps5_react_scene_api(JSContext* ctx) {
  JSValue api = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, api, "start", JS_NewCFunction(ctx, start, "start", 1));
  JS_SetPropertyStr(ctx, api, "cue", JS_NewCFunction(ctx, cue, "cue", 2));
  JS_SetPropertyStr(ctx, api, "set", JS_NewCFunction(ctx, set, "set", 2));
  JS_SetPropertyStr(ctx, api, "stop", JS_NewCFunction(ctx, stop, "stop", 0));
  JS_SetPropertyStr(ctx, api, "status", JS_NewCFunction(ctx, status, "status", 0));
  JS_SetPropertyStr(ctx, api, "backdrop", JS_NewString(ctx, gpu_scene::kBackdrop));
  return api;
}
