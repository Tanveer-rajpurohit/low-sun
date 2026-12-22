import { clamp, wrapAngle } from '../core/math'

/** Pure layout maths for the instruments, kept apart from drawing so it can be tested. */

const POINTS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
/** Ticks every 10 degrees across the heading tape, with their offset in radians. */
export function headingTicks(heading: number, halfWidth: number) {
  const out: { offset: number; label: string }[] = []
  for (let d = 0; d < 360; d += 10) {
    const offset = wrapAngle((d * Math.PI) / 180 - heading)
    if (Math.abs(offset) > halfWidth) continue
    out.push({ offset, label: POINTS[d] ?? (d % 30 === 0 ? String(d / 10).padStart(2, '0') : '') })
  }
  return out.sort((a, b) => a.offset - b.offset)
}

/** Ladder rungs near the current pitch: angle in degrees and offset upwards in radians. */
export function ladderRungs(pitch: number, reach: number) {
  const out: { deg: number; offset: number }[] = []
  for (let deg = -80; deg <= 80; deg += 10) {
    const offset = (deg * Math.PI) / 180 - pitch
    if (Math.abs(offset) <= reach) out.push({ deg, offset })
  }
  return out
}

export interface Marker {
  x: number
  y: number
  /** False when it had to be pinned to the edge of the screen */
  onScreen: boolean
  angle: number
}
/** Places a projected point, or an arrow at the edge if it is out of view or behind. */
export function placeMarker(
  ndcX: number,
  ndcY: number,
  behind: boolean,
  w: number,
  h: number,
  margin: number,
): Marker {
  let x = ndcX
  let y = ndcY
  if (behind) {
    x = -x
    y = -y
  }
  const inside = !behind && Math.abs(x) < 1 - (2 * margin) / w && Math.abs(y) < 1 - (2 * margin) / h
  if (inside) return { x: (x * 0.5 + 0.5) * w, y: (0.5 - y * 0.5) * h, onScreen: true, angle: 0 }
  let px = x * w
  let py = -y * h
  if (Math.abs(px) + Math.abs(py) < 1e-6) py = 1
  const k = Math.min(
    (w / 2 - margin) / Math.max(1e-6, Math.abs(px)),
    (h / 2 - margin) / Math.max(1e-6, Math.abs(py)),
  )
  px *= k
  py *= k
  return { x: w / 2 + px, y: h / 2 + py, onScreen: false, angle: Math.atan2(py, px) }
}

/** World offset to scope position: x right, y ahead, both -1..1 at full range. */
export function scopePoint(dx: number, dz: number, heading: number, range: number) {
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  return { x: (dx * c + dz * s) / range, y: (dx * s - dz * c) / range }
}

export const knots = (ms: number) => Math.round(ms * 1.94384)
export const feet = (m: number) => Math.round((m * 3.28084) / 10) * 10
/** Needle angle for a dial that sweeps 270 degrees from lower left. */
export const needle = (v: number) => (-135 + 270 * clamp(v, 0, 1)) * (Math.PI / 180)
