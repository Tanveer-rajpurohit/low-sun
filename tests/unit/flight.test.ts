import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  bankOf,
  boundaryAssist,
  type Controls,
  createFlight,
  FLIGHT,
  headingOf,
  neutralControls,
  steerTowards,
  stepFlight,
} from '../../src/sim/flight'

const fly = (
  seconds: number,
  input: Partial<Controls>,
  s = createFlight(new Vector3(0, 500, 0), 0),
  dt: number = FLIGHT.step,
) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) stepFlight(s, { ...neutralControls(), ...input }, dt)
  return s
}

describe('flight', () => {
  it('flies straight and level hands off', () => {
    const s = fly(4, {})
    expect(Math.abs(s.pos.x)).toBeLessThan(0.01)
    expect(s.pos.y).toBeCloseTo(500, 1)
    expect(s.pos.z).toBeLessThan(-700)
  })
  it('steering right turns right and drops the right wing', () => {
    const s = fly(1.5, { steerX: 1 })
    expect(headingOf(s.quat)).toBeGreaterThan(0.4)
    expect(headingOf(s.quat)).toBeLessThan(Math.PI)
    expect(bankOf(s.quat)).toBeGreaterThan(0.8)
  })
  it('levels itself after a turn', () => {
    const s = fly(2, {}, fly(1.5, { steerX: -1 }))
    expect(Math.abs(bankOf(s.quat))).toBeLessThan(0.05)
  })
  it('pulling up over the top reverses course and ends upright', () => {
    const s = createFlight(new Vector3(0, 500, 0), 0)
    const up = () => new Vector3(0, 1, 0).applyQuaternion(s.quat).y
    const north = () => new Vector3(0, 0, -1).applyQuaternion(s.quat).z < 0
    let i = 0
    while (north() && i++ < 120 * 5) stepFlight(s, { ...neutralControls(), steerY: 1 }, FLIGHT.step)
    expect(north()).toBe(false)
    expect(up()).toBeLessThan(0)
    // Keep pulling until clear of the vertical, as a pilot would, then let go.
    for (let k = 0; k < 60; k++) stepFlight(s, { ...neutralControls(), steerY: 1 }, FLIGHT.step)
    for (let k = 0; k < 120 * 3; k++) stepFlight(s, neutralControls(), FLIGHT.step)
    expect(north()).toBe(false)
    expect(up()).toBeGreaterThan(0.6)
  })
  it('boost is faster and runs out; brake is slower', () => {
    const b = fly(2, { boost: true })
    expect(b.speed).toBeGreaterThan(FLIGHT.cruise + 60)
    expect(b.boost).toBeLessThan(0.3)
    expect(fly(4, { boost: true }, b).boosting).toBe(false)
    expect(fly(3, { brake: true }).speed).toBeLessThan(140)
  })
  it('an evasive roll ends upright', () => {
    const s = fly(1 / 120, { roll: 1 })
    let peak = 0
    for (let i = 0; i < 240; i++) {
      stepFlight(s, neutralControls(), FLIGHT.step)
      peak = Math.max(peak, Math.abs(bankOf(s.quat)))
    }
    expect(peak).toBeGreaterThan(3)
    expect(Math.abs(bankOf(s.quat))).toBeLessThan(0.05)
  })
  it('steps finely enough that halving the step changes little', () => {
    const start = () => createFlight(new Vector3(0, 500, 0), 0)
    const a = fly(3, { steerX: 0.7, steerY: 0.2 }, start(), 1 / 120)
    const b = fly(3, { steerX: 0.7, steerY: 0.2 }, start(), 1 / 240)
    expect(a.pos.distanceTo(b.pos)).toBeLessThan(4)
  })
  it('turns back at the edge of the map', () => {
    const s = createFlight(new Vector3(0, 500, -5000), 0)
    for (let i = 0; i < 120 * 25; i++) {
      const c = neutralControls()
      boundaryAssist(s, c, 5000, 1500)
      stepFlight(s, c, FLIGHT.step)
      expect(Math.hypot(s.pos.x, s.pos.z)).toBeLessThan(6100)
    }
    expect(Math.hypot(s.pos.x, s.pos.z)).toBeLessThan(5400)
  })
  it('autopilot reaches a point', () => {
    const s = createFlight(new Vector3(0, 500, 0), 0)
    const target = new Vector3(900, 700, -1800)
    let best = Infinity
    for (let i = 0; i < 120 * 14; i++) {
      stepFlight(s, steerTowards(s, target, neutralControls()), FLIGHT.step)
      best = Math.min(best, s.pos.distanceTo(target))
    }
    expect(best).toBeLessThan(30)
  })
})
