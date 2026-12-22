import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Combat, LOCK, type Player, turnTowards, WAVES } from '../../src/sim/combat'

const DT = 1 / 120
const flat = () => 0
const player = (): Player => ({
  pos: new Vector3(0, 500, 0),
  dir: new Vector3(0, 0, -1),
  speed: 0,
  rolling: false,
})
const idle = { fire: false, missile: false, flare: false }
/** A fight with one enemy already placed and no waves arriving. */
const duel = (kind: 'moth' | 'drum' | 'ace', z: number) => {
  const c = new Combat(flat)
  c.wave = WAVES.length
  const e = c.spawn(kind, new Vector3(0, 500, z), new Vector3(0, 0, -1))
  return { c, e }
}

describe('combat', () => {
  it('locks only when a target stays in front', () => {
    const { c } = duel('drum', -900)
    const p = player()
    c.step(p, idle, DT)
    expect(c.lock).toBeLessThan(0.1)
    for (let t = 0; t < LOCK.time + 0.1; t += DT) c.step(p, idle, DT)
    expect(c.lock).toBe(1)
    p.dir.set(0, 0, 1)
    c.step(p, idle, DT)
    expect(c.target).toBeNull()
    expect(c.lock).toBe(0)
  })
  it('a locked missile destroys a light enemy', () => {
    const { c } = duel('moth', -700)
    const p = player()
    p.speed = 170
    for (let i = 0; i < 120 * 8 && c.kills === 0; i++) {
      if (c.enemies[0]) p.dir.subVectors(c.enemies[0].pos, p.pos).normalize()
      c.step(p, { ...idle, missile: c.lock >= 1 }, DT)
    }
    expect(c.kills).toBe(1)
    expect(c.score).toBe(100)
  })
  it('missiles need a lock and fire once per press', () => {
    const { c } = duel('drum', -900)
    const p = player()
    c.step(p, { ...idle, missile: true }, DT)
    expect(c.missiles).toHaveLength(0)
    c.lock = 1
    c.step(p, idle, DT)
    for (let i = 0; i < 5; i++) c.step(p, { ...idle, missile: true }, DT)
    expect(c.missiles.filter((m) => m.friendly)).toHaveLength(1)
  })
  it('guns hit what they point at', () => {
    const { c, e } = duel('drum', -400)
    const hp = e.hp
    const p = player()
    for (let i = 0; i < 90; i++) {
      p.dir.subVectors(e.pos, p.pos).normalize()
      c.step(p, { ...idle, fire: true }, DT)
    }
    expect(e.hp).toBeLessThan(hp)
  })
  it('flares throw off incoming missiles; ignoring one hurts', () => {
    const run = (flare: boolean) => {
      const c = new Combat(flat)
      c.wave = WAVES.length
      const far = c.spawn('drum', new Vector3(0, 500, 4000), new Vector3(0, 0, 1))
      far.gunCooldown = far.missileCooldown = 999
      c.missiles.push({
        pos: new Vector3(0, 500, -900),
        dir: new Vector3(0, 0, 1),
        speed: 230,
        life: 9,
        friendly: false,
        target: -1,
        decoyed: false,
      })
      const p = player()
      for (let i = 0; i < 120 * 5; i++) c.step(p, { ...idle, flare: flare && i === 20 }, DT)
      return c
    }
    expect(run(false).health).toBeLessThan(100)
    expect(run(true).health).toBe(100)
  })
  it('runs through every wave and is won', () => {
    const c = new Combat(flat)
    const p = player()
    for (let i = 0; i < 120 * 60 && !c.over; i++) {
      c.step(p, idle, DT)
      c.health = 100
      for (const e of c.enemies) e.hp = 0
    }
    expect(c.wave).toBe(WAVES.length)
    expect(c.over).toBe('won')
  })
  it('is lost when health runs out', () => {
    const { c } = duel('moth', -900)
    c.hurt(500, new Vector3())
    c.step(player(), idle, DT)
    expect(c.over).toBe('lost')
    expect(c.health).toBe(0)
  })
  it('enemies stay above the land and on the map', () => {
    const hills = (x: number, z: number) => 300 + 280 * Math.sin(x / 500) * Math.cos(z / 420)
    const c = new Combat(hills, 4600, 3)
    const p = player()
    p.pos.y = 700
    for (let i = 0; i < 120 * 60; i++) {
      c.step(p, idle, DT)
      c.health = 100
      for (const e of c.enemies) {
        expect(e.pos.y).toBeGreaterThan(hills(e.pos.x, e.pos.z))
        expect(Math.hypot(e.pos.x, e.pos.z)).toBeLessThan(6200)
      }
    }
  })
  it('turns by the shortest way at a limited rate', () => {
    const d = new Vector3(0, 0, -1)
    turnTowards(d, new Vector3(1, 0, 0), 0.1)
    expect(Math.acos(d.dot(new Vector3(0, 0, -1)))).toBeCloseTo(0.1)
    turnTowards(d, new Vector3(1, 0, 0), 9)
    expect(d.x).toBeCloseTo(1)
  })
})
