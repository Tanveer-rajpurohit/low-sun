import {
  Box3 as Bounds,
  type Box3,
  type Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'
import { rng } from '../core/math'
import { COMMON, LAND, SHARED } from '../render/glsl'
import { U } from '../render/uniforms'
import { CHUNK, HEIGHT_GLSL } from './terrain'
import { CELL, HALF, heightAt, MASK, WORLD_SIZE, type WorldData } from './world'

export function makeSky() {
  const sky = new Mesh(
    new SphereGeometry(9000, 24, 16),
    new ShaderMaterial({
      uniforms: U,
      side: 1,
      depthWrite: false,
      depthTest: false,
      vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }`,
      fragmentShader: `${SHARED} varying vec3 vDir; void main() { gl_FragColor = vec4(skyPaint(normalize(vDir)), 1.); }`,
    }),
  )
  sky.frustumCulled = false
  sky.renderOrder = -10
  return sky
}

export function makeWater() {
  const g = new PlaneGeometry(60000, 60000, 40, 40).rotateX(-Math.PI / 2)
  const water = new Mesh(
    g,
    new ShaderMaterial({
      uniforms: U,
      vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vWorld = position + vec3(uCam.x, 0., uCam.z); gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.); }`.replace(
        'varying',
        'uniform vec3 uCam; varying',
      ),
      fragmentShader: /* glsl */ `
      ${SHARED}${LAND}${HEIGHT_GLSL}
      varying vec3 vWorld;
      uniform sampler2D uMask;
      uniform vec3 uDeep, uShallow, uFoam;
      uniform float uMirror, uReflect;
      void main() {
        vec3 v = vWorld - uCam;
        float dist = length(v);
        v /= dist;
        vec2 p = vWorld.xz;
        vec4 b = strokes(p, dist, dFdx(p), dFdy(p));
        float h = landHeight(p);
        float calm = 1. / (1. + dist * .0011);
        vec2 r1 = texture2D(uNoise, p * .0042 + uTime * .008).rg - .5;
        vec2 r2 = texture2D(uNoise, p * .017 - uTime * .013).gb - .5;
        vec3 n = normalize(vec3((r1 * .16 + r2 * .12) * calm + (b.rb - .5) * .075, 1.).xzy);
        vec3 r = reflect(v, n);
        r.y = abs(r.y) + .01;
        r = normalize(r);
        vec3 sky = skyPaint(r);
        // Walk the reflected ray over the height grid to mirror hills and cliffs.
        if (uReflect > .5) {
          float t = 22.;
          for (int i = 0; i < 16; i++) {
            vec3 q = vWorld + r * t;
            float over = landHeight(q.xz) - q.y;
            if (over > 0.) {
              vec4 m = texture2D(uMask, (q.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)});
              float tone = .2 + m.g * .4 + (b.r - .5) * .4;
              vec3 land = mix(ramp(uRock, tone), mix(uTreeShadow, treeTint(q.xz, b.r), smoothstep(.2, .5, tone)), smoothstep(.3, .6, m.r));
              sky = mix(land, sky, smoothstep(1200., 3600., t));
              break;
            }
            t *= 1.36;
          }
        }
        float facing = 1. - max(dot(-v, vec3(0., 1., 0.)), 0.);
        float mirror = uMirror * mix(.3, 1.05, pow(facing, 2.5));
        vec3 body = mix(uDeep, uShallow, smoothstep(-26., -1., h + (b.r - .5) * 9.));
        body *= mix(.82, 1.12, b.r) * mix(.8, 1., cloudShade(p));
        vec3 c = mix(body, sky, clamp(mirror, 0., .93));
        // Shore: broken lines of foam rolling in.
        // Mirror-calm water only breaks right at the edge.
        float shore = smoothstep(uMirror > .78 ? -.9 : -7., -.1, h);
        float wave = sin(h * 1.5 - uTime * 1.1 + r1.x * 9.);
        c = mix(c, uFoam, step(.62, shore * (.55 + .45 * wave) + (b.r - .5) * .5) * step(.01, shore));
        // Sun glitter: single hard pixels, thickest under the sun.
        float cs = 1.5 * exp2(floor(log2(max(dist, 60.) / 150.)));
        vec2 cell = floor(p / vec2(cs));
        float rnd = hash12(cell);
        vec3 flatR = normalize(vec3(v.x, -v.y, v.z));
        float az = dot(normalize(flatR.xz), normalize(uSun.xz));
        float path = pow(max(az, 0.), 34.) * exp(-abs(flatR.y - uSun.y) * 2.6);
        float swell = smoothstep(.42, .62, texture2D(uNoise, p * vec2(.0016, .0038) + uTime * .003).r);
        float glint = step(1. - (path * .62 + .004) * (.25 + swell), hash12(cell + floor(uTime * 7. + rnd * 7.) * 1.7));
        c = mix(c, uSunCol, glint * smoothstep(6000., 2500., dist) * .95);
        c = applyHaze(c, vWorld, b.r);
        gl_FragColor = vec4(c, 1.);
      }`,
    }),
  )
  water.frustumCulled = false
  return water
}

