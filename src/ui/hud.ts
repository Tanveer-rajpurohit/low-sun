import { type PerspectiveCamera, Vector3 } from 'three'
import { clamp, smoothstep } from '../core/math'
import { type Combat, LOCK, SPECS } from '../sim/combat'
import { bankOf, FLIGHT, type FlightState, FORWARD, headingOf, pitchOf } from '../sim/flight'
import { formatTime, type Race } from '../sim/race'
import type { MapDef } from '../world/maps'
import { heightAt, type WorldData } from '../world/world'
import {
  feet,
  headingTicks,
  knots,
  ladderRungs,
  needle,
  placeMarker,
  scopePoint,
} from './instruments'
import { Pixels, width } from './pixels'

export interface HudView {
  flight: FlightState
  world: WorldData
  camera: PerspectiveCamera
  cockpit: boolean
  stick: { x: number; y: number }
  clearance: number
  climb: number
  race: Race | null
  bestSplits: number[] | null
  combat: Combat | null
  found: ReadonlySet<string>
  /** Centre message and how visible it is, 0..1 */
  message: string
  messageFade: number
  hints: string[]
  time: number
  touch: boolean
  /** Height the touch buttons cover at the bottom, in HUD pixels */
  pads: number
  calm: boolean
}

const css = (h: number, a = 1) => `rgba(${(h >> 16) & 255},${(h >> 8) & 255},${h & 255},${a})`
export const PANEL = 0.33
const GREEN = '#7dffc0'
const RED = '#ff5a4a'
const AMBER = '#ffb52e'
const p3 = new Vector3()
const f3 = new Vector3()
const SCOPE_W = 150
const SCOPE_H = 88

