import { type Controls, neutralControls } from '../sim/flight'
import { clamp, damp } from './math'
import type { Settings } from './save'

export type Action = 'camera' | 'pause' | 'restart' | 'mute'
const KEYS: Record<string, string> = {
  KeyW: 'down',
  ArrowUp: 'down',
  KeyS: 'up',
  ArrowDown: 'up',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  ShiftLeft: 'boost',
  ShiftRight: 'boost',
  Space: 'brake',
  KeyJ: 'fire',
  KeyK: 'missile',
  KeyF: 'flare',
  KeyL: 'flare',
}
const ACTIONS: Record<string, Action> = {
  KeyC: 'camera',
  KeyV: 'camera',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'restart',
  KeyM: 'mute',
}

/** Turns mouse, keys, gamepad and touch into one set of controls. */
export class Input {
  readonly controls: Controls = neutralControls()
  fire = false
  missile = false
  flare = false
  /** Mouse stick, -1..1, drawn as the small ring on the HUD */
  readonly stick = { x: 0, y: 0 }
  usingTouch = false
  active = false
  onAction: (a: Action) => void = () => {}
  onLockLost: () => void = () => {}
  /** The player switched between touch and mouse */
  onDevice: () => void = () => {}
  /** Gamepad moves on menus: -1 back, 1 forward, 0 choose */
  onMenu: (move: -1 | 0 | 1) => void = () => {}
  private readonly held = new Set<string>()
  private readonly buttons = new Set<number>()
  private roll = 0
  private keyX = 0
  private keyY = 0
  private touchId = -1
  private touchFrom = { x: 0, y: 0 }
  private readonly touchStick = { x: 0, y: 0 }
  private padBefore: boolean[] = []
  private readonly settings: Settings
  private readonly surface: HTMLElement
  private wasLocked = false

