// Jobee'sLair 1.0.2 Pre Release 8: the entrance, one shot drawn live on the GPU (ps5-react docs/SCENES.md). The camera slides along
// the mark's steel in the dark, a door behind it opens a crack, the camera backs away and stands beside the terms; once
// they are accepted the door opens on the store and the camera goes through the gap between the J and the L into it.
// Everything here is the app's own: the mark's two outlines (JLMark.jsx), the light, the floor and the timing.
// `boot`, `leave` and `enter` are the scene's clocks, in seconds (-1 until they are set going).

var bake = String.raw`
// The mark's own two outlines (JLMark.jsx, a 96 x 64 box) as distances: J in red, L in green. A unit is 32 of the box.
uniform vec2 resolution;
const vec4 field = vec4(-2.0, -0.6, 4.0, 3.0); // the corner and the size of the piece of the plane it covers
out vec4 color;
const vec2 J[12] = vec2[12](vec2(20,4), vec2(40,4), vec2(40,46), vec2(30,60), vec2(6,60), vec2(6,40), vec2(18,40), vec2(18,48), vec2(28,48), vec2(28,16), vec2(14,16), vec2(14,10));
const vec2 L[6] = vec2[6](vec2(52,4), vec2(64,4), vec2(64,48), vec2(92,48), vec2(84,60), vec2(52,60));
vec2 at(vec2 p) { return vec2(p.x - 48.0, 60.0 - p.y) / 32.0; }
void edge(vec2 p, vec2 a, vec2 b, inout float d, inout float s) {
  vec2 e = b - a, w = p - a;
  vec2 q = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
  d = min(d, dot(q, q));
  bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
  if (all(c) || all(not(c))) s = -s;
}
void main() {
  vec2 p = field.xy + field.zw * gl_FragCoord.xy / resolution;
  float dj = 1e9, sj = 1.0, dl = 1e9, sl = 1.0;
  for (int i = 0; i < 12; ++i) edge(p, at(J[i]), at(J[(i + 11) % 12]), dj, sj);
  for (int i = 0; i < 6; ++i) edge(p, at(L[i]), at(L[(i + 5) % 6]), dl, sl);
  color = vec4(sj * sqrt(dj), sl * sqrt(dl), 0.0, 1.0);
}
`;

