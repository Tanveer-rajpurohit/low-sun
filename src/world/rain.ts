import { Group, InstancedBufferAttribute, Mesh, ShaderMaterial } from 'three'
import { clamp, rng, smoothstep } from '../core/math'
import { COMMON, SHARED } from '../render/glsl'
import { U } from '../render/uniforms'
import { quad } from './nature'
import type { WorldData } from './world'

interface Shaft {
  x: number
  z: number
  radius: number
}

/** Places rain hangs across the flying line, as fractions of the lap. */
const ON_ROUTE = [0.16, 0.42, 0.71]
const LAYERS = 7

/** Storm maps only: curtains seen from far away, and drops around you once inside one. */
export class Rain {
  readonly group = new Group()
  private shafts: Shaft[] = []
  private readonly wet = { value: 0 }
  private readonly curtains: Mesh
  private readonly drops: Mesh

  constructor() {
    this.curtains = new Mesh(
      quad(),
      new ShaderMaterial({
        uniforms: U,
        side: 2,
        vertexShader: /* glsl */ `
        ${COMMON}
        attribute vec4 aSheet; attribute vec2 aSize;
        varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
        void main() {
          vec3 foot = vec3(aSheet.x, 0., aSheet.y);
          vec2 away = normalize(uCam.xz - foot.xz + vec2(1e-3));
          vec3 side = vec3(away.y, 0., -away.x);
          float up = position.y + .5;
          // Leans with the wind, and hides its top edge inside the cloud.
          vWorld = foot + side * position.x * aSheet.z * 2. + vec3(up * 90., up * aSize.x, up * 34.);
          vUv = vec2(position.x + .5, up); vSeed = aSize.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
        }`,
        fragmentShader: /* glsl */ `
        ${SHARED}
        varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
        void main() {
          float d = distance(vWorld, uCam);
          vec4 broad = texture2D(uNoise, vec2(vUv.x * .5 + vSeed, vUv.y * .06 + uTime * .02));
          vec4 fine = texture2D(uNoise, vec2(vUv.x * 2.6 + vSeed * 3., vUv.y * .1 + uTime * .16));
          float edge = smoothstep(0., .3, vUv.x) * smoothstep(1., .7, vUv.x);
          float streak = smoothstep(.35, .7, fine.r);
          float a = edge * smoothstep(1., .8, vUv.y) * (.2 + broad.g * .45 + (streak - .5) * .5);
          a *= smoothstep(40., 260., d);
          if (a <= bayer()) discard;
          vec3 c = mix(uCloudDark * .85, uCloudLight, streak * .16);
          c = mix(c, vec3(.88, .85, 1.), uFlash * .6);
          // Only part of the haze: a storm keeps its darkness against the sky.
          gl_FragColor = vec4(mix(c, applyHaze(c, vWorld, fine.r), .4), 1.);
        }`,
      }),
    )
    const g = quad()
    g.setAttribute(
      'aSeed',
      new InstancedBufferAttribute(Float32Array.from({ length: 700 * 4 }, rng(11)), 4),
    )
    this.drops = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U, uWet: this.wet },
        side: 2,
        vertexShader: /* glsl */ `
        ${COMMON}
        attribute vec4 aSeed; uniform float uWet; varying float vFade;
        void main() {
          vec3 box = vec3(120.);
          vec3 fall = vec3(9., -95., 4.);
          vec3 p = uCam + mod(aSeed.xyz * box + fall * uTime * (.8 + aSeed.w * .4) - uCam, box) - box * .5;
          vec3 along = normalize(fall) * (2.6 + aSeed.w * 2.4);
          vec3 side = normalize(cross(along, uCam - p));
          vec3 w = p + along * position.y + side * position.x * .09;
          float d = distance(p, uCam);
          vFade = smoothstep(60., 30., d) * smoothstep(3., 9., d) * uWet;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
        fragmentShader: /* glsl */ `
        ${SHARED} varying float vFade;
        void main() {
          if (vFade <= bayer()) discard;
          gl_FragColor = vec4(mix(uCloudLight, vec3(.9, .9, 1.), .45), 1.);
        }`,
      }),
    )
    this.curtains.frustumCulled = this.drops.frustumCulled = false
    this.group.add(this.curtains, this.drops)
  }

  load(w: WorldData) {
    const { storm, cloudBase } = w.def.look
    this.group.visible = storm > 0
    this.shafts = []
    if (!storm) return
    const rand = rng(w.def.seed + 31)
    for (const t of ON_ROUTE) {
      const { pos } = w.route[Math.floor(t * w.route.length)]
      this.shafts.push({ x: pos.x, z: pos.z, radius: 300 + rand() * 90 })
    }
    // More of them out at sea, to look at rather than fly through.
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2
      const r = 3600 + rand() * 1800
      this.shafts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, radius: 340 + rand() * 260 })
    }
    const sheets: number[] = []
    const sizes: number[] = []
    for (const s of this.shafts) {
      for (let i = 0; i < LAYERS; i++) {
        const a = rand() * Math.PI * 2
        const r = Math.sqrt(rand()) * s.radius * 0.7
        sheets.push(
          s.x + Math.cos(a) * r,
          s.z + Math.sin(a) * r,
          s.radius * (0.6 + rand() * 0.5),
          0,
        )
        sizes.push(cloudBase + 130, rand())
      }
    }
    this.curtains.geometry.dispose()
    const g = quad()
    g.setAttribute('aSheet', new InstancedBufferAttribute(new Float32Array(sheets), 4))
    g.setAttribute('aSize', new InstancedBufferAttribute(new Float32Array(sizes), 2))
    this.curtains.geometry = g
  }

  /** How hard it rains at a place, 0..1. */
  at(x: number, z: number) {
    let wet = 0
    for (const s of this.shafts)
      wet = Math.max(wet, 1 - smoothstep(0.55, 1.05, Math.hypot(x - s.x, z - s.z) / s.radius))
    return wet
  }
  update(x: number, y: number, z: number) {
    this.wet.value = this.at(x, z) * clamp((760 - y) / 200, 0, 1)
    this.drops.visible = this.wet.value > 0.03
  }
}
