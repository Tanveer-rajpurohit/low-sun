import type { Vector3 } from 'three'

export interface Gate {
  pos: Vector3
  /** Unit direction of travel through the gate */
  dir: Vector3
  radius: number
}

export type GateResult = 'none' | 'passed' | 'missed' | 'finished'

/** Ghost samples are flat numbers so they store compactly: x y z qx qy qz qw */
export const GHOST_STRIDE = 7
export const GHOST_RATE = 10

export class Race {
  next = 0
  time = 0
  /** Seconds in the air without penalties: the clock the ghost flies by */
  flown = 0
  started = false
  finished = false
  missed = 0
  splits: number[] = []
  readonly gates: Gate[]

  constructor(gates: Gate[]) {
    this.gates = gates
  }

  /** Call once per fixed step with the jet's positions before and after it. */
  step(before: Vector3, after: Vector3, dt: number): GateResult {
    if (this.finished) return 'none'
    if (this.started) {
      this.time += dt
      this.flown += dt
    }
    const gate = this.gates[this.next]
    const a = side(before, gate)
    const b = side(after, gate)
    if (!(a < 0 && b >= 0)) return 'none'
    const t = a / (a - b)
    const x = before.x + (after.x - before.x) * t - gate.pos.x
    const y = before.y + (after.y - before.y) * t - gate.pos.y
    const z = before.z + (after.z - before.z) * t - gate.pos.z
    const off = Math.hypot(x, y, z)
    // Far away the plane still gets crossed; that is not an attempt at the gate.
    if (off > gate.radius * 7) return 'none'
    const hit = off <= gate.radius
    if (!hit && !this.started) return 'none'
    this.started = true
    if (!hit) {
      this.missed++
      this.time += Race.penalty
    }
    this.splits.push(this.time)
    this.next++
    if (this.next === this.gates.length) {
      this.finished = true
      return 'finished'
    }
    return hit ? 'passed' : 'missed'
  }

  static readonly penalty = 3
}

const side = (p: Vector3, g: Gate) =>
  (p.x - g.pos.x) * g.dir.x + (p.y - g.pos.y) * g.dir.y + (p.z - g.pos.z) * g.dir.z

/** Boost gained per second for flying low: nothing above 70 m, most at 12 m. */
export function slipstreamGain(clearance: number) {
  if (clearance >= 70) return 0
  const t = 1 - Math.max(0, clearance - 12) / 58
  return 0.34 * t * t
}

/** Rounds first, so 59.9996 becomes 1:00.00 and never 0:60.00. */
export function formatTime(seconds: number) {
  const cs = Math.round(seconds * 100)
  const m = Math.floor(cs / 6000)
  const s = Math.floor((cs % 6000) / 100)
  return `${m}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`
}