var camera = String.raw`
// The whole shot as a function of its clocks: where the camera stands, and what each light does.
// Every value is worked out once per vertex (three a frame) and handed over flat.
uniform float boot;    // seconds since the shot began
uniform float leave;   // seconds since the notice was accepted, or -1
uniform float enter;   // seconds since the store was ready behind the mark, or -1
uniform float side;    // 1 with the words on the right, -1 on the left (Arabic, Urdu)
uniform vec2 resolution;

flat out vec3 eye;
flat out mat3 view;
flat out vec4 lens;    // tan of half the field of view across and up, and how far the picture is slid
flat out vec4 tube;    // the raking light: x, y, z, and how bright
flat out vec4 tube2;
flat out float door;   // half the width the door stands open
flat out float back;   // the light behind it
flat out float key;    // the soft light the faces are read by
flat out float portal; // the store, standing behind the door
flat out float dust;   // light hanging in the air

float ease_out(float x) { x = clamp(x, 0.0, 1.0); return 1.0 - pow(1.0 - x, 4.0); }
float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
float span(float a, float b, float t) { return clamp((t - a) / (b - a), 0.0, 1.0); }

mat3 look(vec3 from, vec3 to, float roll) {
  vec3 f = normalize(to - from);
  vec3 r = normalize(cross(f, vec3(sin(roll), cos(roll), 0.0)));
  return mat3(r, cross(r, f), f);
}

const float HIT = 1.75;      // the door cracks open
const float SETTLE = 3.10;   // the camera is home
const float GAP = -0.0625;   // the middle of the space between the J and the L
const float WALL = -7.0;     // the wall the door is in
const float TALL = 3.4;      // the door, and the store behind it

void main() {
  vec2 aspect = vec2(resolution.x / resolution.y, 1.0) * 0.26794919; // a 30 degree lens
  float idle = max(boot - SETTLE - 0.65, 0.0);
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);

  // Close on the steel, sliding along it; then back and away as the light comes on.
  float glide = ease(boot / HIT * 0.93);
  vec3 e = mix(vec3(-1.02, 1.58, 0.86), vec3(0.16, 1.02, 1.05), glide);
  vec3 a = mix(vec3(-0.42, 1.46, 0.12), vec3(0.74, 0.34, 0.12), glide);
  float away = ease_out(span(HIT - 0.12, SETTLE, boot));
  e = mix(e, vec3(-0.02, 0.60, 6.5), away);
  a = mix(a, vec3(0.03, 0.80, 0.0), away);
  // The words' side: the camera steps across, so the mark shows how thick it is and the picture slides over.
  float words = ease(span(SETTLE - 0.75, SETTLE + 0.65, boot));
  float drift = smoothstep(0.0, 3.0, idle);
  e = mix(e, vec3(side * (1.55 + 0.22 * drift * sin(idle * 0.33)), 0.66 + 0.06 * drift * sin(idle * 0.21), 7.1), words);
  a = mix(a, vec3(side * 0.05, 0.80, 0.0), words);
  float slide = side * 0.225 * words;
  // The hit is felt: a short shake that dies away.
  float since = boot - HIT;
  if (since > 0.0) a += vec3(sin(since * 71.0), cos(since * 83.0), 0.0) * exp(-since * 7.0) * 0.014;
  float roll = mix(0.10, 0.0, away);

  tube = vec4(mix(-2.3, 1.7, ease(span(0.12, 1.45, boot))), 1.25, 1.45, span(0.06, 0.40, boot) * (1.0 - span(HIT - 0.24, HIT - 0.03, boot)));
  tube2 = vec4(mix(2.3, -1.0, ease(span(0.50, 1.62, boot))), 2.0, 0.85, 0.6 * span(0.50, 0.85, boot) * (1.0 - span(HIT - 0.20, HIT - 0.03, boot)));
  float on = span(HIT, HIT + 0.04, boot);
  float flashy = on * exp(-max(since, 0.0) * 3.6);
  door = 0.075 * ease_out(span(HIT, HIT + 0.5, boot)) + 0.012 * on;
  back = on * (1.0 + 2.4 * flashy);
  dust = 0.40 + 1.2 * flashy;
  key = ease(span(HIT + 0.05, HIT + 0.95, boot));
  portal = 0.0;

  if (leave >= 0.0) {
    // Accepted: the door shuts, and everything goes out with it.
    float out_ = ease(span(0.0, 0.20, leave));
    door *= 1.0 - out_; back *= 1.0 - out_; key *= 1.0 - out_;
  }
  if (enter >= 0.0) {
    // The door opens on the store, and the camera goes through the gap into it.
    float along = ease(span(0.10, 1.35, enter));
    vec3 start = vec3(GAP, 0.72, 6.2), stop = vec3(GAP, TALL * 0.5, WALL + TALL * 0.5 / aspect.y);
    e = mix(start, stop, along);
    e.y = mix(start.y, stop.y, ease(span(0.05, 0.95, along)));
    a = e + vec3(0.0, mix(0.02, 0.0, ease(along * 1.6)), -1.0);
    roll = 0.0; slide = 0.0; key = 0.16 * ease(span(0.0, 0.5, enter));
    door = 0.03 + (TALL * 0.5 * aspect.x / aspect.y) * ease(span(0.0, 0.80, enter));
    portal = ease_out(span(0.0, 0.10, enter));
    back = 0.0; dust = 1.0;
  }
  eye = e;
  view = look(e, a, roll);
  lens = vec4(aspect, slide * aspect.x * 2.0, 0.0);
}
`;

