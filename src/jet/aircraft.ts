import {
  AdditiveBlending,
  type BufferGeometry,
  ConeGeometry,
  Group,
  Mesh,
  type Object3D,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clamp } from '../core/math'
import { SHARED } from '../render/glsl'
import { outlineMaterial, solidMaterial } from '../render/solid'
import { U } from '../render/uniforms'

export type ModelName = 'heron' | 'moth' | 'drum' | 'ace'
const NAMES: ModelName[] = ['heron', 'moth', 'drum', 'ace']
const models = new Map<ModelName, Object3D>()

export async function loadModels(progress: (n: number) => void) {
  const loader = new GLTFLoader()
  let done = 0
  await Promise.all(
    NAMES.map(async (name) => {
      const gltf = await loader.loadAsync(`models/${name}.glb`)
      models.set(name, gltf.scene)
      progress(++done / NAMES.length)
    }),
  )
}

/** Where each engine's flame starts, and how wide it is. */
const ENGINES: Record<ModelName, readonly [number, number, number, number][]> = {
  heron: [
    [-1.36, -0.06, 8.3, 0.6],
    [1.36, -0.06, 8.3, 0.6],
  ],
  moth: [[0, 0, 5.7, 0.55]],
  drum: [
    [-4.8, -0.35, 5.1, 0.5],
    [4.8, -0.35, 5.1, 0.5],
    [-8.6, -0.35, 6.7, 0.5],
    [8.6, -0.35, 6.7, 0.5],
  ],
  ace: [
    [-0.8, 0.05, 7.7, 0.6],
    [0.8, 0.05, 7.7, 0.6],
  ],
}
export const WINGTIPS: Record<ModelName, readonly [number, number, number]> = {
  heron: [8.7, -0.16, 3.6],
  moth: [5.6, -0.7, 4],
  drum: [15.5, 1, 6],
  ace: [7.6, -0.05, -1.6],
}

const flameGeometry = new ConeGeometry(1, 1, 10, 6, true).rotateX(Math.PI / 2).translate(0, 0, 0.5)
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const q = new Quaternion()

export class Aircraft {
  readonly group = new Group()
  readonly body = solidMaterial({ gloss: 0.55, stroke: 0.045 })
  private readonly outline = outlineMaterial(new Vector3(0.1, 0.07, 0.16))
  private readonly flame = { uPower: { value: 0.5 }, uSeed: { value: Math.random() * 10 } }
  private readonly parts = new Map<string, Object3D>()
  private readonly flames: Mesh[] = []

  constructor(name: ModelName) {
    const model = models.get(name)!.clone()
    const meshes: Mesh[] = []
    model.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o)
      this.parts.set(o.name, o)
    })
    for (const m of meshes) {
      m.material = this.body
      const line = new Mesh(m.geometry as BufferGeometry, this.outline)
      m.add(line)
    }
    this.group.add(model)
    const material = new ShaderMaterial({
      uniforms: { ...U, ...this.flame },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: 2,
      vertexShader:
        'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        ${SHARED} uniform float uPower, uSeed; varying vec3 vP;
        void main() {
          float along = vP.z;
          float beat = .85 + .15 * sin(uTime * 70. + uSeed);
          float a = pow(1. - along, 1.4) * beat;
          if (a * 1.3 <= bayer()) discard;
          float ring = .5 + .5 * sin(along * 26. - uTime * 30.);
          vec3 c = mix(vec3(1., .34, .1), vec3(1., .9, .66), clamp(a * a * 1.25 + ring * .22 * uPower, 0., 1.));
          gl_FragColor = vec4(c * (.45 + .55 * a), 1.);
        }`,
    })
    for (const [x, y, z, r] of ENGINES[name]) {
      for (const inner of [1, 0.6]) {
        const f = new Mesh(flameGeometry, material)
        f.position.set(x, y, z - 0.5)
        f.userData.r = r * inner
        f.userData.len = inner === 1 ? 1 : 0.6
        this.flames.push(f)
        this.group.add(f)
      }
    }
    this.pose(0, 0, 0.3, 0)
  }

  private turn(name: string, axis: Vector3, angle: number) {
    this.parts.get(name)?.quaternion.copy(q.setFromAxisAngle(axis, angle))
  }

  /** stick -1..1, power 0..1, sweep 0..1 */
  pose(stickX: number, stickY: number, power: number, sweep: number) {
    for (const [tag, s] of [
      ['R', 1],
      ['L', -1],
    ] as const) {
      this.turn(`tail_${tag}`, X, clamp(-stickY * 0.34 + stickX * s * 0.22, -0.5, 0.5))
      this.turn(`canard_${tag}`, X, stickY * 0.3)
      if (this.parts.has(`glove_${tag}`)) this.turn(`wing_${tag}`, Y, -s * sweep * 0.5)
    }
    this.turn('turret', Z, 0)
    this.flame.uPower.value = power
    for (const f of this.flames) {
      const r = f.userData.r as number
      f.scale.set(r, r, (1.2 + power * 6.5) * (f.userData.len as number))
    }
  }

  set fade(v: number) {
    this.body.uniforms.uFade.value = v
    this.outline.uniforms.uFade.value = v
  }
  set light(v: number) {
    this.body.uniforms.uLight.value = v
  }
  set hit(v: number) {
    this.body.uniforms.uHit.value = v
  }
  dispose() {
    this.group.removeFromParent()
    this.body.dispose()
    this.outline.dispose()
    ;(this.flames[0]?.material as ShaderMaterial | undefined)?.dispose()
  }
}
