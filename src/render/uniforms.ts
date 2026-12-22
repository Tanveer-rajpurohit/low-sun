import { type IUniform, type Texture, Vector3 } from 'three'
import type { MapDef } from '../world/maps'

export const hex = (h: number) =>
  new Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)
const tones = (n: number) => Array.from({ length: n }, () => new Vector3())
const u = <T>(value: T): IUniform<T> => ({ value })

/** One set of uniforms, shared by reference, so changing the map is a single write. */
export const U = {
  uTime: u(0),
  uCam: u(new Vector3()),
  uSun: u(new Vector3(0, 1, 0)),
  uGrain: u(1),
  uBrush: u<Texture | null>(null),
  uNoise: u<Texture | null>(null),
  uTreeMap: u<Texture | null>(null),
  uHeight: u<Texture | null>(null),
  uNormalMap: u<Texture | null>(null),
  uMask: u<Texture | null>(null),
  uZenith: u(new Vector3()),
  uUpper: u(new Vector3()),
  uHorizon: u(new Vector3()),
  uAway: u(new Vector3()),
  uSunCol: u(new Vector3()),
  uCloudLight: u(new Vector3()),
  uCloudDark: u(new Vector3()),
  uHaze: u(0.0001),
  uStreaks: u(1),
  uAurora: u(0),
  uStorm: u(0),
  uFlash: u(0),
  uGround: u(tones(4)),
  uForest: u(tones(4)),
  uRock: u(tones(4)),
  uShore: u(tones(4)),
  uSpecial: u(tones(4)),
  uTrees: u(tones(5)),
  uTreeShadow: u(new Vector3()),
  uStrata: u(0),
  uSnowLine: u(9999),
  uDeep: u(new Vector3()),
  uShallow: u(new Vector3()),
  uFoam: u(new Vector3()),
  uMirror: u(0.5),
  uReflect: u(1),
}

export function applyMap(def: MapDef, sun: Vector3) {
  const { palette: p, look } = def
  U.uSun.value.copy(sun)
  U.uZenith.value.copy(hex(p.sky.zenith))
  U.uUpper.value.copy(hex(p.sky.upper))
  U.uHorizon.value.copy(hex(p.sky.horizon))
  U.uAway.value.copy(hex(p.sky.away))
  U.uSunCol.value.copy(hex(p.sky.sun))
  U.uCloudLight.value.copy(hex(p.cloud.light))
  U.uCloudDark.value.copy(hex(p.cloud.dark))
  U.uDeep.value.copy(hex(p.water.deep))
  U.uShallow.value.copy(hex(p.water.shallow))
  U.uFoam.value.copy(hex(p.water.foam))
  U.uTreeShadow.value.copy(hex(p.treeShadow))
  const set = (target: Vector3[], from: readonly number[]) =>
    from.forEach((h, i) => {
      target[i].copy(hex(h))
    })
  set(U.uGround.value, p.ground)
  set(U.uForest.value, p.forest)
  set(U.uRock.value, p.rock)
  set(U.uShore.value, p.shore)
  set(U.uSpecial.value, p.special)
  set(U.uTrees.value, p.trees)
  U.uHaze.value = look.haze
  U.uStreaks.value = look.streaks
  U.uAurora.value = look.aurora
  U.uStorm.value = look.storm
  U.uMirror.value = look.mirror
  U.uStrata.value = look.strata
  U.uSnowLine.value = look.snowLine
  U.uFlash.value = 0
}
