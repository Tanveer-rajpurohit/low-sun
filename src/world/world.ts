import { CatmullRomCurve3, Vector3 } from 'three'
import { clamp, lerp, rng, smoothstep } from '../core/math'
import { makeNoise } from '../core/noise'
import type { Gate } from '../sim/race'
import type { LandmarkSpec, MapDef } from './maps'
import { landmarkParts, type Part } from './solids'

export const WORLD_SIZE = 12288
export const GRID = 1024
export const CELL = WORLD_SIZE / GRID
export const HALF = WORLD_SIZE / 2
export const MASK = 512
const FIELD = 256
export const PLAY_RADIUS = 4900
export const CEILING = 1500

/** A thick line. Arches are chains of these: one shape for drawing and hitting. */
export interface Capsule {
  a: Vector3
  b: Vector3
  ra: number
  rb: number
}
export interface Landmark extends LandmarkSpec {
  parts: Part[]
  pos: Vector3
}

export interface WorldData {
  def: MapDef
  height: Float32Array
  /** RGBA: normal x, normal z, unused, unused. Grid resolution. */
  normals: Uint8Array
  /** RGBA: forest, sunlight, hollowness, lava. Mask resolution. */
  mask: Uint8Array
  arches: Capsule[][]
  landmarks: Landmark[]
  route: { pos: Vector3; dir: Vector3 }[]
  gates: Gate[]
  spawn: { pos: Vector3; heading: number }
  sun: Vector3
}

export function heightAt(height: Float32Array, x: number, z: number) {
  const gx = clamp((x + HALF) / CELL, 0, GRID - 1.001)
  const gz = clamp((z + HALF) / CELL, 0, GRID - 1.001)
  const ix = Math.floor(gx)
  const iz = Math.floor(gz)
  const fx = gx - ix
  const fz = gz - iz
  const i = iz * GRID + ix
  const a = height[i] + (height[i + 1] - height[i]) * fx
  const b = height[i + GRID] + (height[i + GRID + 1] - height[i + GRID]) * fx
  return a + (b - a) * fz
}

export const sunDirection = (def: MapDef) => {
  const { azimuth, elevation } = def.sun
  return new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  )
}

function bilinear(field: Float32Array, size: number, x: number, z: number) {
  const gx = clamp(((x + HALF) / WORLD_SIZE) * size, 0, size - 1.001)
  const gz = clamp(((z + HALF) / WORLD_SIZE) * size, 0, size - 1.001)
  const ix = Math.floor(gx)
  const iz = Math.floor(gz)
  const i = iz * size + ix
  const a = lerp(field[i], field[i + 1], gx - ix)
  const b = lerp(field[i + size], field[i + size + 1], gx - ix)
  return lerp(a, b, gz - iz)
}

