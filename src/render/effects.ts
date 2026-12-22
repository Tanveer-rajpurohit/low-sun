import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three'
import { clamp } from '../core/math'
import { COMMON, SHARED } from './glsl'
import { U } from './uniforms'

interface Bit {
  pos: Vector3
  vel: Vector3
  age: number
  life: number
  size: number
  grow: number
  drag: number
  from: Vector3
  to: Vector3
  alpha: number
  /** Length along the direction of travel; 0 is a round puff */
  stretch: number
  glow: boolean
}
const MAX = 1100
const v3 = (h: number) =>
  new Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)
const rnd = (s: number) => (Math.random() - 0.5) * 2 * s

/** Smoke, fire, spray and tracers. One draw call, dotted instead of blended. */
export class Particles {
  readonly mesh: Mesh
  private bits: Bit[] = []
  private readonly a = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private readonly b = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private readonly c = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(
    DynamicDrawUsage,
  )
  private readonly geometry = new InstancedBufferGeometry()

  constructor() {
    const p = new PlaneGeometry(2, 2)
    this.geometry.setAttribute('position', p.getAttribute('position'))
    this.geometry.setIndex(p.getIndex())
    this.geometry.setAttribute('aPos', this.a)
    this.geometry.setAttribute('aCol', this.b)
    this.geometry.setAttribute('aDir', this.c)
    this.geometry.instanceCount = 0
    this.mesh = new Mesh(
      this.geometry,
      new ShaderMaterial({
        uniforms: U,
        side: 2,
        vertexShader: /* glsl */ `
        ${COMMON}
        attribute vec4 aPos, aCol, aDir; varying vec4 vCol; varying vec2 vP; varying float vGlow; varying vec3 vWorld;
        void main() {
          vec3 back = normalize(uCam - aPos.xyz);
          float len = length(aDir.xyz);
          vec3 up = len > .01 ? aDir.xyz / len : vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
          vec3 right = normalize(cross(up, back) + vec3(1e-5));
          if (len < .01) up = cross(back, right);
          // Never thinner than a pixel, so tracers do not flicker out far away.
          float size = max(aPos.w, distance(uCam, aPos.xyz) * .0016);
          vWorld = aPos.xyz + right * position.x * size + up * position.y * max(size, len);
          vP = position.xy; vCol = aCol; vGlow = aDir.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
        }`,
        fragmentShader: /* glsl */ `
        ${SHARED}
        varying vec4 vCol; varying vec2 vP; varying float vGlow; varying vec3 vWorld;
        void main() {
          float k = texture2D(uNoise, vP * .12 + vCol.rg * 5.).g - .5;
          float a = vCol.a * smoothstep(1.02, .55, length(vP) + k * .5 * (1. - vGlow));
          if (a <= bayer()) discard;
          vec3 c = vCol.rgb;
          if (vGlow < .5) c = mix(c * .72, c * 1.12, smoothstep(-.4, .5, vP.y + k * 1.4));
          gl_FragColor = vec4(vGlow > .5 ? c : applyHaze(c, vWorld, .5), 1.);
        }`,
      }),
    )
    this.mesh.frustumCulled = false
  }

  add(
    pos: Vector3,
    o: Partial<Omit<Bit, 'pos' | 'age'>> & { life: number; size: number; from: Vector3 },
  ) {
    if (this.bits.length >= MAX) this.bits.shift()
    this.bits.push({
      pos: pos.clone(),
      vel: o.vel?.clone() ?? new Vector3(),
      age: 0,
      life: o.life,
      size: o.size,
      grow: o.grow ?? 0,
      drag: o.drag ?? 0,
      from: o.from,
      to: o.to ?? o.from,
      alpha: o.alpha ?? 1,
      stretch: o.stretch ?? 0,
      glow: o.glow ?? false,
    })
  }

  static readonly fire = v3(0xffe2a0)
  static readonly ember = v3(0xf0642a)
  static readonly smoke = v3(0x4c4058)
  static readonly pale = v3(0xe9e2ee)
  static readonly tracer = v3(0xffe9a8)
  static readonly hostile = v3(0xff6a4a)

  explode(pos: Vector3, power = 1) {
    const t = new Vector3()
    for (let i = 0; i < 14; i++) {
      t.set(rnd(34), rnd(34), rnd(34)).multiplyScalar(power)
      this.add(pos, {
        vel: t,
        life: 0.45 + Math.random() * 0.5,
        size: 7 * power,
        grow: 22 * power,
        drag: 2.5,
        from: Particles.fire,
        to: Particles.ember,
        glow: true,
      })
    }
    for (let i = 0; i < 22; i++) {
      t.set(rnd(26), rnd(20) + 10, rnd(26)).multiplyScalar(power)
      this.add(pos, {
        vel: t,
        life: 1.5 + Math.random() * 2.2,
        size: 6 * power,
        grow: 9 * power,
        drag: 1.5,
        from: Particles.ember,
        to: Particles.smoke,
      })
    }
    for (let i = 0; i < 18; i++) {
      t.set(rnd(150), rnd(150), rnd(150)).multiplyScalar(power)
      this.add(pos, {
        vel: t,
        life: 0.5 + Math.random() * 0.7,
        size: 0.5,
        drag: 1.2,
        from: Particles.fire,
        to: Particles.ember,
        stretch: 5,
        glow: true,
      })
    }
  }
  splash(pos: Vector3, colour: Vector3, speed: number) {
    const t = new Vector3(rnd(9), 12 + Math.random() * 20, rnd(9)).multiplyScalar(speed)
    this.add(pos, {
      vel: t,
      life: 0.7 + Math.random() * 0.6,
      size: 1.6,
      grow: 6,
      drag: 1.4,
      from: colour,
      alpha: 0.75,
    })
  }

