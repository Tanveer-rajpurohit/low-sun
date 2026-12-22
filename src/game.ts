import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  Group,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Audio } from './audio/audio'
import { type Action, Input } from './core/input'
import { clamp, damp, lerp, smoothstep } from './core/math'
import { Pace } from './core/pace'
import { loadSave, writeSave } from './core/save'
import { Aircraft, WINGTIPS } from './jet/aircraft'
import { Particles, Trail } from './render/effects'
import { Pipeline, QUALITY } from './render/pipeline'
import { solidMaterial } from './render/solid'
import { hex, U } from './render/uniforms'
import { Combat, type CombatInput } from './sim/combat'
import {
  bankOf,
  boundaryAssist,
  createFlight,
  FLIGHT,
  type FlightState,
  FORWARD,
  headingOf,
  neutralControls,
  steerTowards,
  stepFlight,
} from './sim/flight'
import { GHOST_RATE, GHOST_STRIDE, Race, slipstreamGain } from './sim/race'
import { Hud, PANEL } from './ui/hud'
import type { MapId } from './world/maps'
import { Stage } from './world/stage'
import { CEILING, clearance, heightAt, PLAY_RADIUS } from './world/world'

export type Mode = 'free' | 'race' | 'sortie'
export type Phase = 'menu' | 'loading' | 'flying' | 'crashed' | 'paused' | 'results'
export interface Result {
  mode: Mode
  won: boolean
  time?: number
  best?: number
  record?: boolean
  missed?: number
  score?: number
  kills?: number
}

const UP = new Vector3(0, 1, 0)
const HULL = 4
const tmp = new Vector3()
const tmp2 = new Vector3()
const qa = new Quaternion()

function gateGeometry() {
  const parts: BufferGeometry[] = []
  // A square kite of four painted beams, standing on its corner.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4
    for (let k = -2; k <= 2; k++) {
      const b = new BoxGeometry(2.6, 9.4, 2.6).toNonIndexed()
      b.translate(24.5, k * 9.8, 0).rotateZ(a)
      const n = b.getAttribute('position').count
      const c = k % 2 === 0 ? [1, 0.96, 0.9, 1] : [0.93, 0.26, 0.17, 1]
      const data = new Float32Array(n * 4)
      for (let v = 0; v < n; v++) data.set(c, v * 4)
      b.setAttribute('color', new BufferAttribute(data, 4))
      b.deleteAttribute('uv')
      parts.push(b)
    }
  }
  return mergeGeometries(parts)
}

export class Game {
  readonly save = loadSave()
  readonly audio = new Audio(this.save.settings)
  readonly pipe: Pipeline
  readonly stage = new Stage()
  readonly input: Input
  readonly hud: Hud
  readonly camera = new PerspectiveCamera(64, 1, 1.2, 24000)
  readonly calm = matchMedia('(prefers-reduced-motion: reduce)')
  phase: Phase = 'loading'
  mode: Mode = 'free'
  map: MapId = 'ember'
  cockpit = false
  flight: FlightState = createFlight(new Vector3(), 0)
  race: Race | null = null
  combat: Combat | null = null
  /** Tests and the menu let the machine fly */
  autopilot = false
  onPhase: (p: Phase, r?: Result) => void = () => {}
  onQuality: (name: string) => void = () => {}

  private jet!: Aircraft
  private ghost!: Aircraft
  private readonly foes = new Map<number, Aircraft>()
  private readonly gates: Mesh[] = []
  private readonly gateRoot = new Group()
  private readonly trails = [0, 1].map(() => new Trail(80, 0.16, new Vector3(1, 0.98, 0.94)))
  private readonly controls = neutralControls()
  private readonly before = new Vector3()
  private readonly beforeQuat = new Quaternion()
  private readonly drawPos = new Vector3()
  private readonly drawQuat = new Quaternion()
  private readonly camDir = new Vector3(0, 0, -1)
  private camRoll = 0
  private shake = 0
  private lag = 0
  private accumulator = 0
  private last = 0
  private clearNow = 100
  private climb = 0
  private crashTime = 0
  private endTime = 0
  private message = ''
  private messageTime = 0
  private lockHeard = false
  private recordClock = 0
  private readonly recording: number[] = []
  private routeAt = 0
  private trailClock = 0
  private fade = 1
  private cover = 1
  private coverTo = 1
  private readonly pace = new Pace()
  private level = 0
  private flownFor = 0
  private readonly dust = new Vector3()
  private pads = 0
  /** Asked to pause while a crash or a wipe was playing */
  private pauseNext = false
  private halted = false