/** Builds a whole map, yielding progress so the page stays responsive. */
export function* buildWorld(def: MapDef): Generator<number, WorldData> {
  const noise = makeNoise(def.seed)
  const sun = sunDirection(def)

  // 1. Route: a closed curve that the land is then carved around.
  const curve = new CatmullRomCurve3(
    def.route.map(([x, z]) => new Vector3(x, 0, z)),
    true,
    'centripetal',
  )
  const SAMPLES = 480
  const line = curve.getSpacedPoints(SAMPLES).slice(0, SAMPLES)
  // Settings follow the nearest control points, blended by distance along the curve.
  const marks = def.route.map(([x, z]) => {
    let best = 0
    for (let i = 1; i < SAMPLES; i++) {
      if (Math.hypot(line[i].x - x, line[i].z - z) < Math.hypot(line[best].x - x, line[best].z - z))
        best = i
    }
    return best
  })
  const along = (i: number, k: 2 | 3 | 4) => {
    for (let m = 0; m < marks.length; m++) {
      const from = marks[m]
      const to = m + 1 < marks.length ? marks[m + 1] : SAMPLES + marks[0]
      const at = i < marks[0] ? i + SAMPLES : i
      if (at >= from && at <= to) {
        return lerp(def.route[m][k], def.route[(m + 1) % marks.length][k], smoothstep(from, to, at))
      }
    }
    return def.route[0][k]
  }
  const widths = line.map((_, i) => along(i, 2))
  const floors = line.map((_, i) => along(i, 3))

  const dist = new Float32Array(FIELD * FIELD)
  const width = new Float32Array(FIELD * FIELD)
  const floor = new Float32Array(FIELD * FIELD)
  const progress = new Float32Array(FIELD * FIELD)
  for (let j = 0; j < FIELD; j++) {
    for (let i = 0; i < FIELD; i++) {
      const x = (i / FIELD) * WORLD_SIZE - HALF
      const z = (j / FIELD) * WORLD_SIZE - HALF
      let best = Infinity
      let at = 0
      for (let s = 0; s < SAMPLES; s++) {
        const dx = line[s].x - x
        const dz = line[s].z - z
        const d = dx * dx + dz * dz
        if (d < best) {
          best = d
          at = s
        }
      }
      const k = j * FIELD + i
      dist[k] = Math.sqrt(best)
      width[k] = widths[at]
      floor[k] = floors[at]
      progress[k] = at / SAMPLES
    }
    if (j % 64 === 63) yield 0.05 + (j / FIELD) * 0.1
  }

  // 2. Height, carved.
  const height = new Float32Array(GRID * GRID)
  for (let j = 0; j < GRID; j++) {
    const z = j * CELL - HALF
    for (let i = 0; i < GRID; i++) {
      const x = i * CELL - HALF
      let h = def.height(x, z, noise)
      const d = bilinear(dist, FIELD, x, z)
      if (d < 700) {
        const w = bilinear(width, FIELD, x, z) * (1 + noise(x / 170, z / 170) * 0.16)
        const f = bilinear(floor, FIELD, x, z)
        h = lerp(Math.min(h, f + noise(x / 60, z / 60) * 2), h, smoothstep(w * 0.8, w * 1.75, d))
      }
      height[j * GRID + i] = h
    }
    if (j % 48 === 47) yield 0.15 + (j / GRID) * 0.5
  }

  // 3. Normals.
  const normals = new Uint8Array(GRID * GRID * 4)
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const l = height[j * GRID + Math.max(0, i - 1)]
      const r = height[j * GRID + Math.min(GRID - 1, i + 1)]
      const u = height[Math.max(0, j - 1) * GRID + i]
      const d = height[Math.min(GRID - 1, j + 1) * GRID + i]
      const nx = l - r
      const nz = u - d
      const len = Math.hypot(nx, nz, 2 * CELL)
      const k = (j * GRID + i) * 4
      normals[k] = ((nx / len) * 0.5 + 0.5) * 255
      normals[k + 1] = ((nz / len) * 0.5 + 0.5) * 255
    }
    if (j % 256 === 255) yield 0.65 + (j / GRID) * 0.06
  }

  // 4. Forest, baked sunlight, hollows and lava.
  const mask = new Uint8Array(MASK * MASK * 4)
  const mc = WORLD_SIZE / MASK
  const flat = Math.hypot(sun.x, sun.z)
  for (let j = 0; j < MASK; j++) {
    const z = j * mc - HALF
    for (let i = 0; i < MASK; i++) {
      const x = i * mc - HALF
      const h = heightAt(height, x, z)
      const k = (j * MASK + i) * 4
      const n = (j * 2 * GRID + i * 2) * 4
      const nx = normals[n] / 127.5 - 1
      const nz = normals[n + 1] / 127.5 - 1
      const steep = nx * nx + nz * nz
      const d = bilinear(dist, FIELD, x, z)
      const cell = Math.floor((j / MASK) * FIELD) * FIELD + Math.floor((i / MASK) * FIELD)
      const lava = def.special(x, z, h, noise, d, progress[cell])
      const wooded = h > 2 ? def.forest(x, z, h, noise) * (1 - smoothstep(0.32, 0.52, steep)) : 0
      let light = 1
      for (let step = 1, t = 26; step < 26 && t < 3200; step++, t *= 1.22) {
        const above =
          h +
          3 +
          (sun.y / flat) * t -
          heightAt(height, x + (sun.x / flat) * t, z + (sun.z / flat) * t)
        light = Math.min(light, 0.5 + above / (t * 0.09 + 6))
        if (light <= 0) break
      }
      const s = 95
      const around =
        (heightAt(height, x - s, z) +
          heightAt(height, x + s, z) +
          heightAt(height, x, z - s) +
          heightAt(height, x, z + s)) /
        4
      mask[k] = wooded * (1 - lava) * 255
      mask[k + 1] = clamp(light, 0, 1) * 255
      mask[k + 2] = clamp(0.5 + (around - h) / 90, 0, 1) * 255
      mask[k + 3] = lava * 255
    }
    if (j % 32 === 31) yield 0.72 + (j / MASK) * 0.24
  }

  // 5. Flying line: above the highest ground nearby, then smoothed without dipping.
  const ys = line.map((p, i) => {
    let top = 0
    for (let a = 0; a < 8; a++) {
      top = Math.max(
        top,
        heightAt(
          height,
          p.x + Math.cos((a * Math.PI) / 4) * 42,
          p.z + Math.sin((a * Math.PI) / 4) * 42,
        ),
      )
    }
    return Math.max(top, heightAt(height, p.x, p.z)) + along(i, 4)
  })
  const base = [...ys]
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 0; i < SAMPLES; i++) {
      ys[i] = Math.max(
        base[i],
        (ys[(i + SAMPLES - 1) % SAMPLES] + ys[i] + ys[(i + 1) % SAMPLES]) / 3,
      )
    }
  }
  const points = line.map((p, i) => new Vector3(p.x, ys[i], p.z))
  const route = points.map((pos, i) => ({
    pos,
    dir: points[(i + 1) % SAMPLES]
      .clone()
      .sub(points[(i + SAMPLES - 1) % SAMPLES])
      .normalize(),
  }))

  // 6. Arches across the route.
  const arches = def.arches.map(([t, span, rise, thick], index) => {
    const at = route[Math.floor(t * SAMPLES)]
    const ground = Math.max(0, heightAt(height, at.pos.x, at.pos.z))
    const side = new Vector3(-at.dir.z, 0, at.dir.x).normalize()
    const rand = rng(def.seed + index)
    const chain: Capsule[] = []
    const SEG = 14
    let prev: Vector3 | null = null
    let prevR = 0
    for (let s = 0; s <= SEG; s++) {
      const a = -0.22 + (Math.PI + 0.44) * (s / SEG)
      const p = at.pos
        .clone()
        .addScaledVector(side, Math.cos(a) * (span + thick))
        .addScaledVector(at.dir, (rand() - 0.5) * thick * 0.5)
      p.y = ground + Math.sin(a) * rise
      const r = thick * (0.72 + 0.7 * Math.abs(Math.cos(a)) + (rand() - 0.5) * 0.25)
      if (prev) chain.push({ a: prev, b: p, ra: prevR, rb: r })
      prev = p
      prevR = r
    }
    return chain
  })

  // 7. Landmarks: nearest spot to the wish that suits the building.
  const landmarks = def.landmarks.map((spec, index) => {
    const [lo, hi] = spec.ground
    let best = { score: Infinity, x: spec.x, z: spec.z }
    for (let ring = 0; ring < 46; ring++) {
      const r = ring * 28
      const n = Math.max(1, Math.floor(ring * 5))
      for (let a = 0; a < n; a++) {
        const x = spec.x + Math.cos((a / n) * Math.PI * 2) * r
        const z = spec.z + Math.sin((a / n) * Math.PI * 2) * r
        const h = heightAt(height, x, z)
        const slope =
          Math.abs(heightAt(height, x + 30, z) - heightAt(height, x - 30, z)) +
          Math.abs(heightAt(height, x, z + 30) - heightAt(height, x, z - 30))
        const wrong = h < lo ? lo - h : h > hi ? h - hi : 0
        const blocked = bilinear(dist, FIELD, x, z) < 150 ? 400 : 0
        const outside = Math.max(0, Math.hypot(x, z) - 4300)
        const score = r * 0.12 + slope * 3 + wrong * 14 + blocked + outside * 2
        if (score < best.score) best = { score, x, z }
      }
    }
    const y = Math.max(heightAt(height, best.x, best.z), spec.kind === 'ship' ? -4 : 0)
    const parts = landmarkParts(
      spec.kind,
      def.seed + 77 + index,
      (dx, dz) => heightAt(height, best.x + dx, best.z + dz) - y,
      y,
    )
    return { ...spec, pos: new Vector3(best.x, y, best.z), parts }
  })

  const GATES = 24
  const gates: Gate[] = Array.from({ length: GATES }, (_, i) => {
    const at = route[Math.floor(((i + 0.6) / GATES) * SAMPLES)]
    return { pos: at.pos.clone(), dir: at.dir.clone(), radius: 34 }
  })
  const start = route[SAMPLES - 8]
  const spawn = {
    pos: start.pos.clone().add(new Vector3(0, 40, 0)),
    heading: -Math.atan2(start.dir.x, -start.dir.z),
  }
  return { def, height, normals, mask, arches, landmarks, route, gates, spawn, sun }
}

