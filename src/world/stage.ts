import { Frustum, Matrix4, Mesh, type PerspectiveCamera, Scene, Vector3 } from 'three'
import { Particles } from '../render/effects'
import { brushTexture, noiseTexture, treeTexture } from '../render/textures'
import { applyMap, U } from '../render/uniforms'
import { buildLandmarks, type LandmarkSet } from './landmarks'
import { MAPS, type MapId } from './maps'
import { Clouds, Forest, makeSky, makeWater, Weather } from './nature'
import { Rain } from './rain'
import { archGeometry, rockMaterial, Terrain } from './terrain'
import { buildWorld, type WorldData } from './world'

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0))

/** Everything you fly over. Holds one map at a time and keeps built data for quick return. */
export class Stage {
  readonly scene = new Scene()
  readonly particles = new Particles()
  world!: WorldData
  private readonly terrain = new Terrain()
  private readonly forest = new Forest()
  private readonly clouds = new Clouds()
  private readonly weather = new Weather()
  readonly rain = new Rain()
  private readonly arches = new Mesh(undefined, rockMaterial())
  private landmarks: LandmarkSet | null = null
  private readonly built = new Map<MapId, WorldData>()
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly lampColour = new Vector3(1, 0.86, 0.5)
  private readonly lastCam = new Vector3()
  private nextFlash = 5

  constructor() {
    U.uBrush.value = brushTexture()
    U.uNoise.value = noiseTexture()
    U.uTreeMap.value = treeTexture()
    this.arches.frustumCulled = false
    this.scene.add(
      makeSky(),
      makeWater(),
      this.terrain.group,
      this.arches,
      this.forest.group,
      this.clouds.mesh,
      this.weather.mesh,
      this.rain.group,
      this.particles.mesh,
    )
  }

  async load(id: MapId, progress: (n: number) => void) {
    let data = this.built.get(id)
    if (!data) {
      const job = buildWorld(MAPS[id])
      let last = performance.now()
      for (;;) {
        const r = job.next()
        if (r.done) {
          data = r.value
          break
        }
        if (performance.now() - last > 24) {
          progress(r.value)
          await nextFrame()
          last = performance.now()
        }
      }
      this.built.set(id, data)
    }
    this.world = data
    applyMap(data.def, data.sun)
    this.terrain.load(data)
    this.forest.load(data)
    this.clouds.load(data)
    this.weather.load(data)
    this.rain.load(data)
    this.arches.geometry.dispose()
    this.arches.geometry = archGeometry(data)
    if (this.landmarks) {
      this.landmarks.dispose()
      this.scene.remove(this.landmarks.mesh, ...this.landmarks.sails)
    }
    this.landmarks = buildLandmarks(data)
    this.scene.add(this.landmarks.mesh, ...this.landmarks.sails)
    this.particles.clear()
    progress(1)
    return data
  }

  /** Returns true on the frame lightning strikes. */
  update(camera: PerspectiveCamera, dt: number, trees: number) {
    U.uTime.value += dt
    U.uCam.value.copy(camera.position)
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    this.terrain.update(this.frustum, camera.position)
    this.forest.update(this.frustum, camera.position, trees)
    if (dt > 0)
      this.weather.drift(
        this.lastCam.subVectors(camera.position, this.lastCam).divideScalar(dt).clampLength(0, 400),
      )
    this.lastCam.copy(camera.position)
    this.rain.update(camera.position.x, camera.position.y, camera.position.z)
    this.particles.update(dt)
    for (const s of this.landmarks?.sails ?? []) s.rotation.z += dt * 0.7
    const glow = this.world.def.id === 'saltglass' ? [] : this.landmarks!.lamps
    for (const l of glow) {
      const d = l.distanceTo(camera.position)
      if (d < 4200) this.particles.mark(l, null, 0, Math.max(0.9, d * 0.0017), this.lampColour)
    }
    U.uFlash.value *= Math.exp(-dt * 7)
    if (U.uStorm.value > 0 && dt > 0) {
      this.nextFlash -= dt
      if (this.nextFlash <= 0) {
        this.nextFlash = Math.random() < 0.3 ? 0.16 : 6 + Math.random() * 11
        U.uFlash.value = 0.8
        return true
      }
    }
    return false
  }
}