var scene = String.raw`
// The scene: the mark in painted steel, standing on a wet black floor in a hall with one light behind it.
uniform sampler2D baked;     // the outlines
const vec4 field = vec4(-2.0, -0.6, 4.0, 3.0);
uniform sampler2D ui;        // the app's own frame, the store seen through the gap; with mipmaps
uniform vec2 resolution;
uniform float frame_no;

flat in vec3 eye;
flat in mat3 view;
flat in vec4 lens;
flat in vec4 tube;
flat in vec4 tube2;
flat in float door;
flat in float back;
flat in float key;
flat in float portal;
flat in float dust;
out vec4 color;

const float DEEP = 0.20;    // half the mark's thickness
const float CUT = 0.030;    // the chamfer along its edges
const float WALL = -7.0;
const float TALL = 3.4;     // the door, and the store behind it
const float GAP = -0.0625;
const vec3 COLD = vec3(0.80, 0.90, 1.0);
// The logo's two reds, linear.
const vec3 J_PAINT = vec3(1.0, 0.0130, 0.0203);
const vec3 L_PAINT = vec3(0.2159, 0.0, 0.0);

float noise1(vec2 p) { // interleaved gradient noise
  return fract(52.9829189 * fract(dot(p + 5.588238 * mod(frame_no, 64.0), vec2(0.06711056, 0.00583715))));
}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float value(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec2 flat_distance(vec2 p) {
  vec2 lo = field.xy + 0.01, hi = field.xy + field.zw - 0.01, q = clamp(p, lo, hi);
  return textureLod(baked, (q - field.xy) / field.zw, 0.0).rg + length(p - q);
}
float solid(float d, float z) {
  vec2 w = vec2(d, abs(z) - DEEP);
  return max(max(w.x, w.y), (w.x + w.y + CUT) * 0.70710678);
}
float scene(vec3 p) { vec2 d = flat_distance(p.xy); return solid(min(d.x, d.y), p.z); }
vec3 normal(vec3 p) {
  // Read as wide as a pixel is there, so an edge far off is a smooth line and not a row of dots.
  vec2 e = vec2(1.0, -1.0) * max(0.0022, length(p - eye) * lens.y / 1080.0 * 1.5);
  return normalize(e.xyy * scene(p + e.xyy) + e.yyx * scene(p + e.yyx) + e.yxy * scene(p + e.yxy) + e.xxx * scene(p + e.xxx));
}
// Where a ray meets the box the mark fits in.
bool box(vec3 o, vec3 d, out float near, out float far) {
  vec3 lo = vec3(-1.33, -0.01, -DEEP - 0.01), hi = vec3(1.39, 1.77, DEEP + 0.01);
  vec3 a = (lo - o) / d, b = (hi - o) / d, s = min(a, b), l = max(a, b);
  near = max(max(s.x, s.y), max(s.z, 0.0)); far = min(l.x, min(l.y, l.z));
  return far > near;
}
float march(vec3 o, vec3 d, int steps, float pixel) {
  float t, far;
  if (!box(o, d, t, far)) return -1.0;
  for (int i = 0; i < steps && t < far; ++i) {
    float s = scene(o + d * t);
    if (s < 0.0002 + pixel * t) return t;
    t += s;
  }
  return -1.0;
}
// How much of a point light behind (or before) the mark reaches a point past it: the outline is looked up where the
// line to the light crosses the mark's two faces, softer the further the shadow has to fall.
float lit(vec3 p, vec3 light, float size) {
  float v = 1.0;
  for (int i = 0; i < 2; ++i) {
    float z = i == 0 ? DEEP : -DEEP;
    float t = (z - p.z) / (light.z - p.z);
    if (t <= 0.0 || t >= 1.0) continue;
    vec2 at = mix(p.xy, light.xy, t);
    vec2 d = flat_distance(at);
    float soft = max(0.004, size * t);
    v = min(v, smoothstep(-soft, soft, min(d.x, d.y)));
  }
  return v;
}
// A tube of light standing at 'l': its mirror image in a surface of this roughness.
float tube_mirror(vec3 p, vec3 r, vec3 l, float half_length, float rough) {
  // Nearest approach of the mirrored ray to the tube's axis (vertical).
  vec2 to = l.xz - p.xz, d = r.xz;
  float t = max(dot(to, d) / max(dot(d, d), 1e-4), 0.0);
  float away = length(to - d * t);
  float y = p.y + r.y * t - l.y;
  float ends = smoothstep(half_length + 0.25, half_length - 0.15, abs(y));
  float width = 0.016 + rough * t, q = away * away / (width * width);
  return ends / ((1.0 + q) * (1.0 + q)) * 0.016 / width * step(0.0, dot(to, d));
}
// The big soft light above and before the mark, as a rectangle in the mirror.
float panel_mirror(vec3 p, vec3 r, vec3 c, vec2 size, float rough) {
  if (r.z * (c.z - p.z) <= 0.0) return 0.0;
  float t = (c.z - p.z) / r.z;
  vec2 q = abs(p.xy + r.xy * t - c.xy) - size;
  float soft = 0.05 + rough * t;
  return smoothstep(soft, -soft, q.x) * smoothstep(soft, -soft, q.y);
}
// What stands behind the door: the store when it's ready, else the hall's own cold light.
vec3 beyond(vec2 at, float lod) {
  if (portal <= 0.0) return COLD * back * (2.6 - 1.0 * at.y / TALL);
  // The store fills the frame exactly when the camera stands one lens away from it.
  vec2 uv = vec2((at.x - GAP) / (TALL * lens.x / lens.y), at.y / TALL - 0.5) + 0.5;
  uv.y = at.y / TALL;
  vec3 c = textureLod(ui, clamp(uv, 0.0005, 0.9995), lod).rgb;
  return pow(c, vec3(2.2)) * portal;
}
// The far wall and the door in it, 'soft' blurring its edges for the floor's mirror.
vec3 glowing() { return portal > 0.0 ? portal * pow(textureLod(ui, vec2(0.5), 7.0).rgb, vec3(2.2)) : COLD * back; }
vec3 far_wall(vec2 p, float soft, float lod) {
  float x = abs(p.x - GAP), up = p.y - TALL;
  float open_ = smoothstep(soft, -soft, x - door) * smoothstep(soft, -soft, up);
  // The leaves are dark steel in a darker wall: each takes a little of the light that gets past its edge.
  float leaf = step(up, 0.0) * step(x, TALL * 0.5 * lens.x / lens.y);
  float edge = leaf * exp(-max(x - door, 0.0) * 3.2) * (0.6 + 0.8 * value(p * vec2(26.0, 1.1))) + 0.25 * exp(-length(max(vec2(x - door, up), 0.0)) * 1.5);
  return mix(glowing() * 0.024 * edge, beyond(p, lod), open_);
}
vec3 behind_light() { return portal > 0.0 ? glowing() * (1.2 + 3.2 * door) + portal * vec3(0.02) : COLD * back; }
vec3 lamp() { return vec3(GAP, 1.35, WALL + 0.1); }
float lamp_size() { return 0.035 + door * 0.9; }

vec3 paint(vec3 p, vec3 n, vec3 v, vec3 body, float gloss) {
  vec3 r = reflect(v, n);
  float facing = clamp(dot(-v, n), 0.0, 1.0);
  float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
  vec3 c = vec3(0.0);
  // The rake: two tubes of light passing close by.
  for (int i = 0; i < 2; ++i) {
    vec4 l = i == 0 ? tube : tube2;
    if (l.w <= 0.0) continue;
    vec3 to = l.xyz - p; float d2 = dot(to, to);
    float m = tube_mirror(p, r, l.xyz, 1.1, gloss);
    c += COLD * l.w * m * mix(0.55, 1.0, fresnel) * 13.0;
    c += body * COLD * l.w * max(dot(n, to / sqrt(d2)), 0.0) / (0.4 + d2 * d2) * 0.055;
  }
  // The key: a wide soft light above the camera, seen as a sheen that falls off down the face.
  if (key > 0.0) {
    float wrap = clamp(dot(n, normalize(vec3(-0.35, 0.75, 1.0))) * 0.6 + 0.4, 0.0, 1.0);
    float fall = mix(0.62, 1.0, smoothstep(0.0, 1.8, p.y));
    c += body * mix(wrap * fall, 1.0, 0.35) * key * 1.02;
    c += COLD * panel_mirror(p, r, vec3(-0.6, 4.4, 4.0), vec2(3.4, 0.9), gloss * 0.7) * fresnel * key * 3.0;
    c += COLD * panel_mirror(p, r, vec3(-5.0, 1.6, 2.0), vec2(0.5, 2.6), gloss * 0.7) * fresnel * key * 4.0;
  }
  // The light behind rims every edge that turns away from the camera.
  vec3 to = normalize(lamp() - p);
  float rim = max(dot(n, to), 0.0);
  // (An edge seen only from its side is nothing but a row of dots.)
  c += behind_light() * rim * smoothstep(0.03, 0.22, facing) * (body * 0.9 + fresnel * 1.6 + 0.10) * 1.6;
  return c;
}
// The mark where a ray meets it, for the camera and for what the floor and its own steel mirror.
vec3 steel(vec3 p, vec3 v, bool mirror) {
  vec3 n = normal(p);
  vec2 d = flat_distance(p.xy);
  bool j = d.x < d.y;
  vec3 body = (j ? J_PAINT : L_PAINT) * 1.0;
  // From far off a sheen is spread wide: a sharp one would be thinner than a pixel, and flicker.
  float gloss = mix(0.42, 0.030 + 0.035 * value(p.xy * 7.0), clamp(2.4 - length(p - eye) * 0.6, 0.0, 1.0));
  // Ground steel under the paint: hair-fine lines that break a highlight up, seen only from close by.
  float close_ = clamp(1.6 - length(p - eye) * 0.6, 0.0, 1.0);
  if (close_ > 0.0) {
    vec2 g = abs(n.z) > 0.5 ? p.xy : vec2(p.z, p.y);
    n = normalize(n + vec3((value(g * vec2(230.0, 5.0)) - 0.5) * 0.050 + (value(g * vec2(31.0, 2.0)) - 0.5) * 0.030, (value(g * vec2(9.0, 7.0)) - 0.5) * 0.012, 0.0) * close_);
  }
  vec3 c = paint(p, n, v, body, gloss);
  // Its own shade: the crease it makes with the floor, and the other letter close by.
  float ao = 1.0;
  if (mirror) {
    for (int i = 1; i <= 3; ++i) { float h = 0.09 * float(i); ao -= max(0.0, h - min(scene(p + n * h), p.y + n.y * h + 0.02)) * 0.95 / float(i); }
    ao = clamp(ao, 0.0, 1.0);
    // What stands in its mirror: the other letter, and the red it throws.
    vec3 r = reflect(v, n);
    float t = march(p + n * 0.006, r, 40, 0.0004);
    if (t > 0.0) {
      vec3 q = p + r * t; vec2 e = flat_distance(q.xy);
      vec3 other = e.x < e.y ? J_PAINT : L_PAINT;
      float f = 0.05 + 0.95 * pow(1.0 - clamp(dot(-v, n), 0.0, 1.0), 5.0);
      c = c * (1.0 - f) + other * (key * 0.5 + back * 0.12) * f;
    }
  }
  return c * ao;
}
vec3 air(vec3 o, vec3 d, float far) {
  // Light hanging in the air: walked towards the door, each step in or out of the mark's shadow.
  vec3 l = lamp(), glow = behind_light();
  if (dot(glow, glow) <= 0.0) return vec3(0.0);
  const int STEPS = 32;
  float reach = min(far, 13.4), step_ = reach / float(STEPS), t = step_ * noise1(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; ++i, t += step_) {
    vec3 p = o + d * t, to = l - p;
    // The crack of the door throws a blade: as wide as itself where it starts, wider as it comes.
    float run = max(p.z - WALL, 0.0), x = abs(p.x - GAP), w = door + 0.02 + run * 0.10;
    float blade = exp(-x * x / (w * w)) * door / w * 6.0 + 0.10 / (1.0 + dot(to, to));
    float low = smoothstep(TALL + run * 0.12, TALL * 0.7, p.y);
    sum += glow * lit(p, l, lamp_size()) * blade * low * (0.6 + 0.4 * value(p.xy * 1.7 + vec2(p.z, -p.z))) * step_;
  }
  return sum * (portal > 0.0 ? 0.0085 : 0.036) * dust;
}

void main() {
  vec2 at = (gl_FragCoord.xy / resolution * 2.0 - 1.0) * lens.xy + lens.zw;
  vec3 ray = normalize(view * vec3(at, 1.0));
  vec3 o = eye;
  float hit = march(o, ray, 120, lens.y / resolution.y * 0.9);
  float ground = ray.y < -1e-4 ? -o.y / ray.y : -1.0;
  float wall = ray.z < -1e-4 ? (WALL - o.z) / ray.z : -1.0;
  vec3 c = vec3(0.0);
  float far = 40.0;
  if (hit > 0.0 && (ground < 0.0 || hit < ground)) {
    far = hit;
    c = steel(o + ray * hit, ray, true);
  } else if (ground > 0.0 && (wall < 0.0 || ground < wall)) {
    far = ground;
    vec3 p = o + ray * ground;
    // Wet concrete: smooth where the water lies, broken up where it doesn't.
    float wet = smoothstep(0.30, 0.72, value(p.xz * 1.3 + 7.0) * 0.6 + value(p.xz * 4.1) * 0.4);
    float grain = value(p.xz * 38.0) - 0.5;
    // Rough as a floor is: each pixel's mirror leans its own way a little, more where it's dry.
    vec2 grit = gl_FragCoord.xy + mod(frame_no, 61.0) * vec2(5.17, 3.71);
    vec2 lean = (vec2(hash(grit), hash(grit.yx + 9.1)) - 0.5) * mix(0.055, 0.012, wet);
    vec2 uneven = (vec2(value(p.xz * 6.0), value(p.xz * 6.0 + 40.0)) - 0.5) * mix(0.014, 0.004, wet);
    vec3 n = normalize(vec3(lean.x * 0.6 + uneven.x, 1.0, lean.y + uneven.y));
    vec3 r = reflect(ray, n);
    float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(-ray.y, 0.0, 1.0), 5.0);
    float t = march(p + vec3(0.0, 0.002, 0.0), r, 70, 0.0006);
    vec3 up = vec3(0.0);
    if (t > 0.0) up = steel(p + r * t, r, false) * exp(-t * 0.5);
    else if (r.z < 0.0) {
      float s = (WALL - p.z) / r.z;
      up = far_wall((p + r * s).xy, 0.01 + 0.012 * s * (1.2 - wet), 2.0 + 3.0 * (1.0 - wet)) * 0.8;
    }
    c = up * (fresnel * 0.85 + 0.15) * mix(0.30, 1.0, wet);
    // The door's light, laid along the floor through the gap.
    vec3 l = lamp(), to = l - p; float d2 = dot(to, to), run = p.z - WALL;
    float x = abs(p.x - GAP), w = door + 0.03 + run * 0.13;
    float blade = exp(-x * x / (w * w)) * door / w * 14.0 + 0.06;
    float shade = lit(p + vec3(0.0, 0.001, 0.0), l, lamp_size());
    c += behind_light() * shade * blade * (0.55 + 0.9 * (grain + 0.5) * (1.0 - 0.6 * wet)) * 0.050 / (1.0 + run * 0.10);
    c += COLD * key * 0.0030 * (0.8 + grain * 0.6) * exp(-dot(p.xz, p.xz) * 0.12);
  } else if (wall > 0.0) {
    far = wall;
    c = far_wall((o + ray * wall).xy, 0.004, 0.0);
  }
  // The shafts leave as the camera comes up to the store, so its last frame is the store's own.
  float near_store = smoothstep(-0.3, 3.0, o.z);
  c += air(o, ray, far) * (portal > 0.0 ? near_store : 1.0);
  color = vec4(c, 1.0);
}
`;