  constructor(view: HTMLCanvasElement, hud: HTMLCanvasElement) {
    this.pipe = new Pipeline(view)
    this.hud = new Hud(hud)
    this.input = new Input(document.querySelector<HTMLElement>('#stage')!, this.save.settings)
    this.input.onAction = (a) => this.action(a)
    this.input.onLockLost = () => this.pause()
    this.level = Math.max(
      0,
      QUALITY.findIndex((q) => q.name === this.save.settings.quality),
    )
    this.stage.scene.add(this.gateRoot, ...this.trails.map((t) => t.mesh))
    addEventListener('resize', () => this.resize())
    addEventListener('blur', () => this.pause())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause()
      this.audio.sleep(document.hidden)
    })
    this.resize()
  }

  /** Call once models are loaded. */
  ready() {
    this.jet = new Aircraft('heron')
    this.ghost = new Aircraft('heron')
    this.ghost.fade = 0.4
    this.ghost.group.visible = false
    const g = gateGeometry()
    const material = solidMaterial({ stroke: 0.05 })
    for (let i = 0; i < 24; i++) {
      const m = new Mesh(g, material)
      this.gates.push(m)
      this.gateRoot.add(m)
    }
    this.stage.scene.add(this.jet.group, this.ghost.group)
  }

  resize() {
    this.pipe.quality = QUALITY[this.level]
    this.pipe.resize()
    this.hud.resize(this.pipe.width, this.pipe.height, this.pipe.canvas.style)
    this.camera.aspect = this.pipe.width / this.pipe.height
    this.measurePads()
  }
  /** The readouts sit above the touch buttons, however many rows those wrap into. */
  measurePads() {
    const pads = document.querySelector<HTMLElement>('#touch')!.offsetHeight
    const shown = this.pipe.canvas.offsetHeight || 1
    this.pads = Math.round((pads * this.pipe.height) / shown)
  }
  setQuality(name: string) {
    this.save.settings.quality = name as typeof this.save.settings.quality
    this.level = Math.max(
      0,
      QUALITY.findIndex((q) => q.name === name),
    )
    this.resize()
    writeSave(this.save)
  }

  // --- Moving between places --------------------------------------------

  private async wipe(to: number) {
    this.coverTo = to
    if (this.calm.matches || document.hidden) this.cover = to
    while (Math.abs(this.cover - to) > 0.001) await new Promise((r) => setTimeout(r, 16))
  }

  /** Drops any result still on its way, so it cannot surface in the next round. */
  private leaveRound() {
    this.pending = null
    this.endTime = 0
    this.pauseNext = false
  }

  async toMenu(map: MapId, progress: (n: number) => void = () => {}) {
    this.leaveRound()
    this.setPhase('loading')
    this.input.active = false
    this.input.unlock()
    if (this.stage.world) await this.wipe(1)
    this.map = map
    this.clearRound()
    if (this.stage.world?.def.id !== map) await this.stage.load(map, progress)
    this.begin('free')
    this.audio.setScore(this.stage.world.def.score)
    this.autopilot = true
    this.setPhase('menu')
    this.pipe.post.uInk.value.copy(hex(this.stage.world.def.palette.ink))
    void this.wipe(0)
  }

  async play(mode: Mode) {
    this.leaveRound()
    this.setPhase('loading')
    await this.wipe(1)
    this.autopilot = false
    this.begin(mode)
    this.input.release()
    this.input.active = true
    this.setPhase('flying')
    const say = {
      free: this.stage.world.def.name,
      race: 'Fly low to fill boost',
      sortie: 'Four waves inbound',
    }[mode]
    this.say(say, 3.5)
    void this.wipe(0)
    if (this.pauseNext) this.pause()
  }
  restart() {
    if (this.phase === 'menu' || this.phase === 'loading') return
    this.input.lock()
    void this.play(this.mode)
  }

  private clearRound() {
    this.combat = null
    this.race = null
    for (const f of this.foes.values()) f.dispose()
    this.foes.clear()
    this.stage.particles.clear()
    for (const t of this.trails) t.clear()
    this.ghost.group.visible = false
  }

  private begin(mode: Mode) {
    const w = this.stage.world
    this.clearRound()
    this.mode = mode
    this.flight = createFlight(w.spawn.pos, w.spawn.heading)
    this.routeAt = w.route.length - 8
    this.endTime = 0
    this.crashTime = 0
    this.flownFor = 0
    this.accumulator = 0
    this.recording.length = 0
    this.recordClock = 0
    this.lockHeard = false
    if (mode === 'race') {
      this.race = new Race(w.gates)
      w.gates.forEach((g, i) => {
        const m = this.gates[i]
        m.position.copy(g.pos)
        m.lookAt(tmp.copy(g.pos).add(g.dir))
        m.visible = true
      })
    }
    if (mode === 'sortie') {
      this.combat = new Combat(
        (x, z) => heightAt(w.height, x, z),
        4300,
        Math.floor(Math.random() * 1e6),
      )
      this.flight.pos.y = Math.max(
        this.flight.pos.y,
        heightAt(w.height, this.flight.pos.x, this.flight.pos.z) + 380,
      )
    }
    this.gateRoot.visible = mode === 'race'
    this.snapCamera()
  }

  private snapCamera() {
    this.before.copy(this.flight.pos)
    this.beforeQuat.copy(this.flight.quat)
    this.camDir.copy(FORWARD).applyQuaternion(this.flight.quat)
    this.camRoll = 0
    for (const t of this.trails) t.clear()
  }

  private setPhase(p: Phase, r?: Result) {
    this.phase = p
    this.onPhase(p, r)
    this.measurePads()
  }
  pause() {
    // Mid-crash or mid-wipe there is nothing to freeze yet: stop as soon as flying starts.
    if (this.phase === 'crashed' || this.phase === 'loading') this.pauseNext = true
    if (this.phase !== 'flying' || this.autopilot) return
    this.pauseNext = false
    this.input.active = false
    this.input.release()
    this.input.unlock()
    this.setPhase('paused')
  }
  resume() {
    if (this.phase !== 'paused') return
    this.input.active = true
    this.input.lock()
    this.last = performance.now()
    this.setPhase('flying')
  }
  private action(a: Action) {
    if (a === 'mute') {
      this.save.settings.muted = !this.save.settings.muted
      this.audio.applyVolume()
      writeSave(this.save)
    } else if (a === 'pause') {
      if (this.phase === 'paused') this.resume()
      else this.pause()
    } else if (this.phase !== 'flying') return
    else if (a === 'camera') this.cockpit = !this.cockpit
    else if (a === 'restart') this.restart()
  }
  /** Ends everything for good, when the graphics card has gone. */
  halt() {
    this.halted = true
    this.onPhase = () => {}
    this.input.active = false
    this.input.release()
    this.input.unlock()
    this.audio.sleep(true)
  }
  say(text: string, seconds: number) {
    this.message = text.toUpperCase()
    this.messageTime = seconds
  }

  // --- Simulation -------------------------------------------------------

  /** One fixed step. Everything that decides the outcome happens here. */
  private step() {
    const dt = FLIGHT.step
    const s = this.flight
    const w = this.stage.world
    this.before.copy(s.pos)
    this.beforeQuat.copy(s.quat)
    const c = this.controls
    if (this.autopilot) {
      // Follow the flying line, looking a little ahead.
      const n = w.route.length
      for (let k = 0; k < 40 && s.pos.distanceTo(w.route[this.routeAt].pos) < 150; k++)
        this.routeAt = (this.routeAt + 1) % n
      steerTowards(s, w.route[this.routeAt].pos, c)
      c.boost = c.brake = false
      c.roll = 0
    } else {
      Object.assign(c, this.input.controls)
      this.input.controls.roll = 0
      if (boundaryAssist(s, c, PLAY_RADIUS, CEILING) > 0.3 && this.messageTime <= 0)
        this.say('Turning back', 1.5)
    }
    const rolling = s.rollTime > 0
    stepFlight(s, c, dt)
    if (!rolling && s.rollTime > 0) this.audio.roll()
    this.climb = (s.pos.y - this.before.y) / dt
    this.clearNow = clearance(w, s.pos)
    this.flownFor += dt
    if (this.mode === 'race') s.boost = Math.min(1, s.boost + slipstreamGain(this.clearNow) * dt)

    if (this.race && !this.race.finished) {
      const r = this.race.step(this.before, s.pos, dt)
      if (r === 'passed' || r === 'finished') {
        this.audio.gate(this.race.next)
        s.boost = Math.min(1, s.boost + 0.06)
        for (let i = 0; i < 16; i++) {
          tmp
            .set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
            .multiplyScalar(90)
            .addScaledVector(this.camDir, 90)
          this.stage.particles.add(s.pos, {
            vel: tmp,
            life: 0.7,
            size: 0.7,
            from: Particles.fire,
            to: Particles.ember,
            stretch: 3,
            glow: true,
          })
        }
      } else if (r === 'missed') {
        this.audio.miss()
        this.say(`Missed, +${Race.penalty} seconds`, 1.6)
      }
      if (this.race.started) {
        this.recordClock -= dt
        if (this.recordClock <= 0) {
          this.recordClock += 1 / GHOST_RATE
          const q = s.quat
          for (const v of [s.pos.x, s.pos.y, s.pos.z]) this.recording.push(Math.round(v * 10) / 10)
          for (const v of [q.x, q.y, q.z, q.w]) this.recording.push(Math.round(v * 1000) / 1000)
        }
      }
      if (this.race.finished) this.finishRace()
    }
    if (this.mode === 'free' && !this.autopilot) this.look()
    if (this.combat) this.fight(dt)
    // A grace moment after the round is decided, and none for the autopilot in menus.
    if (this.clearNow < HULL && this.phase === 'flying' && !this.endTime) this.crash()
  }

  private look() {
    const id = this.map
    const list = this.save.found[id] ?? []
    for (const l of this.stage.world.landmarks) {
      if (list.includes(l.name) || l.pos.distanceTo(this.flight.pos) > 380) continue
      this.save.found[id] = [...list, l.name]
      writeSave(this.save)
      this.audio.found()
      this.say(
        list.length + 1 === this.stage.world.landmarks.length
          ? `${l.name}. That is all five`
          : l.name,
        4,
      )
      return
    }
  }

  private fight(dt: number) {
    const c = this.combat!
    const s = this.flight
    const input: CombatInput = {
      fire: this.input.fire,
      missile: this.input.missile,
      flare: this.input.flare,
    }
    c.step(
      {
        pos: s.pos,
        dir: tmp2.copy(FORWARD).applyQuaternion(s.quat).clone(),
        speed: s.speed,
        rolling: s.rollTime > 0,
      },
      input,
      dt,
    )
    for (const e of c.events) {
      if (e.type === 'gun') this.audio.gun()
      else if (e.type === 'missile') this.audio.missile()
      else if (e.type === 'flare') {
        this.audio.flare()
        for (let i = 0; i < 14; i++) {
          tmp.set((Math.random() - 0.5) * 90, -20 - Math.random() * 30, (Math.random() - 0.5) * 90)
          this.stage.particles.add(e.pos, {
            vel: tmp,
            life: 1.4,
            size: 1.8,
            drag: 1,
            from: Particles.fire,
            to: Particles.ember,
            glow: true,
          })
        }
      } else if (e.type === 'hit') {
        this.audio.hit()
        const foe = c.target && this.foes.get(c.target.id)
        if (foe) foe.hit = 0.8
      } else if (e.type === 'hurt') {
        this.audio.hurt()
        this.pipe.post.uHurt.value = 1
        this.shake = 1
      } else if (e.type === 'kill') {
        this.stage.particles.explode(e.pos, e.kind === 'drum' ? 2 : 1.3)
        this.audio.explode(clamp(1.2 - e.pos.distanceTo(s.pos) / 2600, 0.25, 1))
        this.say(e.kind === 'ace' ? 'Ace down' : 'Splash one', 1.4)
      } else if (e.type === 'wave')
        this.say(e.wave === 4 ? 'The ace is here' : `Wave ${e.wave}`, 2.4)
      else if (e.type === 'won') {
        this.say('Sky is yours', 3)
        this.endTime = 2.6
      } else if (e.type === 'lost') this.crash()
    }
    c.events.length = 0
    if (c.lock >= 1 && !this.lockHeard) this.audio.locked()
    this.lockHeard = c.lock >= 1
    if (c.incoming) this.audio.warn('missile')
  }

  private crash() {
    this.stage.particles.explode(this.flight.pos, 1.8)
    this.audio.explode(1)
    this.shake = this.calm.matches ? 0 : 2
    this.jet.group.visible = false
    this.crashTime = 1.5
    if (this.combat && this.combat.health > 0) this.combat.hurt(35, this.flight.pos)
    this.setPhase('crashed')
  }

  /** Back into clear air: the flying line if it is near, otherwise high above the land. */
  private recover() {
    if (this.combat && this.combat.health <= 0) {
      this.finish({
        mode: 'sortie',
        won: false,
        score: this.combat.score,
        kills: this.combat.kills,
      })
      return
    }
    const w = this.stage.world
    const { boost } = this.flight
    if (this.race) {
      const g = w.gates[Math.max(0, this.race.next - 1)]
      const from = this.race.next === 0 ? w.spawn.pos : g.pos
      const dir = this.race.next === 0 ? w.gates[0].dir : g.dir
      this.flight = createFlight(from, -Math.atan2(dir.x, -dir.z))
    } else {
      const heading = headingOf(this.flight.quat)
      const p = this.flight.pos
      let top = 0
      for (let d = 0; d <= 1100; d += 45)
        top = Math.max(
          top,
          heightAt(w.height, p.x + Math.sin(heading) * d, p.z - Math.cos(heading) * d),
        )
      this.flight = createFlight(tmp.set(p.x, top + 230, p.z), -heading)
    }
    this.flight.boost = boost
    this.snapCamera()
    this.setPhase('flying')
    if (this.pauseNext) this.pause()
  }

  private finishRace() {
    const r = this.race!
    const old = this.save.best[this.map]
    const record = !old || r.time < old.time
    if (record)
      this.save.best[this.map] = { time: r.time, splits: [...r.splits], ghost: [...this.recording] }
    writeSave(this.save)
    this.say(record ? 'New best' : 'Finished', 3)
    this.endTime = 2
    this.pending = {
      mode: 'race',
      won: true,
      time: r.time,
      best: Math.min(r.time, old?.time ?? r.time),
      record,
      missed: r.missed,
    }
  }
  private pending: Result | null = null

  private finish(result: Result) {
    if (result.mode === 'sortie') {
      const best = this.save.score[this.map] ?? 0
      result.record = (result.score ?? 0) > best
      result.best = Math.max(best, result.score ?? 0)
      this.save.score[this.map] = result.best
      writeSave(this.save)
    }
    this.pending = null
    this.input.active = false
    this.input.release()
    this.input.unlock()
    this.autopilot = false
    this.setPhase('results', result)
  }

  // --- Frame ------------------------------------------------------------

  start() {
    this.last = performance.now()
    const loop = (now: number) => {
      if (this.halted) return
      requestAnimationFrame(loop)
      const raw = (now - this.last) / 1000
      this.last = now
      this.frame(clamp(raw, 0, 0.1))
      this.watchSpeed(raw)
    }
    requestAnimationFrame(loop)
  }

  /** Steps quality down once when the machine clearly cannot keep up. */
  private watchSpeed(raw: number) {
    if (
      this.save.settings.quality !== 'auto' ||
      document.hidden ||
      this.phase === 'loading' ||
      raw > 0.4
    )
      return this.pace.reset()
    if (this.pace.tooSlow(raw) && this.level < QUALITY.length - 1) {
      this.level++
      this.resize()
      this.onQuality(QUALITY[this.level].name)
    }
  }

  /** Runs the simulation alone, for tests. */
  advance(seconds: number) {
    for (let t = 0; t < seconds; t += FLIGHT.step) {
      if (this.phase !== 'flying') {
        if (this.phase !== 'crashed') break
        this.tickRound(FLIGHT.step)
        continue
      }
      this.step()
      this.tickRound(FLIGHT.step)
    }
  }

  private tickRound(dt: number) {
    if (this.phase === 'crashed') {
      this.crashTime -= dt
      if (this.crashTime <= 0) this.recover()
    } else if (this.endTime > 0) {
      this.endTime -= dt
      if (this.endTime <= 0) {
        this.finish(
          this.pending ?? {
            mode: 'sortie',
            won: true,
            score: this.combat!.score,
            kills: this.combat!.kills,
          },
        )
      }
    }
  }

  frame(dt: number) {
    if (!this.stage.world || !this.jet) return
    const p = this.pipe.post
    this.cover += clamp(this.coverTo - this.cover, -dt / 0.42, dt / 0.42)
    p.uCover.value = this.cover
    if (this.phase === 'loading' && this.cover >= 1) {
      this.pipe.render(this.stage.scene, this.camera)
      this.hud.clear()
      return
    }
    const live = this.phase === 'flying' || this.phase === 'menu'
    const moving = this.phase !== 'paused' && this.phase !== 'results'
    if (this.phase === 'flying') this.input.read(dt)
    else this.input.readMenu()
    if (live) {
      this.accumulator += dt
      while (this.accumulator >= FLIGHT.step) {
        this.accumulator -= FLIGHT.step
        this.step()
        if (this.phase !== 'flying' && this.phase !== 'menu') break
      }
    }
    if (moving) this.tickRound(dt)
    const t = moving ? dt : 0
    this.present(t)
  }

  private present(dt: number) {
    const s = this.flight
    const p = this.pipe.post
    const calm = this.calm.matches
    const alpha = clamp(this.accumulator / FLIGHT.step, 0, 1)
    this.drawPos.lerpVectors(this.before, s.pos, alpha)
    this.drawQuat.slerpQuaternions(this.beforeQuat, s.quat, alpha)
    this.jet.group.position.copy(this.drawPos)
    this.jet.group.quaternion.copy(this.drawQuat)
    const power = s.boosting ? 1 : s.braking ? 0.05 : 0.32
    this.jet.pose(s.stickX, s.stickY, power, smoothstep(210, 330, s.speed))
    const inside = this.cockpit && this.phase !== 'menu' && this.phase !== 'results'
    const wrecked = this.phase === 'crashed' || (this.combat !== null && this.combat.health <= 0)
    this.jet.group.visible = !inside && !wrecked

    if (this.phase === 'menu') this.menuCamera()
    else this.flyCamera(dt, inside, calm)
    this.shake = damp(this.shake, 0, 5, dt)
    p.uHurt.value = damp(p.uHurt.value, 0, 4, dt)
    p.uRush.value = damp(p.uRush.value, s.boosting && !calm && live(this.phase) ? 1 : 0, 6, dt)

    this.effects(dt, inside)
    this.drawFoes(dt)
    this.drawGates()
    const flash = this.stage.update(this.camera, dt, this.pipe.quality.trees)
    if (calm) U.uFlash.value = Math.min(U.uFlash.value, 0.12)
    if (flash && live(this.phase)) setTimeout(this.audio.thunder, 700)
    this.shots()
    this.pipe.render(this.stage.scene, this.camera)

    const near = 1 - clamp(this.clearNow / 90, 0, 1)
    this.audio.update(
      this.phase === 'flying',
      (s.speed - FLIGHT.min) / (FLIGHT.max - FLIGHT.min),
      s.boosting,
      s.g,
      near,
      inside,
    )
    this.messageTime -= dt
    if (this.phase === 'flying' || this.phase === 'paused') {
      if (this.phase === 'flying' && this.climb < -20 && this.clearNow / -this.climb < 1.6)
        this.audio.warn('ground')
      this.hud.draw({
        flight: s,
        world: this.stage.world,
        camera: this.camera,
        cockpit: inside,
        stick: this.input.stick,
        clearance: this.clearNow,
        climb: this.climb,
        race: this.race,
        bestSplits: this.save.best[this.map]?.splits ?? null,
        combat: this.combat,
        found: new Set(this.save.found[this.map] ?? []),
        message: this.message,
        messageFade: clamp(this.messageTime * 2, 0, 1),
        hints: this.hints(),
        time: U.uTime.value,
        touch: this.input.usingTouch,
        pads: this.pads,
        calm,
      })
    } else this.hud.clear()
  }

  private hints() {
    if (this.save.taught || this.phase !== 'flying') return []
    if (this.flownFor > 14) {
      this.save.taught = true
      writeSave(this.save)
    }
    if (this.input.usingTouch) return ['DRAG ANYWHERE TO STEER']
    const list = ['MOUSE OR WASD TO STEER', 'SHIFT BOOST   SPACE BRAKE   Q E ROLL   C COCKPIT']
    if (this.mode === 'sortie') list.push('LEFT CLICK GUNS   RIGHT CLICK MISSILE   F FLARES')
    return list
  }

  private flyCamera(dt: number, inside: boolean, calm: boolean) {
    const cam = this.camera
    const s = this.flight
    const fwd = tmp.copy(FORWARD).applyQuaternion(this.drawQuat)
    const speed = (s.speed - FLIGHT.min) / (FLIGHT.max - FLIGHT.min)
    const portrait = this.pipe.height > this.pipe.width
    const wide = portrait ? 14 : 0
    const w = this.pipe.width
    const h = this.pipe.height
    if (inside) {
      cam.quaternion.copy(this.drawQuat)
      cam.position
        .copy(this.drawPos)
        .addScaledVector(fwd, 4)
        .addScaledVector(tmp2.set(0, 1, 0).applyQuaternion(this.drawQuat), 1.6)
      cam.fov = 66 + wide + (calm ? 0 : speed * 9)
      // Raises the middle of the view to the middle of the window.
      cam.setViewOffset(w, h, 0, Math.round((h * PANEL) / 2), w, h)
      this.camDir.copy(fwd)
      cam.up.copy(UP)
    } else {
      cam.clearViewOffset()
      this.camDir.lerp(fwd, 1 - Math.exp(-(this.phase === 'crashed' ? 0 : 5.2) * dt)).normalize()
      if (!Number.isFinite(this.camDir.x)) this.camDir.copy(fwd)
      const level = Math.sqrt(Math.max(0, 1 - this.camDir.y ** 2))
      const roll = s.rollTime > 0 ? 0 : bankOf(this.drawQuat)
      this.camRoll = damp(this.camRoll, calm ? 0 : clamp(roll, -1.3, 1.3) * 0.42 * level, 4, dt)
      this.lag = damp(this.lag, s.boosting ? 7 : s.braking ? -4 : 0, 2.4, dt)
      const back = (portrait ? 31 : 27) + this.lag
      // Up comes from the jet itself, so the view stays steady over the top of a loop.
      const up = tmp2
        .set(0, 1, 0)
        .applyQuaternion(this.drawQuat)
        .lerp(UP, smoothstep(0.25, 0.75, level))
        .normalize()
      cam.position.copy(this.drawPos).addScaledVector(this.camDir, -back).addScaledVector(up, 6.8)
      const floor =
        Math.max(0, heightAt(this.stage.world.height, cam.position.x, cam.position.z)) + 2.5
      if (cam.position.y < floor) cam.position.y = floor
      cam.up.copy(up)
      cam.lookAt(tmp.copy(this.drawPos).addScaledVector(this.camDir, 60).addScaledVector(up, 3))
      cam.rotateZ(-this.camRoll)
      cam.fov = 58 + wide + (calm ? 0 : speed * 20)
    }
    const k = calm || dt <= 0 ? 0 : this.shake * 0.02 + (s.boosting ? 0.0016 : 0)
    if (k > 0.0001) cam.rotateX((Math.random() - 0.5) * k).rotateY((Math.random() - 0.5) * k)
    cam.updateProjectionMatrix()
  }

  /** The menu picture: the jet flying the map by itself, seen from a drifting distance. */
  private menuCamera() {
    const cam = this.camera
    const t = U.uTime.value * 0.07
    const portrait = this.pipe.height > this.pipe.width
    const fwd = tmp.copy(FORWARD).applyQuaternion(this.drawQuat).setY(0).normalize()
    this.camDir.lerp(fwd, 0.02).normalize()
    qa.setFromAxisAngle(UP, this.calm.matches ? 0.5 : Math.sin(t) * 0.75)
    const dir = tmp2.copy(this.camDir).applyQuaternion(qa)
    cam.clearViewOffset()
    cam.position.copy(this.drawPos).addScaledVector(dir, portrait ? -54 : -46)
    cam.position.y += 13
    const floor = Math.max(0, heightAt(this.stage.world.height, cam.position.x, cam.position.z)) + 6
    cam.position.y = Math.max(cam.position.y, floor)
    cam.up.copy(UP)
    // Look past the jet so it sits to one side, clear of the title.
    tmp.crossVectors(dir, UP).normalize()
    cam.lookAt(
      tmp
        .multiplyScalar(portrait ? 0 : -9)
        .add(this.drawPos)
        .addScaledVector(dir, 30)
        .addScaledVector(UP, portrait ? -30 : -4),
    )
    cam.fov = portrait ? 74 : 60
    cam.updateProjectionMatrix()
  }

  private effects(dt: number, inside: boolean) {
    const s = this.flight
    const w = this.stage.world
    const bits = this.stage.particles
    const [tx, ty, tz] = WINGTIPS.heron
    this.trailClock += dt
    const push = this.trailClock > 0.022
    if (push) this.trailClock = 0
    const pull = clamp((s.g - 1.6) / 3, 0, 1) + (s.boosting ? 0.5 : 0.16)
    this.trails.forEach((trail, i) => {
      const sweep = smoothstep(210, 330, s.speed) * 0.5
      const x = 2.8 + (tx - 2.8) * Math.cos(sweep)
      tmp
        .set(i ? x : -x, ty, tz + (tx - 2.8) * Math.sin(sweep))
        .applyQuaternion(this.drawQuat)
        .add(this.drawPos)
      if (push && this.phase !== 'crashed') trail.push(tmp, clamp(pull, 0, 1))
      if (dt > 0) trail.update(this.camera.position, tmp)
      if (inside || this.phase === 'crashed') trail.mesh.visible = false
    })
    if (dt <= 0 || this.phase === 'crashed') return
    // Low passes lift spray from water, and leaves or grit from land.
    const land = heightAt(w.height, s.pos.x, s.pos.z)
    const low = 1 - clamp((s.pos.y - Math.max(0, land)) / 34, 0, 1)
    if (low > 0 && !inside) {
      const wet = land < 0
      this.dust.copy(hex(wet ? w.def.palette.water.foam : w.def.palette.ground[2]))
      const n = Math.floor(low * 5 * (dt * 60) + Math.random())
      for (let i = 0; i < n; i++) {
        tmp.copy(s.pos).addScaledVector(this.camDir, -8 - Math.random() * 10)
        tmp.x += (Math.random() - 0.5) * 9
        tmp.z += (Math.random() - 0.5) * 9
        tmp.y = Math.max(0, land) + 0.6
        bits.splash(tmp, this.dust.clone(), 0.5 + low)
      }
    }
    if (this.combat && this.combat.health < 40 && Math.random() < dt * 30) {
      bits.add(tmp.copy(s.pos).addScaledVector(this.camDir, -9), {
        life: 1.3,
        size: 1.1,
        grow: 4,
        from: Particles.smoke,
        alpha: 0.6,
      })
    }
  }

  private drawFoes(dt: number) {
    const c = this.combat
    // The jet turns to dots when it would hide what you are aiming at.
    let hidden = false
    if (c?.target) {
      const a = tmp.copy(c.target.pos).project(this.camera)
      const b = tmp2.copy(this.drawPos).project(this.camera)
      hidden = Math.abs(a.x - b.x) * this.camera.aspect < 0.24 && Math.abs(a.y - b.y) < 0.14
    }
    this.fade = damp(this.fade, hidden ? 0.42 : 1.05, 9, dt)
    this.jet.fade = this.fade

    const g = this.ghost.group
    const ghost = this.save.best[this.map]?.ghost
    g.visible = false
    if (this.race?.started && !this.race.finished && ghost && ghost.length > GHOST_STRIDE * 2) {
      const at = this.race.flown * GHOST_RATE
      const i = Math.floor(at)
      if ((i + 2) * GHOST_STRIDE <= ghost.length) {
        const k = i * GHOST_STRIDE
        const n = k + GHOST_STRIDE
        g.position.fromArray(ghost, k).lerp(tmp.fromArray(ghost, n), at - i)
        g.quaternion
          .fromArray(ghost, k + 3)
          .slerp(qa.fromArray(ghost, n + 3), at - i)
          .normalize()
        g.visible = g.position.distanceTo(this.camera.position) > 30
      }
    }
    if (!c) return
    const seen = new Set<number>()
    for (const e of c.enemies) {
      seen.add(e.id)
      let a = this.foes.get(e.id)
      if (!a) {
        a = new Aircraft(e.kind)
        this.foes.set(e.id, a)
        this.stage.scene.add(a.group)
      }
      a.group.position.copy(e.pos)
      a.group.up.copy(UP)
      a.group.lookAt(tmp.copy(e.pos).sub(e.dir))
      a.group.rotateZ(-e.bank)
      a.pose(clamp(e.bank, -1, 1), e.dir.y, e.mode === 'break' ? 0.9 : 0.4, 0)
      a.hit = lerp(a.body.uniforms.uHit.value as number, 0, 1 - Math.exp(-14 * dt))
    }
    for (const [id, a] of this.foes) {
      if (!seen.has(id)) {
        a.dispose()
        this.foes.delete(id)
      }
    }
    for (const m of c.missiles) {
      if (dt > 0)
        this.stage.particles.add(m.pos, {
          life: 1.1,
          size: 0.7,
          grow: 2.6,
          from: Particles.pale,
          to: Particles.pale,
          alpha: 0.75,
        })
    }
  }

  /** Bullets and motors: bright marks redrawn every frame. */
  private shots() {
    const c = this.combat
    if (!c) return
    const bits = this.stage.particles
    for (const s of c.shots) {
      tmp.copy(s.vel).normalize()
      bits.mark(
        s.pos,
        tmp,
        s.friendly ? 13 : 9,
        0.32,
        s.friendly ? Particles.tracer : Particles.hostile,
      )
    }
    for (const m of c.missiles)
      bits.mark(m.pos, m.dir, 2.4, 0.9, m.friendly ? Particles.fire : Particles.hostile)
  }

  private drawGates() {
    if (!this.race) return
    this.gates.forEach((m, i) => {
      const ahead = i - this.race!.next
      m.visible = ahead >= 0 && ahead < 5
      const s =
        ahead === 0 ? 1.12 + (this.calm.matches ? 0 : Math.sin(U.uTime.value * 6) * 0.04) : 0.9
      m.scale.setScalar(s)
    })
  }
}
const live = (p: Phase) => p === 'flying' || p === 'menu'
