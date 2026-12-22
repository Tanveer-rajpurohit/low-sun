/** Values every material shares. Colours are authored and blended in display space, like paint. */
export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uSun;
uniform float uGrain;
uniform sampler2D uBrush;
uniform sampler2D uNoise;
uniform vec3 uZenith, uUpper, uHorizon, uAway, uSunCol;
uniform vec3 uCloudLight, uCloudDark;
uniform float uHaze, uStreaks, uAurora, uStorm, uFlash;

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 skyBase(vec3 d) {
  float toSun = dot(normalize(d.xz + 1e-5), normalize(uSun.xz)) * .5 + .5;
  vec3 horizon = mix(uAway, uHorizon, smoothstep(.2, .92, toSun));
  float e = max(d.y, 0.);
  vec3 c = mix(horizon, uUpper, smoothstep(.02, .36, e));
  c = mix(c, uZenith, smoothstep(.3, .95, e));
  return mix(c, uSunCol, pow(max(dot(d, uSun), 0.), 14.) * .6);
}
vec3 hazeColour(vec3 d) {
  return skyBase(normalize(vec3(d.x, max(d.y, 0.) * .5 + .015, d.z)));
}
vec3 applyHaze(vec3 c, vec3 world, float grain) {
  vec3 v = world - uCam;
  float d = length(v);
  float low = exp(-max(world.y, 0.) * .0011);
  float f = 1. - exp(-pow(d * uHaze * (.55 + .6 * low), 1.35));
  return mix(c, hazeColour(v / d), clamp(f + (grain - .5) * .1 * f * (1. - f) * 4., 0., .96));
}
/** The painted sky: long diagonal cloud strokes over the gradient. */
vec3 skyPaint(vec3 d) {
  vec2 p = d.xz / (abs(d.y) + .3);
  vec4 b = texture2D(uBrush, p * .62);
  vec4 b2 = texture2D(uBrush, p.yx * .27 + .2);
  vec3 q = normalize(d + (vec3(b.r, b.b, b2.r) - .5) * .11);
  vec3 c = skyBase(q);
  mat2 m = mat2(.83, .56, -.56, .83);
  vec2 s = m * p;
  float warp = texture2D(uNoise, p * .06 + uTime * .0006).r;
  float n1 = texture2D(uNoise, vec2(s.x * .055, s.y * .3) + warp * .22 + b.r * .018).r;
  float n2 = texture2D(uNoise, vec2(s.x * .11, s.y * .62) - warp * .3 + b2.r * .02).a;
  float band = smoothstep(.5, .6, n1 + (b.r - .5) * .1) * uStreaks;
  float edge = smoothstep(.55, .63, n2 + (b.b - .5) * .12) * uStreaks;
  float up = smoothstep(-.02, .12, d.y);
  float toSun = max(dot(d, uSun), 0.);
  c = mix(c, mix(uCloudDark, uCloudLight, .25 + .5 * toSun), band * up * .72);
  c = mix(c, mix(uCloudLight, uSunCol, toSun * .7), edge * up * .62);
  if (uAurora > 0.) {
    float bend = texture2D(uNoise, vec2(p.x * .1 + uTime * .002, .3)).r;
    float curtain = 0.;
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      float y = p.y * .6 + f * .75 + bend * 2.2 - 1.6 + sin(p.x * (1.2 + f * .4) + uTime * .06 + f) * .22;
      float ray = .55 + .9 * texture2D(uNoise, vec2(p.x * .7 + f * .3 + uTime * .006, .1 * f)).b;
      curtain += exp(-abs(y) * 7.) * ray * smoothstep(-.06, .1, y + .05);
      curtain += exp(-max(y, 0.) * 2.2) * step(0., y) * ray * .3;
    }
    curtain *= smoothstep(.08, .3, d.y) * uAurora;
    vec3 green = mix(vec3(.25, .85, .66), vec3(.62, .45, .9), clamp(curtain * .3 + b.r * .5 - .1, 0., 1.));
    c = mix(c, green, clamp(curtain * .75 + (b.r - .5) * .2 * step(.1, curtain), 0., .85));
  }
  // The sun is a soft-edged disc of thick paint.
  float a = acos(clamp(dot(d, uSun), -1., 1.)) + (b.r - .5) * .012;
  c = mix(c, uSunCol, smoothstep(.26, .06, a) * .5);
  c = mix(c, uSunCol, smoothstep(.066, .056, a) * step(-.01, d.y));
  return mix(c, vec3(.86, .82, .98), uFlash * (.35 + .5 * band));
}
`

/** Adds what only a fragment shader may use: pixel position and derivatives. */
export const SHARED =
  COMMON +
  /* glsl */ `
/** Ordered 4x4 threshold on the final, chunky pixels. */
float bayer() {
  ivec2 p = ivec2(gl_FragCoord.xy / uGrain) & 3;
  int v = (p.x ^ p.y);
  int m = ((v & 1) << 3) | ((p.y & 1) << 2) | ((v & 2)) | ((p.y & 2) >> 1);
  return (float(m) + .5) / 16.;
}

/** One layer of strokes whose world size doubles with distance, so they keep their size on screen. */
vec4 strokes(vec2 p, float dist, vec2 dx, vec2 dy) {
  float level = log2(max(dist, 12.) / 260.);
  float l = floor(level);
  float s = 1. / (190. * exp2(l));
  vec4 a = textureGrad(uBrush, p * s, dx * s, dy * s);
  vec4 b = textureGrad(uBrush, p * s * .5 + .37, dx * s * .5, dy * s * .5);
  return mix(a, b, smoothstep(.3, .7, level - l + (a.b - .5) * .5));
}
/** Strokes laid on whichever sides of the world the surface faces. */
vec4 paint(vec3 p, vec3 n, float dist) {
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec3 w = pow(abs(n), vec3(5.));
  w /= w.x + w.y + w.z;
  vec4 c = vec4(0.);
  if (w.y > .06) c += strokes(p.xz, dist, dx.xz, dy.xz) * w.y;
  if (w.x > .06) c += strokes(p.zy, dist, dx.zy, dy.zy) * w.x;
  if (w.z > .06) c += strokes(p.xy, dist, dx.xy, dy.xy) * w.z;
  return c;
}
`

/** Tone ramp and material choice shared by the land and the rock arches. */
export const LAND = /* glsl */ `
uniform vec3 uGround[4], uForest[4], uRock[4], uShore[4], uSpecial[4], uTrees[5];
uniform vec3 uTreeShadow;
uniform float uStrata, uSnowLine;

vec3 ramp(vec3 c[4], float t) {
  vec3 o = mix(c[0], c[1], smoothstep(.2, .34, t));
  o = mix(o, c[2], smoothstep(.5, .64, t));
  return mix(o, c[3], smoothstep(.86, .97, t));
}
/** Trees and distant woods share this, so near trees melt into far colour. */
vec3 treeTint(vec2 p, float r) {
  float patchy = texture2D(uNoise, p * .00042).r * .75 + texture2D(uNoise, p * .0017 + .3).g * .4 - .1;
  float k = clamp(patchy * 5.6 - .9 + (r - .5) * 2.1, 0., 4.);
  int i = int(k);
  return uTrees[i];
}
float cloudShade(vec2 p) {
  return mix(.45, 1., smoothstep(.36, .5, texture2D(uNoise, p * .00017 + uTime * .0011).a));
}
`

export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`