  constructor(surface: HTMLElement, settings: Settings) {
    this.surface = surface
    this.settings = settings
    addEventListener('keydown', (e) => {
      // An open settings sheet owns the keyboard, Escape included.
      if (e.repeat || document.querySelector('dialog[open]')) return
      const action = ACTIONS[e.code]
      if (action) this.onAction(action)
      if (!this.active) return
      if (e.code === 'KeyQ') this.roll = -1
      if (e.code === 'KeyE') this.roll = 1
      if (KEYS[e.code]) {
        this.held.add(KEYS[e.code])
        e.preventDefault()
      }
    })
    addEventListener('keyup', (e) => {
      if (KEYS[e.code]) this.held.delete(KEYS[e.code])
    })
    addEventListener('blur', () => this.release())
    const device = (e: PointerEvent) => {
      const touch = e.pointerType === 'touch'
      if (touch === this.usingTouch) return
      this.usingTouch = touch
      if (touch) {
        this.wasLocked = false
        this.unlock()
      }
      this.onDevice()
    }
    addEventListener('pointerdown', device, true)
    addEventListener('pointermove', device, true)
    addEventListener('mousemove', (e) => {
      if (!this.active || this.usingTouch) return
      if (document.pointerLockElement) {
        const k =
          (0.0024 * this.settings.sensitivity * 800) /
          Math.max(500, Math.min(innerWidth, innerHeight))
        this.stick.x += e.movementX * k
        this.stick.y -= e.movementY * k
      } else {
        const r = Math.min(innerWidth, innerHeight) * 0.42
        this.stick.x = (e.clientX - innerWidth / 2) / r
        this.stick.y = -(e.clientY - innerHeight / 2) / r
      }
      const l = Math.hypot(this.stick.x, this.stick.y)
      if (l > 1) {
        this.stick.x /= l
        this.stick.y /= l
      }
    })
    surface.addEventListener('mousedown', (e) => {
      if (!this.active || this.usingTouch) return
      this.buttons.add(e.button)
      this.lock()
    })
    addEventListener('mouseup', (e) => this.buttons.delete(e.button))
    addEventListener('contextmenu', (e) => {
      if (this.active) e.preventDefault()
    })
    document.addEventListener('pointerlockchange', () => {
      const locked = !!document.pointerLockElement
      if (this.wasLocked && !locked && this.active) this.onLockLost()
      this.wasLocked = locked
    })
    surface.addEventListener(
      'touchstart',
      (e) => {
        for (const t of e.changedTouches) {
          if (this.touchId < 0) {
            this.touchId = t.identifier
            this.touchFrom = { x: t.clientX, y: t.clientY }
          }
        }
        if (this.active) e.preventDefault()
      },
      { passive: false },
    )
    surface.addEventListener(
      'touchmove',
      (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier !== this.touchId) continue
          this.touchStick.x = clamp((t.clientX - this.touchFrom.x) / 62, -1, 1)
          this.touchStick.y = clamp(-(t.clientY - this.touchFrom.y) / 62, -1, 1)
        }
        if (this.active) e.preventDefault()
      },
      { passive: false },
    )
    const end = (e: TouchEvent) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchId) {
          this.touchId = -1
          this.touchStick.x = this.touchStick.y = 0
        }
      }
    }
    surface.addEventListener('touchend', end)
    surface.addEventListener('touchcancel', end)
  }

  /** Browsers may refuse; the mouse then steers by its distance from the centre. */
  lock() {
    if (this.usingTouch || document.pointerLockElement || !this.surface.requestPointerLock) return
    try {
      const r = this.surface.requestPointerLock() as unknown as Promise<void> | undefined
      r?.catch(() => {})
    } catch {
      // Same fallback.
    }
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock()
  }
  /** Lets go of everything, so nothing stays pressed across a pause. */
  release() {
    this.held.clear()
    this.buttons.clear()
    this.stick.x = this.stick.y = 0
    this.keyX = this.keyY = 0
    this.touchId = -1
    this.touchStick.x = this.touchStick.y = 0
    this.roll = this.controls.roll = 0
  }
  /** On-screen buttons call these. */
  press(name: string, down: boolean) {
    if (down) this.held.add(name)
    else this.held.delete(name)
  }
  requestRoll(dir: number) {
    this.roll = dir
  }

  private pad() {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
    if (!pad) return null
    const on = pad.buttons.map((b) => b.pressed)
    const before = this.padBefore
    this.padBefore = on
    return { axes: pad.axes, on, hit: (i: number) => on[i] && !before[i] }
  }
  /** While nothing is flying the gamepad works the menus instead. */
  readMenu() {
    const pad = this.pad()
    if (!pad) return
    if (pad.hit(9)) this.onAction('pause')
    if (pad.hit(0)) this.onMenu(0)
    if (pad.hit(12) || pad.hit(14)) this.onMenu(-1)
    if (pad.hit(13) || pad.hit(15)) this.onMenu(1)
  }

  read(dt: number) {
    const h = this.held
    const c = this.controls
    this.keyX = damp(this.keyX, (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0), 9, dt)
    this.keyY = damp(this.keyY, (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0), 9, dt)
    const flip = this.settings.invert ? -1 : 1
    // A soft centre makes small corrections easy and keeps full deflection.
    const curve = (v: number) => Math.sign(v) * Math.abs(v) ** 1.45
    let x = this.keyX + curve(this.stick.x) + curve(this.touchStick.x)
    let y = this.keyY + (curve(this.stick.y) + curve(this.touchStick.y)) * flip
    let boost = h.has('boost')
    let brake = h.has('brake')
    let fire = h.has('fire') || this.buttons.has(0)
    let missile = h.has('missile') || this.buttons.has(2)
    let flare = h.has('flare') || this.buttons.has(1)
    const pad = this.pad()
    if (pad) {
      const { on, hit } = pad
      const dead = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86)
      x += curve(dead(pad.axes[0]))
      y -= curve(dead(pad.axes[1])) * flip
      boost ||= on[7]
      brake ||= on[6]
      fire ||= on[0]
      missile ||= on[1]
      flare ||= on[2]
      if (hit(4)) this.roll = -1
      if (hit(5)) this.roll = 1
      if (hit(3)) this.onAction('camera')
      if (hit(9)) this.onAction('pause')
    }
    c.steerX = clamp(x, -1, 1)
    c.steerY = clamp(y, -1, 1)
    c.boost = boost
    c.brake = brake
    // Held until a simulation step takes it: fast screens draw frames with no step in them.
    if (this.roll) c.roll = this.roll
    this.roll = 0
    this.fire = fire
    this.missile = missile
    this.flare = flare
  }
}
