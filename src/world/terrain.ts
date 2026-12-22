import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DataTexture,
  FloatType,
  type Frustum,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
} from 'three'
import { rng } from '../core/math'
import { LAND, SHARED } from '../render/glsl'
import { U } from '../render/uniforms'
import { CELL, GRID, HALF, MASK, WORLD_SIZE, type WorldData } from './world'

const CHUNKS = 16
export const CHUNK = WORLD_SIZE / CHUNKS

/** Reads the height grid exactly as the physics does. */
export const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uHeight;
float cellHeight(ivec2 p) { return texelFetch(uHeight, clamp(p, ivec2(0), ivec2(${GRID - 1})), 0).r; }
float landHeight(vec2 xz) {
  vec2 g = (xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)};
  if (g.x < 0. || g.y < 0. || g.x > ${GRID}. || g.y > ${GRID}.) return -40.;
  ivec2 i = ivec2(floor(g));
  vec2 f = fract(g);
  return mix(mix(cellHeight(i), cellHeight(i + ivec2(1, 0)), f.x),
             mix(cellHeight(i + ivec2(0, 1)), cellHeight(i + ivec2(1, 1)), f.x), f.y);
}
`

const landFragment = (rock: boolean) => /* glsl */ `
${SHARED}${LAND}
varying vec3 vWorld;
${rock ? 'varying vec3 vNormal;' : 'uniform sampler2D uNormalMap, uMask;'}
void main() {
  float dist = length(vWorld - uCam);
  ${
    rock
      ? 'vec3 n = normalize(vNormal); vec4 mask = vec4(0., 1., .5, 0.);'
      : /* glsl */ `
  vec2 uv = (vWorld.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};
  vec2 e = texture2D(uNormalMap, uv + ${(0.5 / GRID).toFixed(8)}).rg * 2. - 1.;
  vec3 n = vec3(e.x, sqrt(max(.02, 1. - dot(e, e))), e.y);
  vec4 mask = texture2D(uMask, uv + ${(0.5 / MASK).toFixed(8)});`
  }
  vec4 b = paint(vWorld, n, dist);
  float j = b.r - .5;
  // Each stroke leans its own way, so light breaks up along brush marks.
  vec3 pn = normalize(n + (vec3(b.r, b.b, b.g) - .5) * vec3(.42, .3, .42));
  float h = vWorld.y;
  float shade = mask.g * cloudShade(vWorld.xz);
  float lit = smoothstep(-.12, .72, dot(pn, uSun)) * shade;
  float open = 1. - mask.b;
  float tone = .13 + lit * .66 + (open - .5) * .34 + j * .3 + (b.g - .5) * .1;

  float layer = texture2D(uNoise, vec2(h * .011 + j * .05, .3 + vWorld.x * .00006)).g - .5;
  float steep = 1. - n.y;
  vec3 c = ramp(uGround, tone + (texture2D(uNoise, vWorld.xz * .0009).g - .5) * .3);
  vec3 rock = ramp(uRock, tone + layer * 1.5 * uStrata + (b.b - .5) * .12);
  // Snow and salt settle on ledges.
  rock = mix(rock, ramp(uGround, tone), smoothstep(uSnowLine, uSnowLine + 260., h + j * 160.) * smoothstep(.5, .3, steep + j * .2));
  c = mix(c, rock, ${rock ? '1. - smoothstep(.72, .86, n.y + j * .3) * .8' : 'smoothstep(.19, .3, steep + j * .16)'});
  ${
    rock
      ? ''
      : /* glsl */ `
  float wood = smoothstep(.3, .55, mask.r + j * .3);
  vec3 leaf = mix(uTreeShadow, treeTint(vWorld.xz, b.r), smoothstep(.16, .5, tone));
  leaf = mix(leaf, leaf * 1.12 + uSunCol * .1, smoothstep(.62, .9, tone));
  c = mix(c, mix(ramp(uForest, tone * .8), leaf, smoothstep(300., 1200., dist)), wood);
  c = mix(c, ramp(uShore, tone + .14), 1. - smoothstep(3., 8., h + j * 7.));
  if (mask.a > .1) {
    vec2 flow = vWorld.xz * .004 + vec2(uTime * .006, -uTime * .009);
    float heat = texture2D(uNoise, flow + texture2D(uNoise, vWorld.xz * .0021).rg * .5).r;
    float crust = smoothstep(.36, .66, mask.a + j * .3);
    float glow = 1. - abs(heat - .5) * 3.4 + j * .25 + (mask.a - .7) * .3;
    c = mix(c, mix(uRock[0], ramp(uSpecial, glow), smoothstep(.1, .3, glow)), crust);
    c = mix(c, uSpecial[1], (1. - crust) * step(.5, smoothstep(.06, .4, mask.a) + j * .9) * .7);
  }`
  }
  // Shadows are never one flat colour: sky light from above, warm bounce from sunlit ground.
  float dim = 1. - smoothstep(.2, .5, tone);
  float big = texture2D(uNoise, vWorld.xz * .0013 + h * .002).b;
  vec3 fill = mix(uUpper, uHorizon, smoothstep(.35, .7, b.b * .6 + big * .4));
  float dab = smoothstep(.5, .74, b.r * .55 + big * .3 + n.y * .3 + layer * .5);
  c = mix(c, c * .8 + fill * .19, dab * dim);
  c *= 1. - .16 * dim * smoothstep(.55, .2, b.b * .7 + big * .3);
  c = applyHaze(c, vWorld, b.r);
  c = mix(c, c * 1.25 + vec3(.1, .09, .16), uFlash * .6);
  gl_FragColor = vec4(c, 1.);
}`

export const rockMaterial = () =>
  new ShaderMaterial({
    uniforms: U,
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vNormal;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz; vNormal = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: landFragment(true),
  })

/** A square of ground with a skirt hanging from its edge to hide joins between detail levels. */
function patch(seg: number) {
  const n = seg + 3
  const pos = new Float32Array(n * n * 3)
  const index: number[] = []
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3
      pos[k] = Math.min(Math.max(i - 1, 0), seg) / seg
      pos[k + 1] = i === 0 || j === 0 || i === n - 1 || j === n - 1 ? 1 : 0
      pos[k + 2] = Math.min(Math.max(j - 1, 0), seg) / seg
      if (i < n - 1 && j < n - 1) {
        const a = j * n + i
        index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

export class Terrain {
  readonly group = new Group()
  private readonly levels = [64, 32, 16, 8].map(patch)
  private readonly cells: { mesh: Mesh; box: Box3; centre: Vector3 }[] = []
  private textures: DataTexture[] = []

  constructor() {
    const material = new ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `
        ${HEIGHT_GLSL}
        varying vec3 vWorld;
        void main() {
          vec3 p = vec3(modelMatrix[3].x, 0., modelMatrix[3].z) + position * vec3(${CHUNK.toFixed(1)}, 0., ${CHUNK.toFixed(1)});
          p.y = cellHeight(ivec2(round((p.xz + ${HALF.toFixed(1)}) / ${CELL.toFixed(1)}))) - position.y * 45.;
          vWorld = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: landFragment(false),
    })
    for (let j = 0; j < CHUNKS; j++) {
      for (let i = 0; i < CHUNKS; i++) {
        const mesh = new Mesh(this.levels[0], material)
        mesh.position.set(i * CHUNK - HALF, 0, j * CHUNK - HALF)
        mesh.updateMatrixWorld()
        mesh.matrixAutoUpdate = false
        mesh.frustumCulled = false
        this.group.add(mesh)
        this.cells.push({ mesh, box: new Box3(), centre: new Vector3() })
      }
    }
  }

  load(w: WorldData) {
    for (const t of this.textures) t.dispose()
    const height = new DataTexture(w.height, GRID, GRID, RedFormat, FloatType)
    height.minFilter = height.magFilter = NearestFilter
    const normals = new DataTexture(w.normals, GRID, GRID, RGBAFormat)
    normals.magFilter = LinearFilter
    normals.minFilter = LinearMipmapLinearFilter
    normals.generateMipmaps = true
    const mask = new DataTexture(w.mask, MASK, MASK, RGBAFormat)
    mask.magFilter = mask.minFilter = LinearFilter
    this.textures = [height, normals, mask]
    for (const t of this.textures) t.needsUpdate = true
    U.uHeight.value = height
    U.uNormalMap.value = normals
    U.uMask.value = mask

    const per = GRID / CHUNKS
    this.cells.forEach(({ box, centre, mesh }, k) => {
      const i = k % CHUNKS
      const j = Math.floor(k / CHUNKS)
      let lo = Infinity
      let hi = -Infinity
      for (let y = j * per; y <= Math.min(GRID - 1, (j + 1) * per); y++) {
        for (let x = i * per; x <= Math.min(GRID - 1, (i + 1) * per); x++) {
          const h = w.height[y * GRID + x]
          if (h < lo) lo = h
          if (h > hi) hi = h
        }
      }
      box.min.set(mesh.position.x, lo - 5, mesh.position.z)
      box.max.set(mesh.position.x + CHUNK, hi + 5, mesh.position.z + CHUNK)
      box.getCenter(centre)
    })
  }

  update(frustum: Frustum, cam: Vector3) {
    for (const { mesh, box } of this.cells) {
      // Ground that is wholly under water is never seen.
      mesh.visible = box.max.y > 0 && frustum.intersectsBox(box)
      if (!mesh.visible) continue
      const d = box.distanceToPoint(cam)
      mesh.geometry = this.levels[d < 900 ? 0 : d < 2200 ? 1 : d < 4800 ? 2 : 3]
    }
  }
}