  update(dt: number) {
    let n = 0
    const col = new Vector3()
    this.bits = this.bits.filter((p) => {
      p.age += dt
      if (p.age >= p.life) return false
      const t = p.age / p.life
      p.vel.multiplyScalar(Math.exp(-p.drag * dt))
      p.pos.addScaledVector(p.vel, dt)
      p.size += p.grow * dt * (1 - t)
      col.copy(p.from).lerp(p.to, clamp(t * 1.8, 0, 1))
      this.a.setXYZW(n, p.pos.x, p.pos.y, p.pos.z, p.size)
      this.b.setXYZW(n, col.x, col.y, col.z, p.alpha * (1 - t * t))
      const l = p.stretch > 0 ? p.stretch / Math.max(1e-3, p.vel.length()) : 0
      this.c.setXYZW(n, p.vel.x * l, p.vel.y * l, p.vel.z * l, p.glow ? 1 : 0)
      n++
      return true
    })
    this.finish(n)
  }

  /** Adds one-frame marks (bullets, lamps) after update. */
  mark(pos: Vector3, dir: Vector3 | null, length: number, size: number, colour: Vector3) {
    const n = this.geometry.instanceCount
    if (n >= MAX) return
    this.a.setXYZW(n, pos.x, pos.y, pos.z, size)
    this.b.setXYZW(n, colour.x, colour.y, colour.z, 1)
    this.c.setXYZW(
      n,
      dir ? dir.x * length : 0,
      dir ? dir.y * length : 0,
      dir ? dir.z * length : 0,
      1,
    )
    this.finish(n + 1)
  }
  private finish(n: number) {
    this.geometry.instanceCount = n
    this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true
  }
  clear() {
    this.bits = []
    this.finish(0)
  }
}

/** A thin ribbon left behind a moving point. */
export class Trail {
  readonly mesh: Mesh
  private readonly points: { p: Vector3; w: number }[] = []
  private readonly pos: BufferAttribute
  private readonly fade: BufferAttribute
  private readonly max: number
  private readonly width: number
  constructor(max: number, width: number, colour: Vector3) {
    this.max = max
    this.width = width
    const g = new BufferGeometry()
    this.pos = new BufferAttribute(new Float32Array(max * 6), 3).setUsage(DynamicDrawUsage)
    this.fade = new BufferAttribute(new Float32Array(max * 2), 1).setUsage(DynamicDrawUsage)
    g.setAttribute('position', this.pos)
    g.setAttribute('aFade', this.fade)
    const index: number[] = []
    for (let i = 0; i < max - 1; i++)
      index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(index)
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U, uColour: { value: colour } },
        side: 2,
        vertexShader:
          'attribute float aFade; varying float vF; void main() { vF = aFade; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
        fragmentShader: `${SHARED} uniform vec3 uColour; varying float vF; void main() { if (vF <= bayer()) discard; gl_FragColor = vec4(uColour, 1.); }`,
      }),
    )
    this.mesh.frustumCulled = false
  }
  push(p: Vector3, strength: number) {
    this.points.unshift({ p: p.clone(), w: strength })
    if (this.points.length > this.max) this.points.pop()
  }
  clear() {
    this.points.length = 0
    this.mesh.visible = false
  }
  /** `head` keeps the ribbon attached to the wing between samples. */
  update(cam: Vector3, head: Vector3) {
    const n = this.points.length
    this.mesh.visible = n > 2
    if (n <= 2) return
    const dir = new Vector3()
    const side = new Vector3()
    for (let i = 0; i < this.max; i++) {
      const k = Math.min(i, n - 1)
      const p = i === 0 ? head : this.points[k].p
      dir.subVectors(k === 0 ? head : this.points[k - 1].p, this.points[Math.min(k + 1, n - 1)].p)
      side.subVectors(cam, p)
      const d = side.length()
      side
        .cross(dir)
        .normalize()
        .multiplyScalar(Math.max(this.width, d * 0.0013))
      this.pos.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z)
      this.pos.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z)
      const f = i >= n - 1 ? 0 : (1 - i / n) * this.points[k].w * 1.3
      this.fade.setX(i * 2, f)
      this.fade.setX(i * 2 + 1, f)
    }
    this.pos.needsUpdate = this.fade.needsUpdate = true
  }
}