export function buildWorldNow(def: MapDef): WorldData {
  const job = buildWorld(def)
  for (;;) {
    const r = job.next()
    if (r.done) return r.value
  }
}

const ab = new Vector3()
const ap = new Vector3()
/** Distance from a point to the nearest arch surface. Negative is inside. */
export function archDistance(arches: Capsule[][], p: Vector3) {
  let best = Infinity
  for (const chain of arches) {
    if (Math.abs(chain[7].a.x - p.x) + Math.abs(chain[7].a.z - p.z) > 700) continue
    for (const c of chain) {
      ab.subVectors(c.b, c.a)
      ap.subVectors(p, c.a)
      const t = clamp(ap.dot(ab) / ab.lengthSq(), 0, 1)
      const d = ap.addScaledVector(ab, -t).length() - lerp(c.ra, c.rb, t)
      if (d < best) best = d
    }
  }
  return best
}

function landmarkDistance(landmarks: Landmark[], p: Vector3) {
  let best = Infinity
  for (const l of landmarks) {
    // Too far for any piece of it to matter.
    if (Math.abs(p.x - l.pos.x) > 600 || Math.abs(p.z - l.pos.z) > 600) continue
    for (const s of l.parts) {
      const side = Math.hypot(p.x - l.pos.x - s.x, p.z - l.pos.z - s.z) - s.radius
      const above = p.y - l.pos.y - s.y - s.height
      best = Math.min(best, side > 0 && above > 0 ? Math.hypot(side, above) : Math.max(side, above))
    }
  }
  return best
}

/** Metres to the nearest ground, water or arch below or beside the jet. */
export function clearance(w: WorldData, p: Vector3) {
  return Math.min(
    p.y - Math.max(0, heightAt(w.height, p.x, p.z)),
    archDistance(w.arches, p),
    landmarkDistance(w.landmarks, p),
  )
}