var finish = String.raw`
uniform sampler2D drawn;
uniform sampler2D blur0; uniform sampler2D blur1; uniform sampler2D blur2; uniform sampler2D blur3;
uniform sampler2D ui;
uniform vec2 resolution;
uniform float frame_no;
uniform vec2 corner;
uniform vec2 part;
uniform float leave;
uniform float enter;
out vec4 color;
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main() {
  vec2 uv = (gl_FragCoord.xy - corner) / resolution;
  float words = enter >= 0.0 ? 0.0 : leave >= 0.0 ? clamp(1.0 - leave / 0.14, 0.0, 1.0) : 1.0; // the page over the scene
  float plain = smoothstep(1.15, 1.33, enter); // the camera has arrived: the store's own pixels
  vec3 c = textureLod(drawn, min(uv * part, part - 0.5 / vec2(textureSize(drawn, 0))), 0.0).rgb;
  c += (textureLod(blur0, uv, 0.0).rgb * 0.30 + textureLod(blur1, uv, 0.0).rgb * 0.26 + textureLod(blur2, uv, 0.0).rgb * 0.22 + textureLod(blur3, uv, 0.0).rgb * 0.22) * 0.34 * (1.0 - plain);
  // The shoulder is taken on the brightest channel, so red stays the logo's red however hard it is lit.
  float m = max(c.r, max(c.g, c.b));
  float k = m <= 0.8 ? m : 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.55));
  vec3 t = c * (k / max(m, 1e-5));
  t = mix(t, vec3(k), 0.35 * smoothstep(1.4, 7.0, m));
  t = mix(t, c, plain);
  t = pow(max(t, 0.0), vec3(1.0 / 2.2));
  // Film grain, which also keeps the dark from banding.
  float g = hash(vec3(gl_FragCoord.xy, mod(frame_no, 251.0))) + hash(vec3(gl_FragCoord.yx + 71.0, mod(frame_no, 241.0))) - 1.0;
  t += g * mix(0.012, 0.0, plain);
  vec4 u = textureLod(ui, uv, 0.0);
  t = u.rgb * words + t * (1.0 - u.a * words);
  // Standing still before the store: from here it is its own frame, pixel for pixel, and the scene can go unseen.
  t = mix(t, u.rgb, smoothstep(1.31, 1.38, enter));
  color = vec4(t, 1.0);
}
`;

export { bake, camera, finish, scene };