export const quad = () => {
  const g = new InstancedBufferGeometry()
  const p = new PlaneGeometry(1, 1)
  g.setAttribute('position', p.getAttribute('position'))
  g.setAttribute('uv', p.getAttribute('uv'))
  g.setIndex(p.getIndex())
  return g
}

/** Billboards that face the camera but stand up from the ground. */
const STAND = /* glsl */ `
void stand(vec3 centre, float upright, out vec3 right, out vec3 up, out vec3 back) {
  back = normalize(uCam - centre);
  right = normalize(cross(vec3(0., 1., 0.), back) + vec3(1e-4, 0., 0.));
  up = normalize(mix(cross(back, right), vec3(0., 1., 0.), upright));
}
`

export class Forest {
  readonly group = new Group()
  private cells: { mesh: Mesh; box: Box3; count: number }[] = []
  private readonly material = new ShaderMaterial({
    uniforms: { ...U, uKind: { value: 0 } },
    side: 2,
    vertexShader: /* glsl */ `
      ${COMMON}${LAND}${STAND}
      uniform sampler2D uMask;
      uniform float uKind;
      attribute vec4 aTree; attribute vec4 aRand;
      varying vec2 vUv; varying vec3 vWorld, vRight, vUp, vBack, vTint; varying float vShade, vNear;
      void main() {
        float size = aTree.w;
        vec3 base = aTree.xyz;
        vec3 right, up, back;
        stand(base + vec3(0., size * .5, 0.), uKind < .5 ? .15 : .7, right, up, back);
        float sway = sin(uTime * 1.3 + base.x * .02 + aRand.x * 6.) * .025 * (position.y + .5);
        vec3 w = base + right * ((position.x * (aRand.y > .5 ? 1. : -1.)) + sway) * size + up * (position.y + .46) * size;
        vWorld = w; vRight = right * (aRand.y > .5 ? 1. : -1.); vUp = up; vBack = back;
        vUv = vec2((uv.x + (uKind < .5 ? step(.5, aRand.x) : uKind + 1.)) * .25, uv.y);
        vTint = treeTint(base.xz, aRand.z) * (.9 + aRand.w * .2);
        vShade = texture2D(uMask, (base.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)}).g * cloudShade(base.xz);
        vNear = distance(base, uCam);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${SHARED}
      uniform sampler2D uTreeMap; uniform vec3 uTreeShadow;
      varying vec2 vUv; varying vec3 vWorld, vRight, vUp, vBack, vTint; varying float vShade, vNear;
      void main() {
        vec4 t = texture2D(uTreeMap, vUv);
        if (t.a < .5 || smoothstep(12., 60., vNear) < bayer()) discard;
        vec2 e = t.rg * 2. - 1.;
        vec3 n = normalize(vRight * e.x + vUp * e.y + vBack * .55);
        float tone = smoothstep(-.35, .8, dot(n, uSun)) * (.25 + .75 * vShade) + (t.b - .55) * .5 + e.y * .16;
        vec3 c = mix(uTreeShadow, vTint * .74, smoothstep(.02, .26, tone));
        c = mix(c, vTint, smoothstep(.3, .46, tone));
        c = mix(c, vTint * .72 + uSunCol * .36, smoothstep(.72, .92, tone));
        if (t.b < .05) c = uTreeShadow * .8;
        gl_FragColor = vec4(applyHaze(c, vWorld, t.b), 1.);
      }`,
  })

