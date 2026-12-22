import { describe, expect, it } from 'vitest'
import {
  feet,
  headingTicks,
  knots,
  ladderRungs,
  placeMarker,
  scopePoint,
} from '../../src/ui/instruments'

const rad = (d: number) => (d * Math.PI) / 180

describe('instruments', () => {
  it('heading tape wraps through north', () => {
    const t = headingTicks(rad(355), rad(30))
    expect(t.map((k) => k.label).filter(Boolean)).toEqual(['33', 'N'])
    expect(t.find((k) => k.label === 'N')!.offset).toBeCloseTo(rad(5))
  })
  it('ladder puts the horizon below the centre when climbing', () => {
    const zero = ladderRungs(rad(12), rad(30)).find((r) => r.deg === 0)!
    expect(zero.offset).toBeLessThan(0)
  })
  it('pins markers to the edge when out of view or behind', () => {
    expect(placeMarker(0, 0, false, 200, 100, 10)).toMatchObject({ x: 100, y: 50, onScreen: true })
    const right = placeMarker(3, 0, false, 200, 100, 10)
    expect(right.onScreen).toBe(false)
    expect(right.x).toBeCloseTo(190)
    const behind = placeMarker(0.2, 0, true, 200, 100, 10)
    expect(behind.onScreen).toBe(false)
    expect(behind.x).toBeCloseTo(10)
    expect(Number.isFinite(placeMarker(0, 0, true, 200, 100, 10).x)).toBe(true)
  })
  it('scope is heading up', () => {
    // Facing east, something to the east is straight ahead.
    const p = scopePoint(1000, 0, rad(90), 2000)
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(0.5)
    // and something to the south is on the right.
    expect(scopePoint(0, 1000, rad(90), 2000).x).toBeCloseTo(0.5)
  })
  it('converts units', () => {
    expect(knots(225)).toBe(437)
    expect(feet(329)).toBe(1080)
  })
})
