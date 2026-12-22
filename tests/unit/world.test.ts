import { beforeAll, describe, expect, it } from 'vitest'
import {
  createFlight,
  FLIGHT,
  neutralControls,
  steerTowards,
  stepFlight,
} from '../../src/sim/flight'
import { Race } from '../../src/sim/race'
import { MAP_IDS, MAPS } from '../../src/world/maps'
import {
  buildWorldNow,
  clearance,
  heightAt,
  PLAY_RADIUS,
  type WorldData,
} from '../../src/world/world'

describe.each(MAP_IDS)('map %s', (id) => {
  let w: WorldData
  beforeAll(() => {
    w = buildWorldNow(MAPS[id])
  })
  it('has finite land with both water and hills', () => {
    let lo = Infinity
    let hi = -Infinity
    let wet = 0
    for (const h of w.height) {
      if (!Number.isFinite(h)) throw new Error('bad height')
      lo = Math.min(lo, h)
      hi = Math.max(hi, h)
      if (h < 0) wet++
    }
    expect(lo).toBeLessThan(0)
    expect(hi).toBeGreaterThan(200)
    const share = wet / w.height.length
    expect(share).toBeGreaterThan(0.1)
    expect(share).toBeLessThan(0.8)
  })
  it('keeps the whole route clear and inside the map', () => {
    for (const { pos } of w.route) {
      expect(clearance(w, pos)).toBeGreaterThan(20)
      expect(Math.hypot(pos.x, pos.z)).toBeLessThan(PLAY_RADIUS)
    }
  })
  it('spawns in open air', () => {
    expect(clearance(w, w.spawn.pos)).toBeGreaterThan(30)
  })
  it('puts landmarks on suitable ground', () => {
    for (const l of w.landmarks) {
      const h = heightAt(w.height, l.pos.x, l.pos.z)
      expect(h, l.name).toBeGreaterThan(l.ground[0] - 4)
      expect(h, l.name).toBeLessThan(l.ground[1] + 12)
      expect(Math.hypot(l.pos.x, l.pos.z), l.name).toBeLessThan(PLAY_RADIUS)
    }
  })
  it('has solid landmarks', () => {
    for (const l of w.landmarks) {
      expect(l.parts.length, l.name).toBeGreaterThan(0)
      for (const s of l.parts) {
        const inside = l.pos.clone()
        inside.x += s.x
        inside.y += s.y + s.height - 2
        inside.z += s.z
        expect(clearance(w, inside), l.name).toBeLessThan(0)
      }
      expect(clearance(w, l.pos.clone().setY(l.pos.y + 330)), l.name).toBeGreaterThan(40)
    }
  })
  it('has villages with houses in them', () => {
    for (const l of w.landmarks.filter((k) => k.kind === 'village'))
      expect(l.parts.length, l.name).toBeGreaterThan(12)
  })
  it('can be raced from start to finish without a crash', () => {
    const s = createFlight(w.spawn.pos, w.spawn.heading)
    const race = new Race(w.gates)
    const c = neutralControls()
    let at = w.route.length - 8
    let lowest = Infinity
    const before = s.pos.clone()
    for (let i = 0; i < 120 * 160 && !race.finished; i++) {
      while (s.pos.distanceTo(w.route[at].pos) < 150) at = (at + 1) % w.route.length
      steerTowards(s, w.route[at].pos, c)
      before.copy(s.pos)
      stepFlight(s, c, FLIGHT.step)
      race.step(before, s.pos, FLIGHT.step)
      lowest = Math.min(lowest, clearance(w, s.pos))
    }
    expect(race.finished).toBe(true)
    expect(race.missed).toBe(0)
    expect(lowest).toBeGreaterThan(5)
  })
})
