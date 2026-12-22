import { rng } from '../core/math'
import type { LandmarkKind } from './maps'

/**
 * One upright solid piece of a landmark. The builder draws at these spots and the jet collides
 * with them, so what you see is what you hit. x, y, z are offsets from the landmark's base.
 */
export interface Part {
  x: number
  y: number
  z: number
  radius: number
  height: number
  /** Size of the piece, for the builder */
  scale: number
  turn: number
}
const part = (
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  scale = 1,
  turn = 0,
) => ({ x, y, z, radius, height, scale, turn }) satisfies Part

/** `ground` gives the land height at an offset from the landmark, relative to its base. */
export function landmarkParts(
  kind: LandmarkKind,
  seed: number,
  ground: (x: number, z: number) => number,
  base: number,
): Part[] {
  const rand = rng(seed)
  const spin = rand() * 6
  const parts: Part[] = []
  if (kind === 'lighthouse') {
    parts.push(part(0, 0, 0, 9, 104), part(40, 0, 12, 10, 20, 1, 0.6))
  } else if (kind === 'village') {
    parts.push(part(0, 0, 0, 9, 78))
    // Spirals outwards until there are enough houses. Shallows get them at the waterline.
    for (let i = 0; i < 180 && parts.length < 27; i++) {
      const a = i * 2.4 + spin
      const r = 26 + Math.sqrt(i) * 25
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      const land = ground(x, z)
      const y = Math.max(1.5 - base, land)
      const scale = 0.8 + rand() * 0.6
      const turn = a + rand() * 0.6
      if (y - land < 9 && Math.abs(y) < 120)
        parts.push(part(x, y, z, 9 * scale, 19 * scale, scale, turn))
    }
  } else if (kind === 'windmill') {
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 88
      const z = Math.sin(i * 2 + spin) * 40
      parts.push(part(x, Math.max(-base, ground(x, z)), z, 10, 54))
    }
  } else if (kind === 'stones') {
    parts.push(part(0, 0, 0, 10, 14))
    for (let i = 0; i < 9; i++) {
      const turn = (i / 9) * Math.PI * 2
      const x = Math.cos(turn) * 52
      const z = Math.sin(turn) * 52
      parts.push(part(x, ground(x, z), z, 7, 30 + rand() * 22, 1, turn))
    }
  } else if (kind === 'ship') {
    // Hull from bow to stern, with the bridge standing on it.
    for (let i = -3; i <= 3; i++)
      parts.push(part(Math.sin(spin) * i * 18, 0, Math.cos(spin) * i * 18, 14, 15, 1, spin))
    parts.push(part(Math.sin(spin) * 28, 0, Math.cos(spin) * 28, 11, 48, 1, spin))
  } else if (kind === 'ruin') {
    parts.push(part(-22, 0, 0, 30, 50), part(18, 0, 0, 30, 50))
  } else if (kind === 'observatory') {
    parts.push(part(0, 0, 0, 23, 62))
  } else {
    parts.push(part(0, 0, 0, 48, 215), part(0, 0, 0, 74, 24))
  }
  return parts
}