  load(w: WorldData) {
    for (const c of this.cells) {
      c.mesh.geometry.dispose()
      this.group.remove(c.mesh)
    }
    this.cells = []
    const { look } = w.def
    this.material.uniforms.uKind.value = look.tree
    const rand = rng(w.def.seed + 5)
    const spacing = look.treeSize * 0.68
    const n = Math.floor(CHUNK / spacing)
    const chunks = Math.round(WORLD_SIZE / CHUNK)
    for (let cj = 0; cj < chunks; cj++) {
      for (let ci = 0; ci < chunks; ci++) {
        const trees: number[][] = []
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            const x = ci * CHUNK - HALF + (i + rand()) * spacing
            const z = cj * CHUNK - HALF + (j + rand()) * spacing
            const m =
              Math.floor(((z + HALF) / WORLD_SIZE) * MASK) * MASK +
              Math.floor(((x + HALF) / WORLD_SIZE) * MASK)
            const density = w.mask[m * 4] / 255
            const r = rand()
            // A few loners outside the woods soften the edge.
            if (r > density * 1.15 && r < 0.996) continue
            const y = heightAt(w.height, x, z)
            if (y < 4 || (density < 0.05 && (w.mask[m * 4 + 3] > 20 || y > 420))) continue
            const gx =
              (heightAt(w.height, x + CELL, z) - heightAt(w.height, x - CELL, z)) / (2 * CELL)
            const gz =
              (heightAt(w.height, x, z + CELL) - heightAt(w.height, x, z - CELL)) / (2 * CELL)
            if (gx * gx + gz * gz > 1.6) continue
            trees.push([x, y - 1, z, look.treeSize * (0.62 + rand() * 0.75)])
          }
        }
        if (!trees.length) continue
        // Shuffled, so drawing only the first part thins the wood evenly.
        for (let i = trees.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1))
          const t = trees[i]
          trees[i] = trees[j]
          trees[j] = t
        }
        const g = quad()
        g.setAttribute('aTree', new InstancedBufferAttribute(new Float32Array(trees.flat()), 4))
        g.setAttribute(
          'aRand',
          new InstancedBufferAttribute(
            Uint8Array.from({ length: trees.length * 4 }, () => rand() * 255),
            4,
            true,
          ),
        )
        const mesh = new Mesh(g, this.material)
        mesh.frustumCulled = false
        const box = new Bounds()
        for (const t of trees) {
          box.expandByPoint(new Vector3(t[0], t[1], t[2]))
        }
        box.expandByScalar(look.treeSize)
        this.group.add(mesh)
        this.cells.push({ mesh, box, count: trees.length })
      }
    }
  }

  get total() {
    return this.cells.reduce((s, c) => s + c.count, 0)
  }

  update(frustum: Frustum, cam: Vector3, density: number) {
    for (const { mesh, box, count } of this.cells) {
      const d = box.distanceToPoint(cam)
      mesh.visible = d < 5200 && frustum.intersectsBox(box)
      if (!mesh.visible) continue
      const keep = d < 900 ? 1 : d < 2000 ? 0.75 : d < 3400 ? 0.45 : 0.22
      ;(mesh.geometry as InstancedBufferGeometry).instanceCount = Math.ceil(count * keep * density)
    }
  }
}

export class Clouds {
  readonly mesh: Mesh
  constructor() {
    this.mesh = new Mesh(
      quad(),
      new ShaderMaterial({
        uniforms: U,
        vertexShader: /* glsl */ `
        ${COMMON}
        attribute vec4 aPuff; attribute vec4 aRand;
        varying vec2 vUv; varying vec3 vWorld, vRight, vUp, vBack; varying float vNear, vSeed, vLow;
        void main() {
          vec3 c = aPuff.xyz + vec3(uTime * 3., 0., uTime * 1.2);
          c.xz = mod(c.xz + 6500., 13000.) - 6500.;
          vBack = normalize(uCam - c);
          vRight = normalize(cross(vec3(0., 1., 0.), vBack) + vec3(1e-4, 0., 0.));
          vUp = cross(vBack, vRight);
          vWorld = c + (vRight * position.x + vUp * position.y * .82) * aPuff.w * 2.;
          vUv = uv * 2. - 1.; vSeed = aRand.x; vLow = aRand.y;
          vNear = distance(c, uCam) / aPuff.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
        }`,
        fragmentShader: /* glsl */ `
        ${SHARED}
        varying vec2 vUv; varying vec3 vWorld, vRight, vUp, vBack; varying float vNear, vSeed, vLow;
        void main() {
          vec4 k = texture2D(uNoise, vUv * .19 + vSeed * 7.);
          vec4 b = texture2D(uBrush, vUv * .3 + vSeed * 3.);
          float r = length(vUv) + (k.g - .5) * .75 + (b.r - .5) * .16;
          float body = smoothstep(.98, .5, r);
          // Fades as you fly into it, in dots rather than glass.
          float a = body * smoothstep(.5, 2.2, vNear) * 1.25;
          if (a <= bayer()) discard;
          float z = sqrt(max(0., 1. - dot(vUv, vUv)));
          vec3 n = normalize(vRight * vUv.x + vUp * vUv.y + vBack * z * .7 + (vec3(b.r, b.b, k.r) - .5) * .7);
          float lit = dot(n, uSun) * .6 + n.y * .3 + vLow * .35 + (b.r - .5) * .22;
          vec3 c = mix(uCloudDark, mix(uCloudDark, uCloudLight, .55), smoothstep(-.12, .12, lit));
          c = mix(c, uCloudLight, smoothstep(.2, .42, lit));
          c = mix(c, uSunCol, smoothstep(.72, .95, lit) * .7);
          c = mix(c, vec3(.88, .85, 1.), uFlash * .6);
          gl_FragColor = vec4(applyHaze(c, vWorld, b.r), 1.);
        }`,
      }),
    )
    this.mesh.frustumCulled = false
  }

