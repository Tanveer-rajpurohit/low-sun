import { Vector3 } from 'three'
import { clamp, damp, rng } from '../core/math'

export type EnemyKind = 'moth' | 'drum' | 'ace'
export interface Enemy {
  id: number
  kind: EnemyKind
  pos: Vector3
  dir: Vector3
  speed: number
  hp: number
  bank: number
  mode: 'attack' | 'break'
  modeTime: number
  gunCooldown: number
  missileCooldown: number
  flares: number
  goal: Vector3
}
export interface Shot {
  pos: Vector3
  vel: Vector3
  life: number
  friendly: boolean
}
export interface Missile {
  pos: Vector3
  dir: Vector3
  speed: number
  life: number
  friendly: boolean
  /** Enemy id, or -1 when it is chasing the player */
  target: number
  decoyed: boolean
}
export interface Player {
  pos: Vector3
  dir: Vector3
  speed: number
  rolling: boolean
}
export interface CombatInput {
  fire: boolean
  missile: boolean
  flare: boolean
}
export type CombatEvent =
  | { type: 'gun' | 'missile' | 'flare' | 'hit' | 'hurt'; pos: Vector3 }
  | { type: 'kill'; pos: Vector3; kind: EnemyKind }
  | { type: 'wave'; wave: number }
  | { type: 'won' | 'lost' }

export const SPECS: Record<
  EnemyKind,
  { hp: number; speed: number; turn: number; radius: number; score: number }
> = {
  moth: { hp: 30, speed: 172, turn: 0.62, radius: 13, score: 100 },
  drum: { hp: 110, speed: 118, turn: 0.26, radius: 24, score: 300 },
  ace: { hp: 170, speed: 205, turn: 0.86, radius: 13, score: 1000 },
}
export const WAVES: readonly (readonly EnemyKind[])[] = [
  ['moth', 'moth', 'moth'],
  ['moth', 'moth', 'moth', 'moth', 'drum'],
  ['drum', 'drum', 'moth', 'moth', 'moth'],
  ['ace', 'moth', 'moth'],
]
export const LOCK = { range: 2400, cone: Math.cos(0.24), time: 0.9 } as const
const BULLET = 1150
const MAX_MISSILES = 4

const to = new Vector3()
const aim = new Vector3()
const tmp = new Vector3()

/** Turns a unit direction towards another by at most `max` radians. */
export function turnTowards(dir: Vector3, want: Vector3, max: number) {
  const angle = Math.acos(clamp(dir.dot(want), -1, 1))
  if (angle < 1e-5) return dir
  if (angle <= max) return dir.copy(want)
  tmp.copy(want).addScaledVector(dir, -dir.dot(want))
  if (tmp.lengthSq() < 1e-8) tmp.set(-dir.z, 0.01, dir.x)
  tmp.normalize()
  return dir.multiplyScalar(Math.cos(max)).addScaledVector(tmp, Math.sin(max)).normalize()
}

export class Combat {
  enemies: Enemy[] = []
  shots: Shot[] = []
  missiles: Missile[] = []
  events: CombatEvent[] = []
  health = 100
  ammo = MAX_MISSILES
  reload = 0
  flares = 3
  score = 0
  kills = 0
  wave = 0
  intermission = 2.5
  over: 'won' | 'lost' | null = null
  time = 0
  target: Enemy | null = null
  lock = 0
  /** Seconds since the last wound, used for slow repair */
  private calm = 0
  private gun = 0
  private missileHeld = false
  private flareHeld = false
  private nextId = 1
  private readonly rand: () => number
  private readonly ground: (x: number, z: number) => number
  private readonly radius: number

  constructor(ground: (x: number, z: number) => number, radius = 4600, seed = 7) {
    this.ground = ground
    this.radius = radius
    this.rand = rng(seed)
  }

  get incoming() {
    return this.missiles.some((m) => !m.friendly && !m.decoyed)
  }

  spawn(kind: EnemyKind, pos: Vector3, dir: Vector3): Enemy {
    const e: Enemy = {
      id: this.nextId++,
      kind,
      pos: pos.clone(),
      dir: dir.clone().normalize(),
      speed: SPECS[kind].speed,
      hp: SPECS[kind].hp,
      bank: 0,
      mode: 'attack',
      modeTime: 6 + this.rand() * 5,
      gunCooldown: 1 + this.rand() * 2,
      missileCooldown: 5 + this.rand() * 6,
      flares: kind === 'ace' ? 3 : 0,
      goal: pos.clone(),
    }
    this.enemies.push(e)
    return e
  }

