import { BackSide, ShaderMaterial, Vector3 } from 'three'
import { SHARED } from './glsl'
import { U } from './uniforms'

/** Painted objects: aircraft, buildings, gates. Vertex colour rgb, alpha is baked occlusion. */
export function solidMaterial(opts: { gloss?: number; stroke?: number } = {}) {
  return new ShaderMaterial({
    uniforms: {
      ...U,
      uGloss: { value: opts.gloss ?? 0 },
      uStroke: { value: opts.stroke ?? 0.05 },
      uFade: { value: 1 },
      uHit: { value: 0 },
      uLight: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 color;
      varying vec3 vWorld, vNormal, vLocal, vLocalN; varying vec4 vColour;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        vWorld = w.xyz; vNormal = mat3(modelMatrix) * normal; vLocal = position; vLocalN = normal; vColour = color;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${SHARED}
      uniform float uGloss, uStroke, uFade, uHit, uLight;
      varying vec3 vWorld, vNormal, vLocal, vLocalN; varying vec4 vColour;
      void main() {
        if (uFade <= bayer()) discard;
        vec3 n = normalize(vNormal);
        vec3 an = abs(vLocalN);
        vec2 q = an.y > an.x && an.y > an.z ? vLocal.xz : an.x > an.z ? vLocal.zy : vLocal.xy;
        vec4 b = texture2D(uBrush, q * uStroke);
        vec3 pn = normalize(n + (vec3(b.r, b.b, b.g) - .5) * .28);
        float lit = dot(pn, uSun);
        float key = smoothstep(-.08, .1, lit) * .55 + smoothstep(.34, .46, lit) * .45;
        key *= uLight * mix(.45, 1., vColour.a);
        vec3 cool = mix(uCloudDark, uUpper, .35 + .4 * n.y) * 1.05 + .06;
        vec3 warm = mix(vec3(1.), uSunCol, .55) * 1.14;
        vec3 c = vColour.rgb * mix(cool * mix(.62, 1., vColour.a), warm, key);
        c *= .95 + b.r * .1;
        vec3 v = normalize(vWorld - uCam);
        float glint = max(dot(reflect(v, pn), uSun), 0.);
        c += uSunCol * uGloss * (step(.965, glint) * .75 + smoothstep(.72, .95, glint) * .3) * uLight;
        c = mix(c, hazeColour(reflect(v, n)), uGloss * .3 * pow(1. - abs(dot(v, n)), 3.));
        c = mix(c, vec3(1., .95, .85), uHit);
        gl_FragColor = vec4(applyHaze(c, vWorld, b.r), 1.);
      }`,
  })
}

/** Dark contour one pixel wide, drawn from the inside of a slightly swollen copy. */
export const outlineMaterial = (ink: Vector3 = new Vector3()) =>
  new ShaderMaterial({
    uniforms: { ...U, uInkLine: { value: ink }, uTexel: { value: 0.0022 }, uFade: { value: 1 } },
    side: BackSide,
    vertexShader: /* glsl */ `
      uniform float uTexel;
      void main() {
        vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.);
        vec3 n = mat3(projectionMatrix) * mat3(viewMatrix) * mat3(modelMatrix) * normal;
        p.xy += normalize(n.xy + 1e-5) * uTexel * p.w;
        p.z += .0004 * p.w;
        gl_Position = p;
      }`,
    fragmentShader: `${SHARED} uniform vec3 uInkLine; uniform float uFade; void main() { if (uFade <= bayer()) discard; gl_FragColor = vec4(uInkLine, 1.); }`,
  })