  load(w: WorldData) {
    const rand = rng(w.def.seed + 9)
    const { clouds, cloudBase } = w.def.look
    const puffs: number[] = []
    const extra: number[] = []
    const groups = Math.round(46 * clouds)
    for (let c = 0; c < groups; c++) {
      const x = (rand() - 0.5) * 13000
      const z = (rand() - 0.5) * 13000
      const y = cloudBase + rand() * 420
      const size = 60 + rand() * 90
      const count = 9 + Math.floor(rand() * 10)
      const lean = rand() * Math.PI
      for (let i = 0; i < count; i++) {
        const u = (rand() + rand() - 1) * size * 3.4
        const v = (rand() - 0.5) * size * 1.6
        const high = rand() * rand() * (1 - Math.abs(u) / (size * 3.6))
        const r = size * (0.55 + rand() * 0.65) * (1 - (Math.abs(u) / (size * 3.4)) * 0.45)
        puffs.push(
          x + Math.cos(lean) * u - Math.sin(lean) * v,
          y + high * size * 2.4,
          z + Math.sin(lean) * u + Math.cos(lean) * v,
          r,
        )
        extra.push(rand(), high, 0, 0)
      }
    }
    this.mesh.geometry.dispose()
    const g = quad()
    g.setAttribute('aPuff', new InstancedBufferAttribute(new Float32Array(puffs), 4))
    g.setAttribute('aRand', new InstancedBufferAttribute(new Float32Array(extra), 4))
    this.mesh.geometry = g
  }
}

/** Leaves, snow or embers in a box that travels with the camera. */
export class Weather {
  readonly mesh: Mesh
  private readonly own = {
    uFall: { value: new Vector3() },
    uColA: { value: new Vector3() },
    uColB: { value: new Vector3() },
    uDrift: { value: new Vector3() },
    uSize: { value: 1 },
  }
  constructor() {
    const g = quad()
    const rand = rng(3)
    g.setAttribute(
      'aSeed',
      new InstancedBufferAttribute(Float32Array.from({ length: 420 * 4 }, rand), 4),
    )
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: { ...U, ...this.own },
        side: 2,
        vertexShader: /* glsl */ `
        ${COMMON}
        attribute vec4 aSeed; uniform vec3 uFall, uDrift; uniform float uSize;
        varying float vMix, vFade;
        void main() {
          vec3 box = vec3(180.);
          vec3 p = aSeed.xyz * box + uFall * uTime * (.6 + aSeed.w) + vec3(sin(uTime * 1.4 + aSeed.w * 40.), 0., cos(uTime + aSeed.w * 30.)) * 3.;
          p = uCam + mod(p - uCam, box) - box * .5;
          vec3 back = normalize(uCam - p);
          // Smeared along the jet's motion, as the eye would see it.
          vec3 along = uDrift * .006 + vec3(0., .32, 0.);
          vec3 side = normalize(cross(along, back));
          float spin = .35 + .65 * abs(sin(uTime * 3. + aSeed.w * 50.));
          vec3 w = p + along * position.y * uSize + side * position.x * .34 * uSize * spin;
          vMix = aSeed.w; vFade = smoothstep(90., 50., distance(p, uCam)) * smoothstep(4., 14., distance(p, uCam));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }`,
        fragmentShader: /* glsl */ `
        ${SHARED} uniform vec3 uColA, uColB; varying float vMix, vFade;
        void main() { if (vFade <= bayer()) discard; gl_FragColor = vec4(mix(uColA, uColB, vMix), 1.); }`,
      }),
    )
    this.mesh.frustumCulled = false
  }
  load(w: WorldData) {
    const kind = w.def.weather
    this.mesh.visible = kind !== 'none'
    const { trees, special, water } = w.def.palette
    const col = (h: number, o: Vector3) =>
      o.set(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)
    if (kind === 'leaves') {
      this.own.uFall.value.set(6, -5, 3)
      col(trees[1], this.own.uColA.value)
      col(trees[3], this.own.uColB.value)
      this.own.uSize.value = 1.3
    } else if (kind === 'snow') {
      this.own.uFall.value.set(5, -9, 2)
      col(water.foam, this.own.uColA.value)
      col(0xffffff, this.own.uColB.value)
      this.own.uSize.value = 0.9
    } else {
      this.own.uFall.value.set(5, 6, 2)
      col(special[1], this.own.uColA.value)
      col(special[3], this.own.uColB.value)
      this.own.uSize.value = 1
    }
  }
  drift(v: Vector3) {
    this.own.uDrift.value.copy(v)
  }
}