  private startWave(p: Player) {
    const list = WAVES[this.wave]
    this.wave++
    this.events.push({ type: 'wave', wave: this.wave })
    const base = Math.atan2(p.dir.x, -p.dir.z)
    list.forEach((kind, i) => {
      const a = base + (i - (list.length - 1) / 2) * 0.34
      let x = p.pos.x + Math.sin(a) * 2300
      let z = p.pos.z - Math.cos(a) * 2300
      const d = Math.hypot(x, z)
      if (d > this.radius) {
        x *= this.radius / d
        z *= this.radius / d
      }
      const y = Math.max(this.ground(x, z) + 160, p.pos.y) + this.rand() * 90
      const pos = new Vector3(x, y, z)
      this.spawn(kind, pos, to.subVectors(p.pos, pos).setY(0).normalize())
    })
    this.flares = Math.min(3, this.flares + 1)
  }

  step(p: Player, input: CombatInput, dt: number) {
    if (this.over) return
    this.time += dt
    this.calm += dt
    if (this.calm > 6 && this.health < 60) this.health = Math.min(60, this.health + 4 * dt)

    if (this.enemies.length === 0) {
      if (this.wave >= WAVES.length) {
        this.over = 'won'
        this.events.push({ type: 'won' })
        return
      }
      this.intermission -= dt
      if (this.intermission <= 0) {
        this.startWave(p)
        this.intermission = 3
      }
    }
    this.updateLock(p, dt)
    this.playerWeapons(p, input, dt)
    for (const e of this.enemies) this.think(e, p, dt)
    this.moveShots(p, dt)
    this.moveMissiles(p, dt)
    this.enemies = this.enemies.filter((e) => e.hp > 0)
    if (this.target && this.target.hp <= 0) {
      this.target = null
      this.lock = 0
    }
    if (this.health <= 0) {
      this.health = 0
      this.over = 'lost'
      this.events.push({ type: 'lost' })
    }
  }

  private updateLock(p: Player, dt: number) {
    let best: Enemy | null = null
    let bestScore = LOCK.cone
    for (const e of this.enemies) {
      to.subVectors(e.pos, p.pos)
      const d = to.length()
      if (d > LOCK.range) continue
      const c = to.dot(p.dir) / d
      // Favour the current target slightly so the lock does not flicker.
      if (c > LOCK.cone && c + (e === this.target ? 0.012 : 0) > bestScore) {
        bestScore = c + (e === this.target ? 0.012 : 0)
        best = e
      }
    }
    if (best !== this.target) {
      this.target = best
      this.lock = 0
    }
    this.lock = best ? Math.min(1, this.lock + dt / LOCK.time) : 0
  }

  private playerWeapons(p: Player, input: CombatInput, dt: number) {
    this.gun -= dt
    if (input.fire && this.gun <= 0) {
      this.gun = 0.07
      aim.copy(p.dir)
      // Light aim help: a shot already close to the lead point is nudged onto it.
      if (this.target) {
        leadPoint(this.target.pos, this.target.dir, this.target.speed, p.pos, BULLET + p.speed, to)
        to.sub(p.pos).normalize()
        if (to.dot(p.dir) > Math.cos(0.075)) aim.lerp(to, 0.85).normalize()
      }
      this.shots.push({
        pos: p.pos.clone().addScaledVector(p.dir, 14),
        vel: aim.clone().multiplyScalar(BULLET + p.speed),
        life: 1.25,
        friendly: true,
      })
      this.events.push({ type: 'gun', pos: p.pos.clone() })
    }
    if (this.ammo < MAX_MISSILES) {
      this.reload += dt
      if (this.reload >= 5) {
        this.reload = 0
        this.ammo++
      }
    }
    if (input.missile && !this.missileHeld && this.ammo > 0 && this.target && this.lock >= 1) {
      this.ammo--
      this.missiles.push({
        pos: p.pos.clone().add(new Vector3(0, -3, 0)),
        dir: p.dir.clone(),
        speed: p.speed + 60,
        life: 7,
        friendly: true,
        target: this.target.id,
        decoyed: false,
      })
      this.events.push({ type: 'missile', pos: p.pos.clone() })
    }
    this.missileHeld = input.missile
    if (input.flare && !this.flareHeld && this.flares > 0) {
      this.flares--
      for (const m of this.missiles) if (!m.friendly) m.decoyed = true
      this.events.push({ type: 'flare', pos: p.pos.clone() })
    }
    this.flareHeld = input.flare
  }

