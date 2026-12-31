// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#include "gl_scene.hpp"

#ifdef __APPLE__
#include <OpenGL/gl3.h>
#elif defined(PROSPERO)
#include <GL/glcorearb.h>
#else
#define GL_GLEXT_PROTOTYPES
#include <SDL2/SDL_opengl.h>
#endif

#include <algorithm>
#include <cmath>

namespace gpu_scene {
State& state() {
  static State s;
  return s;
}
const char* phase_name() {
  switch (state().phase) {
    case State::Phase::starting: return "starting";
    case State::Phase::running: return "running";
    case State::Phase::failed: return "failed";
    case State::Phase::ended: return "ended";
    default: return "off";
  }
}
} // namespace gpu_scene

namespace {
using Phase = gpu_scene::State::Phase;
using Clock = std::chrono::steady_clock;

const char* kVersion = "#version 410 core\n";
const char* kCover = R"(
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
)";
// Half the size of what it reads, each pixel a tent of nine; the first of them keeps only what is brighter than `knee`.
const char* kDown = R"(
uniform sampler2D from;
uniform vec2 texel;
uniform vec2 part;
uniform float knee;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy * texel * 2.0;
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x)
    c += textureLod(from, min((uv + vec2(x, y) * texel) * part, part - 0.5 / vec2(textureSize(from, 0))), 0.0).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
  c /= 16.0;
  if (knee > 0.0) {
    float m = max(c.r, max(c.g, c.b));
    c = min(c * max(m - knee, 0.0) / max(m, 1e-4), vec3(12.0));
  }
  color = vec4(c, 1.0);
}
)";
// Samples a side: what the scene is drawn at when the console keeps up, and the least it is drawn at.
constexpr float kMost = 2.0f, kFirst = 1.5f, kLeast = 0.6f;
// Of a 60 Hz frame's 16.7 ms, what the scene may take; the interface and the swap have the rest.
constexpr float kBudgetMs = 8.5f;

GLuint shader(GLenum type, const std::string& body, std::string& error) {
  const GLuint id = glCreateShader(type);
  const char* parts[] = {kVersion, body.c_str()};
  glShaderSource(id, 2, parts, nullptr);
  glCompileShader(id);
  GLint ok = 0;
  glGetShaderiv(id, GL_COMPILE_STATUS, &ok);
  if (ok) return id;
  char log[1024] = {};
  glGetShaderInfoLog(id, sizeof log, nullptr, log);
  error = log;
  glDeleteShader(id);
  return 0;
}
GLuint program(const std::string& vertex, const std::string& fragment, std::string& error) {
  const GLuint v = shader(GL_VERTEX_SHADER, vertex, error);
  const GLuint f = v ? shader(GL_FRAGMENT_SHADER, fragment, error) : 0;
  GLuint id = 0;
  if (v && f) {
    id = glCreateProgram();
    glAttachShader(id, v);
    glAttachShader(id, f);
    glLinkProgram(id);
    GLint ok = 0;
    glGetProgramiv(id, GL_LINK_STATUS, &ok);
    if (!ok) {
      char log[1024] = {};
      glGetProgramInfoLog(id, sizeof log, nullptr, log);
      error = log;
      glDeleteProgram(id);
      id = 0;
    }
  }
  if (v) glDeleteShader(v);
  if (f) glDeleteShader(f);
  return id;
}
bool target(GLuint& texture, GLuint& fbo, GLenum format, int w, int h, bool mipmaps = false) {
  glGenTextures(1, &texture);
  glBindTexture(GL_TEXTURE_2D, texture);
  int levels = 1;
  if (mipmaps) for (int side = std::max(w, h); side > 1; side /= 2) ++levels;
  const GLenum channels = format == GL_RG16F ? GL_RG : GL_RGBA;
  const GLenum type = format == GL_RGBA8 ? GL_UNSIGNED_BYTE : GL_HALF_FLOAT;
  for (int level = 0; level < levels; ++level)
    glTexImage2D(GL_TEXTURE_2D, level, format, std::max(1, w >> level), std::max(1, h >> level), 0, channels, type, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_BASE_LEVEL, 0);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAX_LEVEL, levels - 1);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, mipmaps ? GL_LINEAR_MIPMAP_LINEAR : GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glGenFramebuffers(1, &fbo);
  glBindFramebuffer(GL_FRAMEBUFFER, fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0);
  const bool complete = glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE;
  glClearColor(0, 0, 0, 0);
  glClear(GL_COLOR_BUFFER_BIT);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glBindTexture(GL_TEXTURE_2D, 0);
  return complete;
}
void use(int unit, GLuint texture) {
  glActiveTexture(GL_TEXTURE0 + unit);
  glBindTexture(GL_TEXTURE_2D, texture);
}
// What failed here must not read as the presenter's own failure, which ends the app (at most a few are ever pending).
void forget_errors() {
  for (int i = 0; i < 16 && glGetError() != GL_NO_ERROR; ++i) {}
}
double ms_since(Clock::time_point start) {
  return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}
} // namespace