/** Displaced tubes around the same capsules the physics uses. */
export function archGeometry(w: WorldData) {
  const RADIAL = 16
  const pos: number[] = []
  const index: number[] = []
  const rand = rng(w.def.seed)
  const dir = new Vector3()
  const u = new Vector3()
  const v = new Vector3()
  for (const chain of w.arches) {
    const start = pos.length / 3
    const side = chain[chain.length - 1].b.clone().sub(chain[0].a).setY(0).normalize()
    const across = new Vector3(-side.z, 0, side.x)
    const last = chain[chain.length - 1]
    // Extra rings along a smooth curve through the capsule ends round off the bends.
    const ends = [...chain.map((c) => ({ p: c.a, r: c.ra })), { p: last.b, r: last.rb }]
    const curve = new CatmullRomCurve3(ends.map((e) => e.p))
    const rings = Array.from({ length: chain.length * 3 + 1 }, (_, i) => {
      const at = i / 3
      const k = Math.min(chain.length - 1, Math.floor(at))
      return {
        p: curve.getPoint(at / chain.length),
        r: ends[k].r + (ends[k + 1].r - ends[k].r) * (at - k),
      }
    })
    rings.forEach(({ p, r }, k) => {
      dir
        .subVectors(rings[Math.min(k + 1, rings.length - 1)].p, rings[Math.max(k - 1, 0)].p)
        .normalize()
      u.copy(across)
      v.crossVectors(dir, u).normalize()
      for (let i = 0; i < RADIAL; i++) {
        const a = (i / RADIAL) * Math.PI * 2
        const rr = r * (0.9 + rand() * 0.18)
        pos.push(
          p.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * rr,
          p.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * rr,
          p.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * rr,
        )
        if (k > 0) {
          const q = start + k * RADIAL + i
          const e = start + k * RADIAL + ((i + 1) % RADIAL)
          index.push(q - RADIAL, e - RADIAL, q, q, e - RADIAL, e)
        }
      }
    })
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}