  private think(e: Enemy, p: Player, dt: number) {
    const spec = SPECS[e.kind]
    to.subVectors(p.pos, e.pos)
    const d = to.length()
    e.modeTime -= dt
    if (e.mode === 'attack' && (d < 260 || e.modeTime <= 0) && e.kind !== 'drum') {
      e.mode = 'break'
      e.modeTime = 2.2 + this.rand() * 2.4
      const a = this.rand() * Math.PI * 2
      e.goal.set(
        e.pos.x + Math.cos(a) * 1500,
        e.pos.y + (this.rand() - 0.3) * 420,
        e.pos.z + Math.sin(a) * 1500,
      )
    } else if (e.mode === 'break' && e.modeTime <= 0) {
      e.mode = 'attack'
      e.modeTime = 7 + this.rand() * 6
    }
    if (e.mode === 'attack') leadPoint(p.pos, p.dir, p.speed, e.pos, BULLET, aim)
    else aim.copy(e.goal)
    aim.sub(e.pos)

    // Look ahead and climb over the land; stay on the map.
    let need = -Infinity
    for (const t of [0.6, 1.6, 2.8, 4]) {
      const x = e.pos.x + e.dir.x * e.speed * t
      const z = e.pos.z + e.dir.z * e.speed * t
      need = Math.max(need, Math.max(0, this.ground(x, z)) + 90 - (e.pos.y + e.dir.y * e.speed * t))
    }
    if (need > 0) aim.y = Math.max(aim.y, Math.hypot(aim.x, aim.z) * clamp(need / 90, 0.3, 1.6))
    if (e.pos.y > 1300) aim.y = Math.min(aim.y, -200)
    if (Math.hypot(e.pos.x, e.pos.z) > this.radius) aim.set(-e.pos.x, aim.y, -e.pos.z)
    aim.normalize()

    const side = e.dir.x * aim.z - e.dir.z * aim.x
    turnTowards(e.dir, aim, spec.turn * (need > 0 ? 1.7 : 1) * dt)
    e.bank = damp(e.bank, clamp(side * 3.2, -1.2, 1.2), 3, dt)
    e.speed = damp(e.speed, spec.speed * (e.mode === 'break' ? 1.12 : 1), 0.8, dt)
    e.pos.addScaledVector(e.dir, e.speed * dt)
    const floor = Math.max(0, this.ground(e.pos.x, e.pos.z)) + 25
    if (e.pos.y < floor) e.pos.y = floor

    e.gunCooldown -= dt
    e.missileCooldown -= dt
    to.subVectors(p.pos, e.pos).normalize()
    const facing = to.dot(e.dir)
    const free = e.kind === 'drum'
    if (d < 950 && (facing > 0.985 || free) && e.gunCooldown <= 0) {
      e.gunCooldown = e.kind === 'ace' ? 0.16 : free ? 0.55 : 0.3
      const spread = e.kind === 'ace' ? 0.016 : 0.028
      leadPoint(p.pos, p.dir, p.speed, e.pos, BULLET * 0.75, tmp)
      tmp.sub(e.pos).normalize()
      tmp.x += (this.rand() - 0.5) * 2 * spread
      tmp.y += (this.rand() - 0.5) * 2 * spread
      tmp.z += (this.rand() - 0.5) * 2 * spread
      this.shots.push({
        pos: e.pos.clone(),
        vel: tmp
          .clone()
          .normalize()
          .multiplyScalar(BULLET * 0.75),
        life: 1.4,
        friendly: false,
      })
    }
    const inbound = this.missiles.filter((m) => !m.friendly).length
    if (
      e.kind !== 'moth' &&
      d < 2200 &&
      d > 500 &&
      (facing > 0.93 || free) &&
      e.missileCooldown <= 0 &&
      inbound < 2
    ) {
      e.missileCooldown = e.kind === 'ace' ? 8 : 12
      this.missiles.push({
        pos: e.pos.clone(),
        dir: to.clone(),
        speed: 230,
        life: 9,
        friendly: false,
        target: -1,
        decoyed: false,
      })
      this.events.push({ type: 'missile', pos: e.pos.clone() })
    }
    if (e.flares > 0) {
      for (const m of this.missiles) {
        if (m.friendly && !m.decoyed && m.target === e.id && m.pos.distanceTo(e.pos) < 420) {
          e.flares--
          m.decoyed = true
          this.events.push({ type: 'flare', pos: e.pos.clone() })
          break
        }
      }
    }
  }

