import {
  BoxGeometry,
  BufferAttribute,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Euler,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rng } from '../core/math'
import { solidMaterial } from '../render/solid'
import { hex } from '../render/uniforms'
import type { WorldData } from './world'

/** Collects coloured shapes into one mesh. */
class Kit {
  private readonly parts: BufferGeometry[] = []
  /** Lamp positions, drawn as single bright pixels */
  readonly lamps: Vector3[] = []
  readonly base = new Matrix4()

  put(g: BufferGeometry, colour: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    const geo = g.index ? g.toNonIndexed() : g
    geo.deleteAttribute('uv')
    geo.applyMatrix4(
      new Matrix4().compose(
        new Vector3(x, y, z),
        new Quaternion().setFromEuler(new Euler(rx, ry, rz)),
        new Vector3(1, 1, 1),
      ),
    )
    geo.applyMatrix4(this.base)
    const c = hex(colour)
    const n = geo.getAttribute('position').count
    const data = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) data.set([c.x, c.y, c.z, 1], i * 4)
    geo.setAttribute('color', new BufferAttribute(data, 4))
    this.parts.push(geo)
  }
  box(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ry = 0,
    rz = 0,
    rx = 0,
  ) {
    this.put(new BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz)
  }
  tube(
    c: number,
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    h: number,
    sides = 10,
    rx = 0,
    rz = 0,
  ) {
    this.put(new CylinderGeometry(top, bottom, h, sides), c, x, y, z, rx, 0, rz)
  }
  cone(c: number, x: number, y: number, z: number, r: number, h: number, sides = 4, ry = 0) {
    this.put(new ConeGeometry(r, h, sides), c, x, y, z, 0, ry)
  }
  ball(c: number, x: number, y: number, z: number, r: number) {
    this.put(new SphereGeometry(r, 12, 8), c, x, y, z)
  }
  rock(c: number, x: number, y: number, z: number, r: number, a: number) {
    this.put(new DodecahedronGeometry(r, 0), c, x, y, z, a, a * 2, a * 3)
  }
  lamp(x: number, y: number, z: number) {
    this.lamps.push(new Vector3(x, y, z).applyMatrix4(this.base))
  }
  merge() {
    return mergeGeometries(this.parts)
  }
}

export interface LandmarkSet {
  mesh: Mesh
  lamps: Vector3[]
  /** Mill sails, turned every frame */
  sails: Mesh[]
  dispose(): void
}