export class Hud {
  private readonly canvas: HTMLCanvasElement
  private readonly g: CanvasRenderingContext2D
  private readonly px: Pixels
  private readonly panel = document.createElement('canvas')
  private panelKey = ''
  /** Touch buttons cover the panel's sides: only the radar fits between them */
  private cramped = false
  private readonly scope = document.createElement('canvas')
  private readonly scopeData: ImageData
  private frame = 0

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.g = canvas.getContext('2d')!
    this.px = new Pixels(this.g)
    this.scope.width = SCOPE_W
    this.scope.height = SCOPE_H
    this.scopeData = this.scope.getContext('2d')!.createImageData(SCOPE_W, SCOPE_H)
  }

  resize(w: number, h: number, style: CSSStyleDeclaration) {
    this.canvas.width = w
    this.canvas.height = h
    this.canvas.style.width = style.width
    this.canvas.style.height = style.height
  }
  clear() {
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height)
  }

  draw(v: HudView) {
    const { width: w, height: h } = this.canvas
    const { palette } = v.world.def
    const paper = v.cockpit ? GREEN : css(palette.paper)
    const ink = css(palette.ink, v.cockpit ? 0.6 : 0.85)
    this.clear()
    this.frame++
    const winH = v.cockpit ? Math.round(h * (1 - PANEL)) : h
    f3.copy(FORWARD).applyQuaternion(v.flight.quat).multiplyScalar(900).add(v.flight.pos)
    const bore = this.project(v, f3, 0)

    if (v.cockpit) this.glass(v, w, winH, bore, paper, ink)
    else this.outside(v, w, h, bore, paper, ink)
    this.targets(v, w, winH, bore, paper, ink)
    if (v.cockpit) this.dash(v, w, h, winH)
    this.captions(v, w, winH, paper, ink)
  }

  private project(v: HudView, at: Vector3, margin: number) {
    p3.copy(at).applyMatrix4(v.camera.matrixWorldInverse)
    const behind = p3.z > 0
    p3.applyMatrix4(v.camera.projectionMatrix)
    const h = this.canvas.height
    const winH = v.cockpit ? h * (1 - PANEL) : h
    if (!v.cockpit) return placeMarker(p3.x, p3.y, behind, this.canvas.width, h, margin)
    // The cockpit window is shorter than the picture, so edges are measured in it.
    const y = 1 - ((0.5 - p3.y * 0.5) * h * 2) / winH
    return placeMarker(p3.x, y, behind, this.canvas.width, winH, margin)
  }

  /** Chase view: as little as possible, in the corners. */
  private outside(
    v: HudView,
    w: number,
    h: number,
    bore: { x: number; y: number },
    paper: string,
    ink: string,
  ) {
    const { px } = this
    const s = v.flight
    const m = 16
    const base = h - m - v.pads
    px.label(String(knots(s.speed)), m, base - 24, paper, ink, 0, 2)
    px.label('KT', m + width(String(knots(s.speed)), 2) + 5, base - 17, paper, ink)
    this.boostBar(m, base - 5, 84, s, paper, ink)
    px.label(String(feet(s.pos.y)), w - m, base - 24, paper, ink, 1, 2)
    px.label('FT', w - m, base - 6, paper, ink, 1)
    // Two marks: where the nose points, and where the hand is.
    px.colour(ink)
    px.rect(bore.x - 2, bore.y - 2, 5, 5)
    px.colour(paper)
    px.rect(bore.x - 1, bore.y - 1, 3, 3)
    this.handRing(v, w / 2, h / 2, Math.min(w, h) * 0.3, paper)
  }
  private handRing(v: HudView, cx: number, cy: number, r: number, colour: string) {
    if (v.touch || (Math.abs(v.stick.x) < 0.02 && Math.abs(v.stick.y) < 0.02)) return
    this.px.colour(colour)
    this.px.circle(cx + v.stick.x * r, cy - v.stick.y * r, 5)
  }
  private boostBar(x: number, y: number, w: number, s: FlightState, paper: string, ink: string) {
    const { px } = this
    px.colour(ink)
    px.rect(x - 1, y - 1, w + 2, 7)
    px.colour(paper)
    const cells = 14
    const c = w / cells
    for (let i = 0; i < cells; i++) {
      const on = i / cells < s.boost
      if (on) px.rect(x + i * c, y, c - 1, 5)
      else px.rect(x + i * c, y + 4, c - 1, 1)
    }
  }

  /** The green glass of the cockpit. */
  private glass(
    v: HudView,
    w: number,
    h: number,
    bore: { x: number; y: number },
    green: string,
    ink: string,
  ) {
    const { px, g } = this
    const s = v.flight
    const pitch = pitchOf(s.quat)
    const bank = bankOf(s.quat)
    const heading = headingOf(s.quat)
    const cx = bore.x
    const cy = bore.y
    const perRad = this.canvas.height / 2 / Math.tan((v.camera.fov * Math.PI) / 360)
    const half = Math.min(w * 0.36, 210)

    // Ladder.
    g.save()
    g.beginPath()
    g.rect(cx - half + 40, 40, half * 2 - 80, h - 62)
    g.clip()
    const c = Math.cos(-bank)
    const k = Math.sin(-bank)
    const at = (x: number, y: number) => [cx + x * c - y * k, cy + x * k + y * c] as const
    for (const r of ladderRungs(pitch, 0.42)) {
      const y = -r.offset * perRad
      const inner = r.deg === 0 ? 26 : 24
      const outer = r.deg === 0 ? half : 58
      for (const side of [-1, 1]) {
        const [x0, y0] = at(side * inner, y)
        const [x1, y1] = at(side * outer, y)
        px.colour(ink)
        px.line(x0 + 1, y0 + 1, x1 + 1, y1 + 1, r.deg < 0 ? 5 : 0)
        px.colour(green)
        px.line(x0, y0, x1, y1, r.deg < 0 ? 5 : 0)
        if (r.deg !== 0) {
          const [x2, y2] = at(side * outer, y + Math.sign(r.deg) * 5)
          px.line(x1, y1, x2, y2)
          const [tx, ty] = at(side * (outer + 11), y)
          px.label(String(Math.abs(r.deg)), tx, ty - 3, green, ink, 0.5)
        }
      }
    }
    g.restore()

    // Nose symbol.
    px.colour(green)
    px.circle(cx, cy, 4)
    px.line(cx - 13, cy, cx - 5, cy)
    px.line(cx + 5, cy, cx + 13, cy)
    px.line(cx, cy - 9, cx, cy - 5)
    this.handRing(v, cx, cy, h * 0.3, green)

    // Heading tape.
    for (const t of headingTicks(heading, 0.6)) {
      const x = cx + t.offset * 150
      px.colour(green)
      px.rect(x, 25, 1, t.label ? 5 : 3)
      if (t.label && Math.abs(x - cx) > 20) px.label(t.label, x, 14, green, ink, 0.5)
    }
    const deg = String(Math.round((heading * 180) / Math.PI) % 360).padStart(3, '0')
    px.colour(css(0x06231f, 0.85))
    px.rect(cx - 12, 11, 25, 13)
    px.colour(green)
    px.frame(cx - 12, 11, 25, 13)
    px.text(deg, cx + 1, 14, 0.5)

    // Speed and height.
    const box = (x: number, value: string, align: number, scroll: number) => {
      px.colour(green)
      for (let i = -5; i <= 5; i++) {
        const y = cy + i * 12 + (((scroll % 12) + 12) % 12)
        if (Math.abs(y - cy) < 60) px.rect(align ? x - 4 : x, y, 5, 1)
      }
      const bw = 46
      const bx = align ? x - 6 - bw : x + 7
      px.colour(css(0x06231f, 0.85))
      px.rect(bx, cy - 11, bw, 22)
      px.colour(green)
      px.frame(bx, cy - 11, bw, 22)
      px.text(value, bx + bw - 4, cy - 4 + 1, 1, 1)
    }
    const lx = cx - half
    const rx = cx + half
    box(lx, String(knots(s.speed)), 0, s.speed * 0.9)
    box(rx, String(feet(s.pos.y)), 1, s.pos.y * 0.9)
    px.label('KT', lx + 8, cy - 23, green, ink)
    px.label('FT', rx - 7, cy - 23, green, ink, 1)
    px.label(`G ${s.g.toFixed(1)}`, lx + 7, cy + 18, green, ink)
    px.label(`R ${feet(Math.max(0, v.clearance))}`, rx - 7, cy + 18, green, ink, 1)
    if (v.combat) {
      px.label(`MSL ${v.combat.ammo}`, lx + 7, cy + 30, green, ink)
      px.label(`FLR ${v.combat.flares}`, lx + 7, cy + 42, green, ink)
    }
  }

  private targets(
    v: HudView,
    w: number,
    h: number,
    bore: { x: number; y: number },
    paper: string,
    ink: string,
  ) {
    const { px } = this
    const arrow = (m: { x: number; y: number; angle: number }, colour: string) => {
      const c = Math.cos(m.angle)
      const s = Math.sin(m.angle)
      for (const [o, col] of [
        [1, ink],
        [0, colour],
      ] as const) {
        px.colour(col)
        for (let i = 0; i < 7; i++) {
          px.line(
            m.x + c * (6 - i) - s * i * 0.75 + o,
            m.y + s * (6 - i) + c * i * 0.75 + o,
            m.x + c * (6 - i) + s * i * 0.75 + o,
            m.y + s * (6 - i) - c * i * 0.75 + o,
          )
        }
      }
    }
    const range = (at: Vector3) => {
      const d = at.distanceTo(v.flight.pos)
      return d > 1000 ? `${(d / 1000).toFixed(1)}K` : String(Math.round(d / 10) * 10)
    }
    if (v.race && !v.race.finished) {
      const gate = v.race.gates[v.race.next]
      const m = this.project(v, gate.pos, 26)
      if (!m.onScreen) arrow(m, AMBER)
      px.label(range(gate.pos), m.x, m.onScreen ? m.y - 28 : m.y + 11, paper, ink, 0.5)
    }
    const c = v.combat
    if (c) {
      for (const e of c.enemies) {
        const m = this.project(v, e.pos, 22)
        const col = e.kind === 'ace' ? AMBER : RED
        if (!m.onScreen) {
          arrow(m, col)
          continue
        }
        const d = e.pos.distanceTo(v.flight.pos)
        const r = clamp((SPECS[e.kind].radius * 620) / d, 6, 40)
        for (const [o, k] of [
          [1, ink],
          [0, col],
        ] as const) {
          px.colour(k)
          for (const sx of [-1, 1]) {
            for (const sy of [-1, 1]) {
              px.rect(m.x + sx * r - (sx > 0 ? 3 : 0) + o, m.y + sy * r + o, 4, 1)
              px.rect(m.x + sx * r + o, m.y + sy * r - (sy > 0 ? 3 : 0) + o, 1, 4)
            }
          }
        }
        if (e === c.target) {
          px.label(range(e.pos), m.x, m.y + r + 5, paper, ink, 0.5)
          const lk = c.lock
          const rr = r + 6 + (1 - lk) * 22
          px.colour(lk >= 1 ? RED : paper)
          if (lk < 1 || this.frame % 10 < 7) {
            px.line(m.x, m.y - rr, m.x + rr, m.y)
            px.line(m.x + rr, m.y, m.x, m.y + rr)
            px.line(m.x, m.y + rr, m.x - rr, m.y)
            px.line(m.x - rr, m.y, m.x, m.y - rr)
          }
          // Where to put the nose for guns.
          if (d < 1100) {
            f3.copy(e.pos).addScaledVector(e.dir, (e.speed * d) / 1300)
            const lead = this.project(v, f3, 10)
            if (lead.onScreen) {
              px.colour(paper)
              px.circle(lead.x, lead.y, 4)
              px.rect(lead.x, lead.y, 1, 1)
            }
          }
          if (lk >= 1 && c.ammo > 0) px.label('LOCK', bore.x, bore.y + 22, RED, ink, 0.5)
        }
      }
      for (const m of c.missiles) {
        if (m.friendly || m.decoyed) continue
        const at = this.project(v, m.pos, 34)
        if (this.frame % 12 < 8) {
          if (at.onScreen) {
            px.colour(RED)
            px.circle(at.x, at.y, 7)
          } else arrow(at, RED)
        }
      }
      if (c.incoming && this.frame % 20 < 13) {
        px.label('MISSILE', w / 2, h * 0.68, RED, ink, 0.5, 2)
        px.label(
          c.flares > 0 ? (v.touch ? 'TAP FLARE' : 'F FOR FLARES, OR ROLL') : 'ROLL NOW',
          w / 2,
          h * 0.68 + 18,
          paper,
          ink,
          0.5,
        )
      }
      const x = 16
      px.label(c.wave === 0 ? 'STAND BY' : `WAVE ${c.wave}/4`, x, 16, paper, ink)
      px.label(String(c.score), w - 16, 16, paper, ink, 1, 2)
      px.colour(ink)
      px.rect(x - 1, 27, 82, 7)
      px.colour(c.health < 35 ? RED : paper)
      px.rect(x, 28, Math.ceil((80 * c.health) / 100), 5)
      if (!v.cockpit) {
        px.label(`MSL ${c.ammo}`, x, 39, paper, ink)
        px.label(`FLR ${c.flares}`, x + 40, 39, paper, ink)
      }
    } else if (v.race) {
      const r = v.race
      px.label(formatTime(r.time), w / 2, v.cockpit ? 34 : 14, paper, ink, 0.5, 2)
      px.label(`${r.next}/${r.gates.length}`, w - 16, 16, paper, ink, 1)
      const split = v.bestSplits?.[r.next - 1]
      if (split !== undefined && r.next > 1) {
        const diff = r.splits[r.next - 1] - split
        px.label(
          `${diff >= 0 ? '+' : '-'}${Math.abs(diff).toFixed(2)}`,
          w / 2,
          v.cockpit ? 52 : 32,
          diff > 0 ? RED : paper,
          ink,
          0.5,
        )
      }
    } else {
      let near = null as null | (typeof v.world.landmarks)[number]
      for (const l of v.world.landmarks) {
        if (
          !v.found.has(l.name) &&
          (!near || l.pos.distanceTo(v.flight.pos) < near.pos.distanceTo(v.flight.pos))
        )
          near = l
      }
      px.label(`FOUND ${v.found.size}/${v.world.landmarks.length}`, w - 16, 16, paper, ink, 1)
      if (near) {
        f3.copy(near.pos)
        f3.y += 60
        const m = this.project(v, f3, 26)
        if (m.onScreen) {
          px.label('?', m.x, m.y - 4, paper, ink, 0.5)
          px.label(range(near.pos), m.x, m.y + 6, paper, ink, 0.5)
        } else arrow(m, paper)
      }
    }
  }

  private captions(v: HudView, w: number, h: number, paper: string, ink: string) {
    const { px } = this
    const fits = (s: string) => (width(s, 2) < w - 30 ? 2 : 1)
    if (v.messageFade > 0.02) {
      const size = fits(v.message)
      if (v.messageFade > 0.35 || this.frame % 2)
        px.label(v.message, w / 2, h * 0.24, paper, ink, 0.5, size)
    }
    const sink = v.climb < -20 && v.clearance / -v.climb < 1.6
    if (sink && this.frame % 16 < 11) px.label('PULL UP', w / 2, h * 0.36, RED, ink, 0.5, 2)
    v.hints.forEach((s, i) => {
      px.label(s, w / 2, h - 58 + i * 12 - (v.cockpit ? 0 : v.pads), paper, ink, 0.5)
    })
  }

  // --- Cockpit furniture -------------------------------------------------

  private layout(w: number, h: number, top: number) {
    const ph = h - top
    const cx = Math.round(w / 2)
    const r = Math.min(Math.round(ph * 0.33), Math.round(w * 0.075))
    const cy = top + Math.round(ph * 0.54)
    const sw = Math.min(this.cramped ? 128 : SCOPE_W + 10, Math.round(w * 0.36))
    const gap = sw / 2 + r + 20
    const second = gap + r * 2 + 14
    const room = (at: number) => !this.cramped && w / 2 > at + r + 4
    return { cx, cy, r, sw, gap, second, wide: room(second + 4), some: room(gap) }
  }

  private buildPanel(def: MapDef, w: number, h: number, top: number, foot: number) {
    const key = `${def.id}${w}x${h}/${foot}${this.cramped}`
    if (key === this.panelKey) return
    this.panelKey = key
    this.panel.width = w
    this.panel.height = h
    const px = new Pixels(this.panel.getContext('2d')!)
    const mix = (a: number, b: number, t: number) => {
      const f = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t)
      return `rgb(${f(16)},${f(8)},${f(0)})`
    }
    const ink = def.palette.ink
    const light = def.palette.cloud.dark
    const c0 = mix(ink, 0x000000, 0.45)
    const c1 = mix(ink, light, 0.12)
    const c2 = mix(ink, light, 0.28)
    const c3 = mix(ink, light, 0.5)
    // Window frame with cut corners.
    const t = 7
    px.colour(c0)
    px.rect(0, 0, t, top)
    px.rect(w - t, 0, t, top)
    px.rect(0, 0, w, 4)
    for (let i = 0; i < 16; i++) {
      px.rect(t, 4 + i, 16 - i, 1)
      px.rect(w - t - 16 + i, 4 + i, 16 - i, 1)
    }
    px.colour(c2)
    px.rect(t - 1, 20, 1, top - 20)
    px.rect(w - t, 20, 1, top - 20)
    // Coaming, then the face of the panel, shaded in dots towards the bottom.
    px.colour(c0)
    px.rect(0, top, w, h - top)
    px.colour(c1)
    px.rect(0, top + 13, w, h)
    px.colour(c3)
    px.rect(0, top + 1, w, 1)
    px.colour(c2)
    px.rect(0, top + 13, w, 1)
    px.colour(c0)
    for (let y = top + 14; y < h; y++) {
      const k = (y - top) / (h - top)
      for (let x = y % 2; x < w; x += 2)
        if (((x * 7 + y * 13) % 16) / 16 < k * 0.75) px.rect(x, y, 1, 1)
    }
    const l = this.layout(w, foot, top)
    const plate = (x: number, y: number, pw: number, ph: number) => {
      px.colour(c2)
      px.rect(x - pw / 2, y - ph / 2, pw, ph)
      px.colour(c3)
      px.rect(x - pw / 2, y - ph / 2, pw, 1)
      px.colour(c0)
      px.rect(x - pw / 2, y + ph / 2 - 1, pw, 1)
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) px.rect(x + sx * (pw / 2 - 4), y + sy * (ph / 2 - 4), 2, 2)
    }
    const dial = (x: number, name: string) => {
      plate(x, l.cy, l.r * 2 + 10, l.r * 2 + 10)
      px.colour(c0)
      px.disc(x, l.cy, l.r)
      px.colour(css(def.palette.paper, 0.85))
      for (let i = 0; i <= 10; i++) {
        const a = needle(i / 10) - Math.PI / 2
        const r1 = l.r - (i % 5 ? 4 : 7)
        px.line(
          x + Math.cos(a) * r1,
          l.cy + Math.sin(a) * r1,
          x + Math.cos(a) * (l.r - 2),
          l.cy + Math.sin(a) * (l.r - 2),
        )
      }
      px.colour(css(def.palette.paper, 0.6))
      px.text(name, x, l.cy + l.r * 0.42, 0.5)
    }
    if (l.some) {
      dial(l.cx - l.gap, 'KT')
      dial(l.cx + l.gap, 'BST')
    }
    if (l.wide) {
      dial(l.cx - l.second, 'FT')
      dial(l.cx + l.second, 'RPM')
    }
    plate(l.cx, l.cy, l.sw + 12, foot - top - 22)
    px.colour('#0b0704')
    px.rect(l.cx - l.sw / 2, top + 19, l.sw, foot - top - 34)
  }

  private dash(v: HudView, w: number, h: number, top: number) {
    const { px, g } = this
    const s = v.flight
    // Instruments move up out of the way of the touch buttons when there is room.
    const foot = h - v.pads - top >= 84 ? h - v.pads : h
    this.cramped = v.pads > 0 && foot === h
    this.buildPanel(v.world.def, w, h, top, foot)
    // The panel shifts a pixel or two with load: weight you can see.
    const jolt = v.calm ? 0 : Math.round(clamp((s.g - 1) * 0.6, -2, 3))
    g.drawImage(this.panel, 0, 0, w, top, 0, 0, w, top)
    g.drawImage(this.panel, 0, top, w, h - top, 0, top + jolt, w, h - top)
    const l = this.layout(w, foot, top)
    const cy = l.cy + jolt
    const hand = (x: number, value: number, colour: string) => {
      const a = needle(value) - Math.PI / 2
      px.colour(colour)
      px.line(x, cy, x + Math.cos(a) * (l.r - 5), cy + Math.sin(a) * (l.r - 5))
      px.line(x + 1, cy, x + 1 + Math.cos(a) * (l.r - 7), cy + Math.sin(a) * (l.r - 7))
      px.disc(x, cy, 2)
    }
    const paper = css(v.world.def.palette.paper)
    if (l.some) {
      hand(l.cx - l.gap, (s.speed - 60) / (FLIGHT.max - 60), paper)
      hand(l.cx + l.gap, s.boost, s.boosting ? RED : AMBER)
    }
    if (l.wide) {
      hand(l.cx - l.second, s.pos.y / 1500, paper)
      const rpm = s.boosting ? 0.96 : s.braking ? 0.34 : 0.7
      hand(l.cx + l.second, rpm + (v.calm ? 0 : Math.sin(v.time * 31) * 0.008), paper)
    }
    this.radar(v, l.cx, top + 19 + jolt, l.sw, foot - top - 34)
  }

  /** Amber ground radar: a real scan of the land ahead. */
  private radar(v: HudView, cx: number, y: number, w: number, h: number) {
    const { px, g } = this
    const RANGE = 1852 * 1.5
    const heading = headingOf(v.flight.quat)
    if (this.frame % 4 === 1) {
      const d = this.scopeData.data
      const sweep = (v.time * 0.9) % 1
      const c = Math.cos(heading)
      const s = Math.sin(heading)
      for (let j = 0; j < SCOPE_H; j++) {
        for (let i = 0; i < SCOPE_W; i++) {
          const k = (j * SCOPE_W + i) * 4
          const sx = (i / SCOPE_W - 0.5) * 2 * 0.86
          const sy = 1 - j / SCOPE_H
          const r = Math.hypot(sx, sy)
          const a = Math.atan2(sx, sy)
          if (r > 1 || Math.abs(a) > 0.87 || r < 0.03) {
            d[k + 3] = 0
            continue
          }
          const x = v.flight.pos.x + (sx * c + sy * s) * RANGE
          const z = v.flight.pos.z + (sx * s - sy * c) * RANGE
          const land = heightAt(v.world.height, x, z)
          const slope =
            land - heightAt(v.world.height, x - (sx * c + sy * s) * 40, z - (sx * s - sy * c) * 40)
          let b =
            land < 0
              ? 0.06
              : 0.28 + clamp(slope / 34, -0.24, 0.5) + clamp((land - v.flight.pos.y) / 260, 0, 0.35)
          const behind = (a / 1.74 + 0.5 - sweep + 1) % 1
          b *= 0.62 + 0.38 * smoothstep(0.75, 1, behind)
          // Four phosphor levels, dotted between.
          const q = Math.floor(b * 4 + ((i ^ j) & 1 ? 0.25 : 0.6))
          const hot = land > v.flight.pos.y + 5
          const lv = clamp(q, 0, 4) / 4
          d[k] = 255 * lv
          d[k + 1] = (hot ? 105 : 172) * lv
          d[k + 2] = (hot ? 40 : 46) * lv * 0.8
          d[k + 3] = 255
        }
      }
      this.scope.getContext('2d')!.putImageData(this.scopeData, 0, 0)
    }
    const fit = Math.min(1, (w - 6) / SCOPE_W, (h - 4) / SCOPE_H)
    const sw = Math.round(SCOPE_W * fit)
    const sh = Math.round(SCOPE_H * fit)
    const bottom = y + h - 2
    g.imageSmoothingEnabled = false
    g.drawImage(this.scope, cx - sw / 2, bottom - sh, sw, sh)
    px.colour(AMBER)
    if (w > 90) {
      px.text('MAP', cx - w / 2 + 4, y + 4)
      px.text('1.5NM', cx + w / 2 - 4, y + 4, 1)
    }
    const blip = (at: Vector3, colour: string, size: number) => {
      const p = scopePoint(at.x - v.flight.pos.x, at.z - v.flight.pos.z, heading, RANGE)
      if (Math.hypot(p.x, p.y) > 1 || Math.abs(Math.atan2(p.x, p.y)) > 0.87) return
      px.colour(colour)
      px.rect(cx + (p.x / 0.86) * (sw / 2) - size / 2, bottom - p.y * sh - size / 2, size, size)
    }
    if (v.race && !v.race.finished) blip(v.race.gates[v.race.next].pos, '#ffffff', 4)
    if (!v.race && !v.combat)
      for (const l of v.world.landmarks) blip(l.pos, v.found.has(l.name) ? AMBER : '#ffffff', 3)
    for (const e of v.combat?.enemies ?? [])
      if (e.pos.distanceTo(v.flight.pos) < LOCK.range * 1.4) blip(e.pos, RED, 4)
    px.colour('#fff0c0')
    px.rect(cx, bottom - 5, 1, 5)
    px.rect(cx - 2, bottom - 2, 5, 1)
  }
}