  private damage(e: Enemy, amount: number) {
    if (e.hp <= 0) return
    e.hp -= amount
    if (e.hp <= 0) {
      this.kills++
      this.score += SPECS[e.kind].score
      this.events.push({ type: 'kill', pos: e.pos.clone(), kind: e.kind })
    } else this.events.push({ type: 'hit', pos: e.pos.clone() })
  }

  hurt(amount: number, pos: Vector3) {
    this.health -= amount
    this.calm = 0
    this.events.push({ type: 'hurt', pos: pos.clone() })
  }

  private moveShots(p: Player, dt: number) {
    this.shots = this.shots.filter((s) => {
      s.life -= dt
      const travel = s.vel.length() * dt
      if (s.friendly) {
        for (const e of this.enemies) {
          if (e.hp > 0 && segmentDistance(s.pos, s.vel, travel, e.pos) < SPECS[e.kind].radius) {
            this.damage(e, 6)
            return false
          }
        }
      } else if (segmentDistance(s.pos, s.vel, travel, p.pos) < 7) {
        // A well-timed roll slips the shot.
        if (!p.rolling) this.hurt(4, p.pos)
        return false
      }
      s.pos.addScaledVector(s.vel, dt)
      return s.life > 0 && s.pos.y > this.ground(s.pos.x, s.pos.z)
    })
  }

  private moveMissiles(p: Player, dt: number) {
    this.missiles = this.missiles.filter((m) => {
      m.life -= dt
      const enemy = m.friendly ? this.enemies.find((e) => e.id === m.target && e.hp > 0) : undefined
      const goal = m.friendly ? enemy?.pos : p.pos
      m.speed = Math.min(m.friendly ? 620 : 430, m.speed + 260 * dt)
      if (goal && !m.decoyed) {
        const dir = m.friendly ? enemy!.dir : p.dir
        const speed = m.friendly ? enemy!.speed : p.speed
        leadPoint(goal, dir, speed, m.pos, m.speed, to)
        to.sub(m.pos).normalize()
        // Rolling as it arrives makes it lose its grip.
        turnTowards(m.dir, to, (m.friendly ? 2.3 : p.rolling ? 0.25 : 1.05) * dt)
        const reach = m.friendly ? SPECS[enemy!.kind].radius + 6 : 9
        if (segmentDistance(m.pos, m.dir, m.speed * dt, goal) < reach) {
          if (m.friendly) this.damage(enemy!, 65)
          else this.hurt(26, p.pos)
          return false
        }
      }
      m.pos.addScaledVector(m.dir, m.speed * dt)
      return m.life > 0 && m.pos.y > Math.max(0, this.ground(m.pos.x, m.pos.z))
    })
  }
}

/** Where to aim so a projectile meets a target that keeps going straight. */
export function leadPoint(
  target: Vector3,
  dir: Vector3,
  speed: number,
  from: Vector3,
  shot: number,
  out: Vector3,
) {
  const t = Math.min(2.5, target.distanceTo(from) / shot)
  return out.copy(target).addScaledVector(dir, speed * t)
}

const seg = new Vector3()
/** Closest distance from a point to the path covered this step (fast shots skip over targets otherwise). */
function segmentDistance(start: Vector3, dir: Vector3, length: number, p: Vector3) {
  const l = dir.length()
  seg.subVectors(p, start)
  const t = clamp(seg.dot(dir) / l, 0, length)
  return seg.addScaledVector(dir, -t / l).length()
}
