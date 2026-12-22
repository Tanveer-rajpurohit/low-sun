import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { formatTime, type Gate, Race, slipstreamGain } from '../../src/sim/race'

const gates: Gate[] = [0, -100, -200].map((z) => ({
  pos: new Vector3(0, 50, z),
  dir: new Vector3(0, 0, -1),
  radius: 20,
}))
const cross = (r: Race, z: number, x = 0) =>
  r.step(new Vector3(x, 50, z + 5), new Vector3(x, 50, z - 5), 0.1)

describe('race', () => {
  it('starts the clock at the first gate and finishes at the last', () => {
    const r = new Race(gates)
    r.step(new Vector3(0, 50, 90), new Vector3(0, 50, 80), 5)
    expect(r.time).toBe(0)
    expect(cross(r, 0)).toBe('passed')
    expect(cross(r, -100)).toBe('passed')
    expect(cross(r, -200)).toBe('finished')
    expect(r.time).toBeCloseTo(0.2)
    expect(r.splits).toHaveLength(3)
  })
  it('a near miss costs time but moves on', () => {
    const r = new Race(gates)
    cross(r, 0)
    expect(cross(r, -100, 60)).toBe('missed')
    expect(r.missed).toBe(1)
    expect(r.time).toBeCloseTo(0.1 + Race.penalty)
    // The ghost flies by real seconds, so a penalty must not make it jump.
    expect(r.flown).toBeCloseTo(0.1)
    expect(r.next).toBe(2)
  })
  it('ignores wrong-way and far-off crossings', () => {
    const r = new Race(gates)
    expect(r.step(new Vector3(0, 50, -5), new Vector3(0, 50, 5), 0.1)).toBe('none')
    expect(cross(r, 0, 900)).toBe('none')
    expect(r.next).toBe(0)
  })
  it('rewards low flying', () => {
    expect(slipstreamGain(100)).toBe(0)
    expect(slipstreamGain(15)).toBeGreaterThan(slipstreamGain(40))
  })
  it('formats time without rolling over to 60 seconds', () => {
    expect(formatTime(59.9996)).toBe('1:00.00')
    expect(formatTime(83.456)).toBe('1:23.46')
  })
})