// Every clock, every value the app set, and what the engine knows, by name; a shader that lacks one never notices.
void GlScene::uniforms(unsigned int id, float width, float height) {
  const gpu_scene::State& s = gpu_scene::state();
  const auto at = [&](const char* name) { return glGetUniformLocation(id, name); };
  for (const auto& [name, seconds] : s.clocks) glUniform1f(at(name.c_str()), float(seconds));
  for (const auto& [name, value] : s.values) glUniform1f(at(name.c_str()), value);
  glUniform2f(at("resolution"), width, height);
  glUniform1f(at("frame_no"), float(frame_ % 4096));
  glUniform1i(at("baked"), 0);
  glUniform1i(at("ui"), 1);
  glUniform1i(at("drawn"), 2);
  glUniform1i(at("blur0"), 3);
  glUniform1i(at("blur1"), 4);
  glUniform1i(at("blur2"), 5);
  glUniform1i(at("blur3"), 6);
}

void GlScene::draw_scene() {
  const int w = std::max(1, int(w_ * scale_)), h = std::max(1, int(h_ * scale_));
  glBindFramebuffer(GL_FRAMEBUFFER, hdr_fbo_);
  glViewport(0, 0, w, h);
  use(2, 0);
  use(0, baked_);
  use(1, ui_);
  glUseProgram(scene_);
  uniforms(scene_, float(w), float(h));
  glDrawArrays(GL_TRIANGLES, 0, 3);
}

bool GlScene::build() {
  gpu_scene::State& s = gpu_scene::state();
  const auto start = Clock::now();
  forget_errors();
  std::string error;
  if (!(bake_ = program(kCover, s.sources.bake, error)) || !(scene_ = program(s.sources.camera, s.sources.scene, error)) ||
      !(down_ = program(kCover, kDown, error)) || !(finish_ = program(kCover, s.sources.finish, error))) {
    s.error = error.empty() ? "a shader did not build" : error;
    return false;
  }
  glGenVertexArrays(1, &vao_);
  bool ok = target(baked_, baked_fbo_, GL_RG16F, s.bake_width, s.bake_height) &&
            target(ui_, ui_fbo_, GL_RGBA8, ui_w_, ui_h_, true) &&
            target(hdr_, hdr_fbo_, GL_RGBA16F, int(w_ * kMost), int(h_ * kMost));
  for (int i = 0; ok && i < kBlurs; ++i) {
    blur_w_[i] = std::max(1, w_ >> (i + 1));
    blur_h_[i] = std::max(1, h_ >> (i + 1));
    ok = target(blur_[i], blur_fbo_[i], GL_RGBA16F, blur_w_[i], blur_h_[i]);
  }
  if (!ok || glGetError() != GL_NO_ERROR) {
    s.error = "no room for the scene's textures";
    return false;
  }
  glBindVertexArray(vao_);
  glDisable(GL_BLEND);
  glDisable(GL_SCISSOR_TEST);
  glDisable(GL_DEPTH_TEST);
  glBindFramebuffer(GL_FRAMEBUFFER, baked_fbo_);
  glViewport(0, 0, s.bake_width, s.bake_height);
  glUseProgram(bake_);
  uniforms(bake_, float(s.bake_width), float(s.bake_height));
  glDrawArrays(GL_TRIANGLES, 0, 3);
  // How fast this GPU draws it, on the frame the app calls its heaviest: twice, the first for the driver to warm up.
  // More samples where there is time for them, fewer where there isn't.
  scale_ = kFirst;
  const auto clocks = s.clocks;
  if (!s.test_clock.empty()) s.clocks[s.test_clock] = s.test_at;
  draw_scene();
  glFinish();
  const auto timed = Clock::now();
  draw_scene();
  draw_scene();
  glFinish();
  s.cost_ms = float(ms_since(timed) / 2);
  s.clocks = clocks;
  // A driver whose glFinish does not wait says next to nothing: then the first guess stands, and tick() watches it.
  if (s.cost_ms > 0.3f) scale_ = std::clamp(kFirst * std::sqrt(kBudgetMs / s.cost_ms), kLeast, kMost);
  s.scale = scale_;
  s.build_ms = std::uint32_t(ms_since(start));
  if (glGetError() != GL_NO_ERROR) {
    s.error = "the scene did not draw";
    return false;
  }
  return true;
}

