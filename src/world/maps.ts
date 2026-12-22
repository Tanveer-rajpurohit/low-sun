import { clamp, lerp, smoothstep } from '../core/math'
import type { Noise } from '../core/noise'

export type MapId = 'ember' | 'saltglass' | 'fjord' | 'cinder'

/** x, z, half width of the carved passage, floor height, flying height above ground */
export type RoutePoint = readonly [x: number, z: number, width: number, floor: number, agl: number]

export type LandmarkKind =
  'lighthouse' | 'village' | 'ruin' | 'ship' | 'windmill' | 'stones' | 'observatory' | 'colossus'

export interface LandmarkSpec {
  name: string
  kind: LandmarkKind
  x: number
  z: number
  /** Allowed ground height, so a lighthouse lands on shore and a ship in shallows */
  ground: readonly [number, number]
}

/** Four tones per material: shadow, middle, light, accent. */
export type Tones = readonly [number, number, number, number]

export interface MapDef {
  id: MapId
  name: string
  hour: string
  blurb: string
  seed: number
  route: readonly RoutePoint[]
  /** Rock arches over the route: position along it 0..1, half span, height, thickness */
  arches: readonly (readonly [t: number, span: number, rise: number, thick: number])[]
  landmarks: readonly LandmarkSpec[]
  height: (x: number, z: number, n: Noise) => number
  /** 0..1 chance of trees before slope and shoreline are applied */
  forest: (x: number, z: number, h: number, n: Noise) => number
  /** 0..1 lava, or 0 */
  special: (x: number, z: number, h: number, n: Noise, routeDist: number, t: number) => number
  sun: { azimuth: number; elevation: number }
  palette: {
    ground: Tones
    forest: Tones
    rock: Tones
    shore: Tones
    special: Tones
    trees: readonly [number, number, number, number, number]
    treeShadow: number
    sky: { zenith: number; upper: number; horizon: number; away: number; sun: number }
    cloud: { light: number; dark: number }
    water: { deep: number; shallow: number; foam: number }
    ink: number
    paper: number
  }
  look: {
    haze: number
    /** Rock layers, 0..1 */
    strata: number
    streaks: number
    aurora: number
    storm: number
    mirror: number
    snowLine: number
    /** Tree billboard: 0 round, 1 pine, 2 palm */
    tree: number
    treeSize: number
    clouds: number
    cloudBase: number
  }
  weather: 'leaves' | 'none' | 'snow' | 'embers'
  score: { root: number; scale: readonly number[]; tempo: number }
}

const EDGE = 5600
/** Land sinks into the sea near the edge, so the world never ends in a wall. */
const coast = (x: number, z: number) => 1 - smoothstep(EDGE - 1100, EDGE, Math.hypot(x, z))

/** Rounded rock knobs scattered on a jittered grid. */
function domes(x: number, z: number, cell: number, n: Noise, density: number) {
  const cx = Math.floor(x / cell)
  const cz = Math.floor(z / cell)
  let best = 0
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const gx = cx + i
      const gz = cz + j
      const pick = n(gx * 7.31 + 0.5, gz * 5.17 + 0.5) * 0.5 + 0.5
      if (pick > density) continue
      const px = (gx + 0.5 + n(gx * 3.7 + 0.3, gz * 9.1 + 0.7) * 0.4) * cell
      const pz = (gz + 0.5 + n(gx * 8.3 + 0.9, gz * 2.9 + 0.2) * 0.4) * cell
      const r = cell * (0.24 + 0.3 * (pick / density))
      const d = Math.hypot(x - px, z - pz) / r
      if (d < 1) best = Math.max(best, Math.sqrt(1 - d * d) * r)
    }
  }
  return best
}

