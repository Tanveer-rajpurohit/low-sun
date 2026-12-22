import {
  type Camera,
  ColorManagement,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { FULLSCREEN_VERT } from './glsl'
import { U } from './uniforms'

// Colours are display values from palette to screen; no conversion anywhere.
ColorManagement.enabled = false

export interface Quality {
  name: 'High' | 'Medium' | 'Low'
  /** Target height of the picture in chunky pixels */
  lines: number
  /** Samples per pixel along each side */
  samples: number
  trees: number
  reflect: number
}
export const QUALITY: readonly Quality[] = [
  { name: 'High', lines: 400, samples: 2, trees: 1, reflect: 1 },
  { name: 'Medium', lines: 400, samples: 1, trees: 0.65, reflect: 1 },
  { name: 'Low', lines: 300, samples: 1, trees: 0.35, reflect: 0 },
]

/** Draws the scene small, averages it down to chunky pixels and lets CSS enlarge it crisply. */
export class Pipeline {
  readonly renderer: WebGLRenderer
  readonly canvas: HTMLCanvasElement
  width = 1
  height = 1
  /** Screen pixels per chunky pixel */
  scale = 1
  quality: Quality = QUALITY[0]
  private readonly target = new WebGLRenderTarget(1, 1, {
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  })
  private readonly quad: Mesh
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  readonly post = {
    uMap: { value: this.target.texture },
    uSize: { value: new Vector2() },
    /** 0 clear, 1 fully covered in ink: a dithered wipe */
    uCover: { value: 1 },
    uInk: { value: new Vector3() },
    uHurt: { value: 0 },
    uRush: { value: 0 },
    uTime: U.uTime,
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    })
    this.renderer.outputColorSpace = LinearSRGBColorSpace
    this.renderer.autoClear = false
    this.quad = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: this.post,
        depthTest: false,
        depthWrite: false,
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uMap; uniform vec2 uSize; uniform vec3 uInk;
        uniform float uCover, uHurt, uRush, uTime;
        float bayer8(ivec2 p) {
          int m = 0;
          for (int i = 0; i < 3; i++) {
            int x = (p.x >> i) & 1, y = (p.y >> i) & 1;
            m |= ((x ^ y) << (5 - 2 * i)) | (y << (4 - 2 * i));
          }
          return (float(m) + .5) / 64.;
        }
        void main() {
          vec2 uv = (floor(vUv * uSize) + .5) / uSize;
          vec3 c = texture2D(uMap, uv).rgb;
          vec2 q = (uv - .5) * vec2(uSize.x / uSize.y, 1.);
          float t = bayer8(ivec2(gl_FragCoord.xy));
          float r = length(q);
          // Rushing air: pale streaks at the rim, thrown on in dots.
          float a = floor(atan(q.y, q.x) * 26.);
          float streak = fract(sin(a * 91.7) * 437.5);
          float run = fract(streak * 7. - uTime * (2.2 + streak));
          float on = step(.72, streak) * smoothstep(.42, .8, r) * smoothstep(0., .3, run) * smoothstep(1., .5, run);
          c = mix(c, c * .4 + .62, step(t, on * uRush * .55));
          c = mix(c, vec3(.82, .1, .14), step(t, uHurt * smoothstep(.25, .85, r)) * .8);
          c = mix(c, uInk, step(t, uCover * (1. + .6 * r)) * step(.001, uCover));
          gl_FragColor = vec4(c, 1.);
        }`,
      }),
    )
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }

  resize() {
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(window.innerWidth * dpr)
    const h = Math.round(window.innerHeight * dpr)
    // Whole-number scaling keeps every chunky pixel the same size.
    this.scale = Math.max(1, Math.round(Math.min(h, w * 1.15) / this.quality.lines))
    this.width = Math.ceil(w / this.scale)
    this.height = Math.ceil(h / this.scale)
    this.renderer.setSize(this.width, this.height, false)
    this.canvas.style.width = `${(this.width * this.scale) / dpr}px`
    this.canvas.style.height = `${(this.height * this.scale) / dpr}px`
    const s = this.quality.samples
    this.target.setSize(this.width * s, this.height * s)
    this.post.uSize.value.set(this.width, this.height)
    U.uGrain.value = s
    U.uReflect.value = this.quality.reflect
  }

  render(scene: Scene, camera: Camera) {
    this.renderer.setRenderTarget(this.target)
    this.renderer.clear()
    this.renderer.render(scene, camera)
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.scene, this.camera)
  }
}
