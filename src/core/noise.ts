import { rng } from './math'

export interface Noise {
  (x: number, y: number): number
  fbm(x: number, y: number, octaves: number): number
  ridge(x: number, y: number, octaves: number): number
}

/** Seeded 2D gradient noise, roughly -1..1. */
export function makeNoise(seed: number): Noise {
  const rand = rng(seed)
  const perm = new Uint8Array(512)
  const gx = new Float32Array(256)
  const gy = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    perm[i] = i
    const a = rand() * Math.PI * 2
    gx[i] = Math.cos(a)
    gy[i] = Math.sin(a)
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const t = perm[i]
    perm[i] = perm[j]
    perm[j] = t
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i]

  const noise = ((x: number, y: number) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const X = xi & 255
    const Y = yi & 255
    const a = perm[perm[X] + Y]
    const b = perm[perm[X + 1] + Y]
    const c = perm[perm[X] + ((Y + 1) & 255)]
    const d = perm[perm[X + 1] + ((Y + 1) & 255)]
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const n0 = gx[a] * fx + gy[a] * fy
    const n1 = gx[b] * (fx - 1) + gy[b] * fy
    const n2 = gx[c] * fx + gy[c] * (fy - 1)
    const n3 = gx[d] * (fx - 1) + gy[d] * (fy - 1)
    const p = n0 + (n1 - n0) * u
    return (p + (n2 + (n3 - n2) * u - p) * v) * 1.5
  }) as Noise

  noise.fbm = (x, y, octaves) => {
    let sum = 0
    let amp = 0.5
    for (let i = 0; i < octaves; i++) {
      sum += noise(x, y) * amp
      x = x * 2.03 + 17.1
      y = y * 2.03 - 9.7
      amp *= 0.5
    }
    return sum
  }
  noise.ridge = (x, y, octaves) => {
    let sum = 0
    let amp = 0.5
    let prev = 1
    for (let i = 0; i < octaves; i++) {
      const r = 1 - Math.abs(noise(x, y))
      const v = r * r * prev
      sum += v * amp
      prev = v
      x = x * 2.07 - 5.3
      y = y * 2.07 + 11.9
      amp *= 0.5
    }
    return sum
  }
  return noise
}