/** Buildings are drawn larger than life: they have to read at 370 knots. */
export function buildLandmarks(w: WorldData): LandmarkSet {
  const kit = new Kit()
  const material = solidMaterial({ stroke: 0.02 })
  const sails: Mesh[] = []
  const rand = rng(w.def.seed + 77)
  const p = w.def.palette
  const wall = p.paper
  const roof =
    w.def.id === 'saltglass'
      ? 0x3f8a9a
      : w.def.id === 'fjord'
        ? 0xa83c44
        : w.def.id === 'cinder'
          ? 0x3d7a68
          : 0x3f5f86
  const stone = p.rock[2]
  const dark = p.ink

  const house = (x: number, y: number, z: number, s: number, ry: number) => {
    const keep = kit.base.clone()
    kit.base.multiply(new Matrix4().makeRotationY(ry).setPosition(x, y, z))
    const wd = 15 * s
    const dp = 21 * s
    const ht = 13 * s
    kit.box(rand() < 0.3 ? p.shore[1] : wall, 0, ht / 2 - 4, 0, wd, ht + 8, dp)
    const slope = 0.78
    const len = (wd / 2 + 2.5) / Math.cos(slope)
    const c = rand() < 0.75 ? roof : 0xb4553a
    kit.box(c, wd * 0.25 + 0.4, ht + wd * 0.24, 0, len, 1.6, dp + 4, 0, -slope)
    kit.box(c, -wd * 0.25 - 0.4, ht + wd * 0.24, 0, len, 1.6, dp + 4, 0, slope)
    kit.box(wall, 0, ht + wd * 0.13, 0, wd * 0.56, wd * 0.3, dp - 1)
    kit.box(dark, wd * 0.2, ht + wd * 0.5, dp * 0.2, 2.4, 7, 2.4)
    for (const side of [-1, 1]) {
      kit.box(dark, side * wd * 0.505, ht * 0.45, -dp * 0.22, 0.5, 4, 3)
      kit.box(dark, side * wd * 0.505, ht * 0.45, dp * 0.22, 0.5, 4, 3)
      kit.lamp(side * wd * 0.54, ht * 0.45, dp * 0.22)
    }
    kit.base.copy(keep)
  }

  for (const l of w.landmarks) {
    kit.base.makeTranslation(l.pos.x, l.pos.y, l.pos.z)
    if (l.kind === 'lighthouse') {
      kit.tube(stone, 0, 0, 0, 20, 26, 18, 10)
      for (let i = 0; i < 6; i++)
        kit.tube(
          i % 2 ? 0xcf3b32 : wall,
          0,
          16 + i * 13,
          0,
          9.4 - i * 0.75,
          10.1 - i * 0.75,
          13,
          12,
        )
      kit.tube(dark, 0, 88, 0, 8.5, 7.5, 2.5, 12)
      kit.tube(0xffe9a8, 0, 94, 0, 4.2, 4.2, 9, 8)
      kit.cone(0xcf3b32, 0, 102.5, 0, 7.5, 9, 10)
      for (let i = 0; i < 3; i++) kit.lamp(Math.cos(i * 2) * 4.6, 94, Math.sin(i * 2) * 4.6)
      for (const h of l.parts.slice(1)) house(h.x, h.y, h.z, h.scale, h.turn)
    } else if (l.kind === 'village') {
      for (const h of l.parts.slice(1)) house(h.x, h.y, h.z, h.scale, h.turn)
      kit.box(wall, 0, 24, 0, 16, 60, 16)
      kit.cone(roof, 0, 69, 0, 14, 32, 4, Math.PI / 4)
      kit.lamp(8.4, 42, 0)
      kit.lamp(-8.4, 42, 0)
    } else if (l.kind === 'windmill') {
      for (const { x, y, z } of l.parts) {
        kit.tube(wall, x, y + 18, z, 8, 13, 48, 8)
        kit.cone(roof, x, y + 49, z, 11, 14, 8)
        const s = new Kit()
        for (let b = 0; b < 4; b++) {
          s.base.makeRotationZ((b * Math.PI) / 2)
          s.box(dark, 0, 17, 0, 1.4, 34, 1.2)
          s.box(wall, 3.6, 21, 0, 6, 24, 0.6)
        }
        const m = new Mesh(s.merge(), material)
        m.position.set(l.pos.x + x, l.pos.y + y + 44, l.pos.z + z + 12)
        sails.push(m)
      }
    } else if (l.kind === 'stones') {
      l.parts.slice(1).forEach(({ x, y, z, turn: a, height }, i) => {
        const h = height + 4
        kit.box(p.rock[1], x, y + h / 2 - 5, z, 13, h, 8, -a, (rand() - 0.5) * 0.18)
        if (i % 3 === 0)
          kit.box(
            p.rock[2],
            Math.cos(a + 0.35) * 52,
            y + h - 1,
            Math.sin(a + 0.35) * 52,
            44,
            8,
            10,
            -a - 0.35 + Math.PI / 2,
          )
      })
      kit.rock(p.rock[2], 0, 6, 0, 12, 1)
    } else if (l.kind === 'ship') {
      const rust = 0x9a4a34
      kit.base.multiply(new Matrix4().makeRotationFromEuler(new Euler(0.05, l.parts[0].turn, 0.16)))
      kit.box(rust, 0, 4, 0, 26, 20, 96)
      for (const e of [1, -1]) {
        kit.box(rust, 6, 5, e * 52, 17, 20, 26, e * 0.42)
        kit.box(rust, -6, 5, e * 52, 17, 20, 26, -e * 0.42)
      }
      kit.box(dark, 0, 14.6, 0, 22, 1, 88)
      kit.box(wall, 0, 24, 26, 20, 18, 22)
      kit.box(wall, 0, 36, 28, 15, 8, 14)
      kit.tube(0xcf3b32, 0, 44, 32, 4, 4.5, 16, 10)
      kit.tube(dark, 0, 36, -20, 1, 1.4, 46, 6)
      kit.box(dark, 0, 44, -12, 1, 1, 34, 0, 0, 0.5)
      kit.lamp(0, 59, -20)
    } else if (l.kind === 'ruin') {
      kit.box(p.rock[1], 0, -4, 0, 96, 16, 70)
      kit.box(stone, 0, 5, 0, 84, 6, 60)
      for (let i = 0; i < 6; i++) {
        for (const s of [-1, 1]) {
          const h = rand() < 0.3 ? 14 + rand() * 12 : 40
          kit.tube(wall, -34 + i * 13.6, 8 + h / 2, s * 24, 3, 3.6, h, 8)
          if (h === 40 && i % 2 === 0) kit.box(wall, -28 + i * 13.6, 51, s * 24, 22, 6, 9)
        }
      }
      kit.box(wall, 27, 30, 0, 8, 44, 34)
      kit.lamp(0, 12, 0)
    } else if (l.kind === 'observatory') {
      kit.tube(stone, 0, 2, 0, 34, 42, 24, 12)
      kit.tube(wall, 0, 24, 0, 22, 24, 24, 14)
      kit.ball(roof, 0, 38, 0, 23)
      kit.box(dark, 0, 50, 12, 7, 24, 14, 0, 0, 0.6)
      kit.tube(wall, 0, 60, 20, 3.4, 4.4, 34, 8, 0.9)
      kit.tube(dark, 44, 26, 0, 0.8, 1.2, 60, 5)
      kit.lamp(44, 57, 0)
      kit.lamp(0, 24, 23.6)
    } else {
      // A seated figure worn smooth by weather, big enough to fly around.
      const s = p.rock[2]
      const c = p.rock[1]
      kit.base.multiply(new Matrix4().makeRotationY(w.def.id === 'cinder' ? 2.4 : 0.3))
      kit.tube(c, 0, 4, 0, 70, 84, 40, 9)
      kit.tube(s, 0, 40, 14, 44, 52, 44, 11)
      kit.tube(s, 0, 92, 16, 47, 33, 70, 11)
      kit.ball(s, 0, 122, 16, 45)
      for (const e of [-1, 1]) {
        // Thigh, knee and shin, then the arm laid along it.
        kit.tube(s, e * 25, 52, -22, 15, 20, 66, 9, -Math.PI / 2 + 0.1)
        kit.ball(s, e * 25, 55, -54, 17)
        kit.tube(s, e * 25, 32, -56, 14, 18, 50, 9)
        kit.rock(c, e * 25, 12, -64, 17, 0.4)
        kit.ball(s, e * 45, 124, 14, 19)
        kit.tube(s, e * 53, 98, 8, 13, 11, 52, 8, -0.2, e * 0.14)
        kit.tube(s, e * 46, 71, -18, 9, 12, 60, 8, -Math.PI / 2 + 0.16, e * 0.2)
        kit.ball(c, e * 38, 66, -48, 11)
      }
      kit.tube(c, 0, 158, 12, 14, 20, 22, 9)
      kit.tube(s, 0, 184, 10, 24, 17, 40, 9)
      kit.ball(s, 0, 203, 10, 23.5)
      // Brow, nose and mouth catch the light; the rest is left to the wind.
      kit.box(s, 0, 197, -11, 36, 7, 10, 0, 0, 0.2)
      kit.tube(s, 0, 186, -12, 3, 6, 20, 5, 0.22)
      kit.box(c, 0, 172, -7, 15, 3, 8)
      kit.tube(p.shore[2], 0, 214, 10, 26, 25, 9, 9)
      for (let i = 0; i < 9; i++) {
        const t = (i / 9) * Math.PI * 2
        kit.cone(p.shore[2], Math.cos(t) * 22, 225, 10 + Math.sin(t) * 22, 6, 18, 4)
      }
    }
  }
  const mesh = new Mesh(kit.merge(), material)
  mesh.frustumCulled = false
  const dispose = () => {
    material.dispose()
    for (const m of [mesh, ...sails]) m.geometry.dispose()
  }
  return { mesh, lamps: kit.lamps, sails, dispose }
}