export const MAPS: Record<MapId, MapDef> = {
  ember: {
    id: 'ember',
    name: 'Ember Isles',
    hour: 'Sunset',
    blurb: 'Autumn islands and sea arches. Fly the river home.',
    seed: 1107,
    route: [
      [0, 3600, 240, -26, 45],
      [1100, 2700, 150, -20, 38],
      [1500, 1500, 105, -14, 34],
      [900, 500, 95, -12, 34],
      [1500, -600, 105, -14, 36],
      [2700, -1100, 170, -22, 40],
      [2900, -2500, 230, -30, 42],
      [1500, -3300, 170, -22, 40],
      [200, -2500, 100, -14, 34],
      [-700, -1500, 95, -12, 34],
      [-2000, -1700, 130, -16, 38],
      [-3300, -900, 200, -28, 42],
      [-3100, 600, 140, -18, 38],
      [-1900, 1100, 100, -12, 34],
      [-1500, 2400, 150, -18, 38],
    ],
    arches: [
      [0.075, 95, 150, 30],
      [0.4, 110, 170, 36],
      [0.72, 100, 150, 28],
      [0.96, 95, 140, 30],
    ],
    landmarks: [
      { name: 'The Last Light', kind: 'lighthouse', x: 3300, z: 1200, ground: [4, 60] },
      { name: 'Kettle Village', kind: 'village', x: -900, z: -300, ground: [14, 120] },
      { name: 'Wreck of the Marigold', kind: 'ship', x: -3700, z: 2100, ground: [-9, -1] },
      { name: 'Three Mills', kind: 'windmill', x: 400, z: 1700, ground: [20, 160] },
      { name: 'The Listening Stones', kind: 'stones', x: 700, z: -1500, ground: [40, 260] },
    ],
    height: (x, z, n) => {
      const wx = x + n(x / 900, z / 900) * 260
      const wz = z + n(x / 900 + 40, z / 900) * 260
      const mass = n.fbm(wx / 2700 + 3.1, wz / 2700 - 1.4, 3) + 0.2
      const land = smoothstep(-0.12, 0.34, mass) * coast(x, z)
      const hills = 34 + n.ridge(wx / 1900, wz / 1900, 5) * 430 * smoothstep(0.25, 1, land)
      const h = -42 + land * (42 + hills) + n.fbm(x / 260, z / 260, 3) * 16 * land
      return h + domes(x, z, 760, n, 0.36) * 0.62 * smoothstep(0.2, 0.7, land)
    },
    forest: (x, z, h, n) =>
      smoothstep(-0.26, -0.02, n.fbm(x / 520, z / 520, 3)) *
      smoothstep(5, 14, h) *
      (1 - smoothstep(330, 430, h)),
    special: () => 0,
    sun: { azimuth: 0.35, elevation: 0.2 },
    palette: {
      ground: [0x5a4b57, 0x8d8447, 0xc9b658, 0xe7cf73],
      forest: [0x5d2a40, 0x9c3a30, 0xd9652b, 0xf0a63a],
      rock: [0x463e60, 0x6d5d82, 0xb18a9c, 0xeabd9c],
      shore: [0x7a5c66, 0xc39a6c, 0xf0cd8e, 0xfff0c4],
      special: [0, 0, 0, 0],
      trees: [0xb5302c, 0xd9502a, 0xec842b, 0xf5b63d, 0x97994a],
      treeShadow: 0x4d2545,
      sky: { zenith: 0x5c5493, upper: 0x937db4, horizon: 0xf8c98c, away: 0xb79ac0, sun: 0xfff3d2 },
      cloud: { light: 0xffdcae, dark: 0x76659c },
      water: { deep: 0x15204f, shallow: 0x2d6d92, foam: 0xfff3de },
      ink: 0x2a1c3a,
      paper: 0xfff0d6,
    },
    look: {
      haze: 0.00016,
      strata: 0.15,
      streaks: 1,
      aurora: 0,
      storm: 0,
      mirror: 0.45,
      snowLine: 9999,
      tree: 0,
      treeSize: 21,
      clouds: 1,
      cloudBase: 430,
    },
    weather: 'leaves',
    score: { root: 50, scale: [0, 2, 3, 7, 10], tempo: 74 },
  },

  saltglass: {
    id: 'saltglass',
    name: 'Saltglass',
    hour: 'Morning',
    blurb: 'Coral mesas on a mirror. The slots are narrower than they look.',
    seed: 2203,
    route: [
      [0, 3700, 320, -4, 30],
      [-1300, 3000, 130, -3, 28],
      [-2000, 1900, 82, 6, 34],
      [-1500, 900, 74, 10, 36],
      [-2100, -200, 78, 8, 36],
      [-3300, -700, 170, -3, 30],
      [-3500, -2100, 240, -4, 28],
      [-2200, -2900, 100, 4, 34],
      [-1000, -2300, 74, 10, 38],
      [0, -2900, 84, 8, 36],
      [1300, -3100, 220, -4, 28],
      [2600, -2200, 110, 4, 34],
      [2300, -900, 76, 10, 36],
      [3000, 200, 88, 8, 36],
      [2500, 1500, 150, -2, 30],
      [1300, 2200, 90, 6, 34],
    ],
    arches: [
      [0.14, 82, 150, 24],
      [0.24, 80, 165, 28],
      [0.52, 80, 150, 22],
      [0.545, 82, 170, 26],
      [0.76, 82, 155, 26],
      [0.9, 95, 170, 34],
    ],
    landmarks: [
      { name: 'The Colossus', kind: 'colossus', x: 100, z: 300, ground: [-6, 30] },
      { name: 'Salt Works', kind: 'village', x: -3400, z: 1500, ground: [0.5, 40] },
      { name: 'The Dry Ship', kind: 'ship', x: 900, z: 900, ground: [-6, 6] },
      { name: 'Sun Temple', kind: 'ruin', x: -300, z: -1300, ground: [120, 420] },
      { name: 'Glass Observatory', kind: 'observatory', x: 3400, z: -1500, ground: [100, 420] },
    ],
    height: (x, z, n) => {
      const wx = x + n(x / 700, z / 700) * 190
      const wz = z + n(x / 700 - 20, z / 700) * 190
      const mass = n.fbm(wx / 1500 - 4.4, wz / 1500 + 2.2, 3) + 0.05
      const flat = -2.2 + n.fbm(x / 700, z / 700, 3) * 7
      // Mesas climb in steps: wide ledges with short cliffs between them.
      const raw = smoothstep(0, 0.42, mass) * 3.4
      const step = Math.floor(raw)
      const mesa = (step + smoothstep(0.32, 0.62, raw - step)) * 104
      const h = flat + (mesa + n.fbm(x / 180, z / 180, 3) * 14 * clamp(raw, 0, 1)) * coast(x, z)
      return h - (1 - coast(x, z)) * 12
    },
    forest: (x, z, h, n) =>
      smoothstep(0.12, 0.4, n.fbm(x / 300, z / 300, 3)) * 0.5 * smoothstep(3, 8, h),
    special: () => 0,
    sun: { azimuth: -0.7, elevation: 0.42 },
    palette: {
      ground: [0xa9a4c6, 0xe6d9d6, 0xfff3e2, 0xffdcc6],
      forest: [0x56666f, 0x7c946c, 0xb9c078, 0xefe19a],
      rock: [0x82476a, 0xc9665d, 0xf09c78, 0xffd2a4],
      shore: [0x6fa3b4, 0xa9d8cf, 0xe2f3e0, 0xffffff],
      special: [0, 0, 0, 0],
      trees: [0x6f8f62, 0x93a968, 0xc0bd6c, 0x7fa283, 0xd9a86a],
      treeShadow: 0x5a5478,
      sky: { zenith: 0x4c8fca, upper: 0x90c3df, horizon: 0xfdeccc, away: 0xc6d6e8, sun: 0xfffdf0 },
      cloud: { light: 0xfffaf0, dark: 0xa3b3d4 },
      water: { deep: 0x2788a5, shallow: 0x72d3c8, foam: 0xffffff },
      ink: 0x3d2247,
      paper: 0xfff7ea,
    },
    look: {
      haze: 0.00011,
      strata: 1,
      streaks: 0.55,
      aurora: 0,
      storm: 0,
      mirror: 0.8,
      snowLine: 9999,
      tree: 2,
      treeSize: 15,
      clouds: 0.6,
      cloudBase: 640,
    },
    weather: 'none',
    score: { root: 57, scale: [0, 2, 4, 7, 9], tempo: 88 },
  },

  fjord: {
    id: 'fjord',
    name: 'Hollow Fjord',
    hour: 'Blue hour',
    blurb: 'Black water between ice walls. Lights on below, aurora above.',
    seed: 3319,
    route: [
      [300, 3900, 260, -40, 42],
      [-300, 2700, 170, -36, 36],
      [500, 1600, 140, -34, 34],
      [-100, 500, 125, -30, 34],
      [-1200, -100, 135, -32, 36],
      [-2100, -1100, 170, -36, 40],
      [-1700, -2500, 150, -30, 40],
      [-400, -3300, 130, 24, 44],
      [900, -2900, 115, 60, 44],
      [1500, -1700, 115, 40, 42],
      [2700, -1100, 150, -20, 40],
      [3300, 200, 190, -36, 40],
      [2500, 1300, 140, -30, 36],
      [2100, 2600, 170, -36, 38],
      [1300, 3700, 240, -40, 42],
    ],
    arches: [
      [0.17, 125, 190, 40],
      [0.555, 92, 150, 36],
      [0.561, 92, 148, 36],
      [0.567, 92, 146, 36],
      [0.573, 92, 148, 36],
      [0.579, 92, 150, 36],
      [0.585, 92, 152, 36],
      [0.86, 120, 180, 38],
    ],
    landmarks: [
      { name: 'Lanternhavn', kind: 'village', x: -500, z: 1700, ground: [4, 70] },
      { name: 'Keeper of the Narrows', kind: 'lighthouse', x: 800, z: 3000, ground: [3, 80] },
      { name: 'Iced-in Trawler', kind: 'ship', x: -1800, z: -900, ground: [-12, -1] },
      { name: 'Hall of the Old King', kind: 'ruin', x: 2200, z: 300, ground: [120, 620] },
      { name: 'Aurora Station', kind: 'observatory', x: -700, z: -1700, ground: [200, 800] },
    ],
    height: (x, z, n) => {
      const wx = x + n(x / 1100, z / 1100) * 240
      const wz = z + n(x / 1100 + 9, z / 1100) * 240
      const land = coast(x, z) * smoothstep(-0.42, -0.05, n.fbm(wx / 3400 + 8, wz / 3400, 2))
      const peaks = n.ridge(wx / 1700 + 2, wz / 1700, 6)
      return -50 + land * (170 + peaks * 940) + n.fbm(x / 240, z / 240, 3) * 26 * land
    },
    forest: (x, z, h, n) =>
      smoothstep(-0.22, 0.1, n.fbm(x / 460, z / 460, 3)) *
      smoothstep(4, 14, h) *
      (1 - smoothstep(250, 390, h)),
    special: () => 0,
    sun: { azimuth: 2.75, elevation: 0.17 },
    palette: {
      ground: [0x34447f, 0x6480b8, 0xabc6e4, 0xf3d8dc],
      forest: [0x1c2c4c, 0x2b4a63, 0x4e7689, 0x9fc0cc],
      rock: [0x1d2450, 0x37457a, 0x6a78a8, 0xc7a4b8],
      shore: [0x26356a, 0x50699f, 0x9ab6d8, 0xe4eefa],
      special: [0, 0, 0, 0],
      trees: [0x24455e, 0x2f5a6c, 0x44707c, 0x6b95a0, 0xa4c0d0],
      treeShadow: 0x161f45,
      sky: { zenith: 0x0f1746, upper: 0x2c3f84, horizon: 0xf0a9a4, away: 0x5268a6, sun: 0xffe2c4 },
      cloud: { light: 0xe6aebb, dark: 0x35437f },
      water: { deep: 0x0a1136, shallow: 0x28508a, foam: 0xd8ecff },
      ink: 0x0b1030,
      paper: 0xe9f1ff,
    },
    look: {
      haze: 0.00015,
      strata: 0.3,
      streaks: 0.45,
      aurora: 1,
      storm: 0,
      mirror: 0.75,
      snowLine: 170,
      tree: 1,
      treeSize: 23,
      clouds: 0.7,
      cloudBase: 520,
    },
    weather: 'snow',
    score: { root: 45, scale: [0, 3, 5, 7, 10], tempo: 62 },
  },

  cinder: {
    id: 'cinder',
    name: 'Cinder Coast',
    hour: 'Storm dusk',
    blurb: 'Over the rim, into the crater, out along the lava.',
    seed: 4421,
    route: [
      [-400, 3800, 260, -26, 42],
      [-1700, 3100, 170, -20, 38],
      [-2500, 1900, 115, -12, 34],
      [-1900, 800, 98, 14, 36],
      [-2500, -400, 105, 40, 40],
      [-2200, -1700, 130, 130, 60],
      [-1300, -2300, 170, 330, 80],
      [-300, -1700, 300, 330, 90],
      [500, -900, 150, 300, 80],
      [1200, 200, 98, 110, 44],
      [1100, 1300, 92, 44, 38],
      [2100, 2000, 96, 16, 36],
      [3100, 1500, 150, -12, 38],
      [3500, 2700, 220, -26, 42],
      [2100, 3500, 220, -26, 42],
    ],
    arches: [
      [0.2, 95, 150, 30],
      [0.62, 95, 150, 32],
      [0.7, 92, 145, 28],
      [0.83, 120, 175, 36],
    ],
    landmarks: [
      { name: 'Temple in the Green', kind: 'ruin', x: -3200, z: 700, ground: [20, 260] },
      { name: 'Ash Harbour', kind: 'village', x: 1500, z: 2900, ground: [4, 70] },
      { name: 'The Drowned Freighter', kind: 'ship', x: -900, z: 3300, ground: [-12, -1] },
      { name: 'Smoke Watch', kind: 'observatory', x: 1500, z: -1900, ground: [200, 700] },
      { name: 'The Basalt King', kind: 'colossus', x: 2900, z: -300, ground: [10, 220] },
    ],
    height: (x, z, n) => {
      const mass = n.fbm(x / 2600 + 6, z / 2600 - 3, 3) + 0.24
      const land = smoothstep(-0.12, 0.3, mass) * coast(x, z)
      const jungle = 26 + n.ridge(x / 1300, z / 1300, 5) * 250
      // One volcano: a concave cone with a rim and a crater floor.
      const a = Math.atan2(z + 1500, x + 300)
      const r = Math.hypot(x + 300, z + 1500) * (1 + n(Math.cos(a) * 2, Math.sin(a) * 2) * 0.16)
      const cone = 980 * clamp(1 - r / 3300, 0, 1) ** 1.9
      const gullies =
        n.ridge(Math.cos(a) * 5, Math.sin(a) * 5, 3) *
        130 *
        smoothstep(500, 1300, r) *
        (1 - smoothstep(2000, 3200, r))
      const h = -40 + land * (40 + jungle * smoothstep(900, 2400, r)) + cone - gullies * 0.7
      const crater = smoothstep(430, 640, r)
      return lerp(332, h, crater) + n.fbm(x / 220, z / 220, 3) * 18
    },
    forest: (x, z, h, n) =>
      smoothstep(-0.25, 0.05, n.fbm(x / 480, z / 480, 3)) *
      smoothstep(6, 16, h) *
      (1 - smoothstep(190, 330, h)) *
      smoothstep(1500, 2100, Math.hypot(x + 300, z + 1500)),
    special: (x, z, h, n, dist, t) => {
      const crater =
        1 - smoothstep(300, 470, Math.hypot(x + 300, z + 1500) + n(x / 130, z / 130) * 150)
      const gorge =
        smoothstep(0.53, 0.57, t) *
        (1 - smoothstep(0.77, 0.8, t)) *
        (1 - smoothstep(26, 58, dist + n(x / 90, z / 90) * 26)) *
        smoothstep(3, 9, h)
      return Math.max(crater, gorge)
    },
    sun: { azimuth: 1.1, elevation: 0.15 },
    palette: {
      ground: [0x231c30, 0x443848, 0x7a5a5c, 0xc07a5c],
      forest: [0x152f38, 0x1f5a50, 0x4a8c5c, 0xb0bc62],
      rock: [0x1f1829, 0x47303f, 0x8c4a44, 0xe08650],
      shore: [0x1c1828, 0x3a3142, 0x6c5a64, 0xa88c84],
      special: [0x9a1d14, 0xe6431b, 0xff8a24, 0xffcf5e],
      trees: [0x1f5c4c, 0x33784f, 0x5b9354, 0x9aa850, 0x2a6a68],
      treeShadow: 0x13233a,
      sky: { zenith: 0x2a2846, upper: 0x57456a, horizon: 0xe5713e, away: 0x5c4a68, sun: 0xffcf86 },
      cloud: { light: 0xe88a5c, dark: 0x35304f },
      water: { deep: 0x101a33, shallow: 0x265a63, foam: 0xf0d8c8 },
      ink: 0x170f20,
      paper: 0xffe6cc,
    },
    look: {
      haze: 0.00019,
      strata: 0.3,
      streaks: 1,
      aurora: 0,
      storm: 1,
      mirror: 0.4,
      snowLine: 9999,
      tree: 0,
      treeSize: 22,
      clouds: 1.2,
      cloudBase: 560,
    },
    weather: 'embers',
    score: { root: 43, scale: [0, 1, 5, 7, 8], tempo: 96 },
  },
}

export const MAP_IDS = Object.keys(MAPS) as MapId[]