// The clocks move by whole display frames, so a wait of a millisecond more or less never shows as a stutter; a frame
// the app itself held up (its store being built, say) pauses the scene instead of skipping some of it.
void GlScene::tick() {
  gpu_scene::State& s = gpu_scene::state();
  const auto now = Clock::now();
  double dt = timed_ ? std::chrono::duration<double>(now - last_).count() : 0;
  if (timed_) {
    ++watched_;
    if (dt > 0.022 && dt < 0.060) ++late_;
    if (watched_ >= 12) {
      if (late_ >= 5 && scale_ > kLeast) s.scale = scale_ = std::max(kLeast, scale_ * 0.8f);
      watched_ = late_ = 0;
    }
  }
  last_ = now;
  timed_ = true;
  dt = std::min(dt, 0.05);
  if (const double frames = dt * 60; frames > 0.6 && std::abs(frames - std::round(frames)) < 0.3) dt = std::round(frames) / 60;
  for (auto& [name, seconds] : s.clocks) if (seconds >= 0) seconds += dt;
  if (const auto end = s.clocks.find(s.end_clock); end != s.clocks.end() && end->second >= s.end_at) s.phase = Phase::ended;
}

bool GlScene::prepare(int ui_width, int ui_height, int surface_width, int surface_height) {
  gpu_scene::State& s = gpu_scene::state();
  if (!gpu_scene::wanted()) {
    if (scene_ || vao_) release();
    return false;
  }
  if (generation_ != s.generation || w_ != surface_width || h_ != surface_height) release();
  if (!scene_) {
    generation_ = s.generation;
    ui_w_ = ui_width; ui_h_ = ui_height;
    w_ = surface_width; h_ = surface_height;
    if (!build()) {
      s.phase = Phase::failed;
      release();
      forget_errors();
      return false;
    }
    s.phase = Phase::running;
    timed_ = false;
  }
  tick();
  if (s.phase != Phase::running) {
    release();
    return false;
  }
  ++frame_;
  return true;
}

bool GlScene::draw(int x, int y, int w, int h) {
  gpu_scene::State& s = gpu_scene::state();
  glBindVertexArray(vao_);
  glDisable(GL_BLEND);
  glDisable(GL_SCISSOR_TEST);
  if (const auto clock = s.clocks.find(s.mirror_clock); clock != s.clocks.end() && clock->second >= 0) {
    use(0, ui_);
    glGenerateMipmap(GL_TEXTURE_2D);
  }
  draw_scene();
  glUseProgram(down_);
  glUniform1i(glGetUniformLocation(down_, "from"), 0);
  use(1, 0);
  for (int i = 0; i < kBlurs; ++i) {
    glBindFramebuffer(GL_FRAMEBUFFER, blur_fbo_[i]);
    glViewport(0, 0, blur_w_[i], blur_h_[i]);
    use(0, i ? blur_[i - 1] : hdr_);
    glUniform2f(glGetUniformLocation(down_, "texel"), 0.5f / blur_w_[i], 0.5f / blur_h_[i]);
    glUniform2f(glGetUniformLocation(down_, "part"), i ? 1 : scale_ / kMost, i ? 1 : scale_ / kMost);
    glUniform1f(glGetUniformLocation(down_, "knee"), i ? 0.0f : 0.9f);
    glDrawArrays(GL_TRIANGLES, 0, 3);
  }
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glViewport(x, y, w, h);
  use(1, ui_);
  use(2, hdr_);
  for (int i = 0; i < kBlurs; ++i) use(3 + i, blur_[i]);
  glUseProgram(finish_);
  uniforms(finish_, float(w), float(h));
  glUniform2f(glGetUniformLocation(finish_, "corner"), float(x), float(y));
  glUniform2f(glGetUniformLocation(finish_, "part"), scale_ / kMost, scale_ / kMost);
  glDrawArrays(GL_TRIANGLES, 0, 3);
  for (int unit = 6; unit >= 0; --unit) use(unit, 0);
  glUseProgram(0);
  if (glGetError() == GL_NO_ERROR) return true;
  // It cannot go on: the interface is presented as always from the next frame, and the app hears of it.
  forget_errors();
  s.phase = Phase::failed;
  s.error = "the scene stopped drawing";
  return false;
}

void GlScene::release() {
  for (unsigned int* id : {&bake_, &scene_, &down_, &finish_}) if (*id) glDeleteProgram(*id), *id = 0;
  for (unsigned int* id : {&baked_fbo_, &ui_fbo_, &hdr_fbo_}) if (*id) glDeleteFramebuffers(1, id), *id = 0;
  for (unsigned int* id : {&baked_, &ui_, &hdr_}) if (*id) glDeleteTextures(1, id), *id = 0;
  for (int i = 0; i < kBlurs; ++i) {
    if (blur_fbo_[i]) glDeleteFramebuffers(1, &blur_fbo_[i]), blur_fbo_[i] = 0;
    if (blur_[i]) glDeleteTextures(1, &blur_[i]), blur_[i] = 0;
  }
  if (vao_) glDeleteVertexArrays(1, &vao_), vao_ = 0;
  timed_ = false;
  late_ = watched_ = 0;
}
