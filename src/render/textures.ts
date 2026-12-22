import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  RepeatWrapping,
  RGBAFormat,
} from 'three'
import { clamp, rng, smoothstep } from '../core/math'
import { makeNoise } from '../core/noise'

/**
 * Overlapping brush dabs, tileable.
 * R: a random value per dab, G: bristle streaks, B: a second random value, A: how thick the paint is.
 */
export function brushTexture() {
  const S = 512
  const data = new Uint8Array(S * S * 4)
  const rand = rng(91)
  for (let k = 0; k < 5200; k++) {
    const cx = rand() * S
    const cy = rand() * S
    // Strokes follow a slow swirl that repeats with the tile.
    const angle =
      0.5 +
      Math.sin((cx / S) * Math.PI * 2) * 0.5 +
      Math.cos((cy / S) * Math.PI * 2) * 0.5 +
      (rand() - 0.5) * 0.7
    const len = 17 + rand() * 17
    const wid = 5 + rand() * 4.5
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const id = rand() * 255
    const id2 = rand() * 255
    const phase = rand() * 40
    const bend = (rand() - 0.5) * 0.012
    const R = Math.ceil(len + wid)
    for (let y = -R; y <= R; y++) {
      for (let x = -R; x <= R; x++) {
        const u = x * c + y * s
        const v = -x * s + y * c + bend * u * u
        const end = Math.abs(u) / len
        if (end > 1) continue
        const ragged = Math.sin(v * 2.1 + phase) * 0.12
        const edge = Math.abs(v) / (wid * Math.sqrt(1 - end * end)) + ragged
        if (edge > 1) continue
        const i =
          ((((Math.floor(cy + y) % S) + S) % S) * S + (((Math.floor(cx + x) % S) + S) % S)) * 4
        data[i] = id
        data[i + 1] = clamp(
          128 + Math.sin(v * 0.95 + phase) * 60 + Math.sin(v * 1.75 + phase * 2 + u * 0.04) * 45,
          0,
          255,
        )
        data[i + 2] = id2
        data[i + 3] = smoothstep(1, 0.55, edge) * 255
      }
    }
  }
  const t = new DataTexture(data, S, S, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** Four channels of tileable cloudy noise at rising detail. */
export function noiseTexture() {
  const S = 256
  const data = new Uint8Array(S * S * 4)
  const n = makeNoise(17)
  // Blending four shifted copies makes the tile seamless.
  const tile = (x: number, y: number, f: number, o: number, oct: number) => {
    const u = x / S
    const v = y / S
    const at = (a: number, b: number) => n.fbm(a * f + o, b * f - o, oct)
    const a = at(u, v) * (1 - u) + at(u - 1, v) * u
    const b = at(u, v - 1) * (1 - u) + at(u - 1, v - 1) * u
    return a * (1 - v) + b * v
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4
      data[i] = clamp(0.5 + tile(x, y, 4, 3, 5) * 1.25, 0, 1) * 255
      data[i + 1] = clamp(0.5 + tile(x, y, 8, 31, 4) * 1.25, 0, 1) * 255
      data[i + 2] = clamp(0.5 + tile(x, y, 16, 57, 3) * 1.25, 0, 1) * 255
      data[i + 3] = clamp(0.5 + tile(x, y, 5, 83, 5) * 1.25, 0, 1) * 255
    }
  }
  const t = new DataTexture(data, S, S, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/**
 * Painted trees, four across: round, wide, pine, palm.
 * RG: facing direction of the leaf, B: random per dab, A: shape. B = 0 marks trunk.
 */
export function treeTexture() {
  const S = 128
  const W = S * 4
  const data = new Uint8Array(W * S * 4)
  const rand = rng(12)
  const dab = (
    cell: number,
    x: number,
    y: number,
    rx: number,
    ry: number,
    a: number,
    nx: number,
    ny: number,
    id: number,
  ) => {
    const R = Math.ceil(Math.max(rx, ry))
    const c = Math.cos(a)
    const s = Math.sin(a)
    for (let j = -R; j <= R; j++) {
      for (let i = -R; i <= R; i++) {
        const u = (i * c + j * s) / rx
        const v = (-i * s + j * c) / ry
        if (u * u + v * v > 1) continue
        const px = Math.round(x + i)
        const py = Math.round(y + j)
        if (px < 1 || py < 0 || px >= S - 1 || py >= S - 1) continue
        const k = (py * W + cell * S + px) * 4
        data[k] = clamp(nx * 0.5 + 0.5, 0, 1) * 255
        data[k + 1] = clamp(ny * 0.5 + 0.5, 0, 1) * 255
        data[k + 2] = id
        data[k + 3] = 255
      }
    }
  }
  const crown = (cell: number, blobs: [number, number, number][]) => {
    for (let y = 0; y < 34; y += 2) dab(cell, 64 + Math.sin(y * 0.2) * 1.5, y, 4, 3, 0, 0, 0, 0)
    for (const [bx, by, br] of blobs) {
      // Lower dabs first so sunlit tops overlap them.
      const spots = Array.from({ length: Math.floor(br * 5) }, () => {
        const a = rand() * Math.PI * 2
        const r = Math.sqrt(rand())
        return [Math.cos(a) * r, Math.sin(a) * r] as const
      }).sort((p, q) => p[1] - q[1])
      for (const [u, v] of spots) {
        dab(
          cell,
          bx + u * br,
          by + v * br,
          4 + rand() * 3.5,
          2.5 + rand() * 2,
          rand() * 3,
          u * 0.9,
          v * 0.8 + 0.2,
          30 + rand() * 225,
        )
      }
    }
  }
  crown(0, [
    [42, 48, 25],
    [86, 50, 25],
    [64, 44, 28],
    [50, 78, 25],
    [80, 80, 23],
    [64, 96, 21],
  ])
  crown(1, [
    [30, 54, 21],
    [98, 56, 22],
    [64, 50, 28],
    [46, 76, 23],
    [84, 78, 22],
    [64, 84, 20],
  ])
  for (let y = 0; y < 16; y += 2) dab(2, 64, y, 4, 3, 0, 0, 0, 0)
  for (let tier = 0; tier < 9; tier++) {
    const y = 12 + tier * 12
    const w = 44 * (1 - tier / 9.6)
    for (let k = 0; k < 26; k++) {
      const u = rand() * 2 - 1
      dab(
        2,
        64 + u * w,
        y + 12 - Math.abs(u) * 13 + rand() * 6,
        6,
        2.4,
        -u * 0.8,
        u * 0.9,
        0.25 + rand() * 0.4,
        30 + rand() * 225,
      )
    }
  }
  for (let y = 0; y < 82; y += 2) dab(3, 64 + Math.sin(y * 0.025) * 9, y, 3, 2.5, 0, 0, 0, 0)
  for (let f = 0; f < 11; f++) {
    const a = -0.5 + (f / 10) * (Math.PI + 1)
    for (let t = 0; t < 1; t += 0.05) {
      const x = 71 + Math.cos(a) * t * 48
      const y = 82 + Math.sin(a) * t * 40 - t * t * 26
      dab(
        3,
        x,
        y,
        7 * (1 - t * 0.6),
        2.6,
        a - t * 1.2 * Math.sign(Math.cos(a)),
        Math.cos(a) * 0.7,
        0.5 - t * 0.6,
        30 + rand() * 225,
      )
    }
  }
  const t = new DataTexture(data, W, S, RGBAFormat)
  t.magFilter = NearestFilter
  t.minFilter = NearestFilter
  t.needsUpdate = true
  return t
}
