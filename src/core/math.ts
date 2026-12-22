export const TAU = Math.PI * 2
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : Math.min(v, hi))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent easing: the same result at 30 and 144 fps. */
export const damp = (a: number, b: number, rate: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-rate * dt))
export const wrapAngle = (a: number) => {
  const w = (a + Math.PI) % TAU
  return (w < 0 ? w + TAU : w) - Math.PI
}

/** Small seeded generator so every map is identical on every machine. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
