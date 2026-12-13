import * as THREE from 'three'
import { NOISE_GLSL, sceneUniforms } from './shaders.ts'

/**
 * Céu, mar de névoa sob o diorama e a paleta de luz ao longo do dia.
 * A paleta é toda derivada da altura do sol (e das nuvens e da chuva), para
 * que céu, névoa, luz e água mudem juntos e sem saltos.
 */

export interface Palette {
  zenith: THREE.Color
  horizon: THREE.Color
  /** Abaixo do horizonte: o mar de névoa em volta do jardim. */
  abyss: THREE.Color
  sun: THREE.Color
  sunIntensity: number
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiIntensity: number
  fog: THREE.Color
  /** 0 de dia, 1 à noite. */
  night: number
  exposure: number
}

interface Key {
  e: number
  zenith: number
  horizon: number
  sun: number
  sunI: number
  hemiSky: number
  hemiGround: number
  hemiI: number
  night: number
  exposure: number
}

/** Pontos de controle pela elevação do sol (seno do ângulo). */
const KEYS: Key[] = [
  // Noite de lua: azul e legível (o criador precisa ver o jardim também à noite).
  { e: -0.4, zenith: 0x0b1430, horizon: 0x1d2a4a, sun: 0x9db4f0, sunI: 1.0, hemiSky: 0x3b5088, hemiGround: 0x10141c, hemiI: 0.95, night: 1, exposure: 1.55 },
  { e: -0.1, zenith: 0x1e2e5c, horizon: 0x56608a, sun: 0xa9a4d0, sunI: 0.75, hemiSky: 0x5d6fa6, hemiGround: 0x1c1c24, hemiI: 0.9, night: 0.75, exposure: 1.4 },
  // Nascer e pôr: luz rasante quente, sombras longas.
  { e: 0.02, zenith: 0x3d5e96, horizon: 0xe8a27a, sun: 0xffa863, sunI: 2.6, hemiSky: 0x8f9cd4, hemiGround: 0x3a3442, hemiI: 0.9, night: 0.15, exposure: 1.2 },
  { e: 0.16, zenith: 0x5082c2, horizon: 0xe8c9a2, sun: 0xffcf96, sunI: 3.0, hemiSky: 0xaac0de, hemiGround: 0x524a30, hemiI: 0.82, night: 0, exposure: 1.02 },
  { e: 0.42, zenith: 0x4a7fc2, horizon: 0xcbdce6, sun: 0xfff0d8, sunI: 3.1, hemiSky: 0xb4cde8, hemiGround: 0x4d5733, hemiI: 0.78, night: 0, exposure: 0.88 },
  { e: 1.0, zenith: 0x467cc0, horizon: 0xc6d9e6, sun: 0xfff5e8, sunI: 3.3, hemiSky: 0xb8d0ea, hemiGround: 0x4d5733, hemiI: 0.8, night: 0, exposure: 0.86 }
]

const tmpA = new THREE.Color()
const tmpB = new THREE.Color()
const mixHex = (out: THREE.Color, a: number, b: number, k: number) => out.copy(tmpA.setHex(a)).lerp(tmpB.setHex(b), k)

export function paletteFor(sunElevation: number, cloudiness: number, rain: number, out?: Palette): Palette {
  const p: Palette = out ?? {
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    abyss: new THREE.Color(),
    sun: new THREE.Color(),
    sunIntensity: 0,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 0,
    fog: new THREE.Color(),
    night: 0,
    exposure: 1
  }
  const e = THREE.MathUtils.clamp(sunElevation, KEYS[0]!.e, KEYS[KEYS.length - 1]!.e)
  let i = 0
  while (i < KEYS.length - 2 && e > KEYS[i + 1]!.e) i++
  const a = KEYS[i]!
  const b = KEYS[i + 1]!
  const k = THREE.MathUtils.smootherstep(e, a.e, b.e)
  mixHex(p.zenith, a.zenith, b.zenith, k)
  mixHex(p.horizon, a.horizon, b.horizon, k)
  mixHex(p.sun, a.sun, b.sun, k)
  mixHex(p.hemiSky, a.hemiSky, b.hemiSky, k)
  mixHex(p.hemiGround, a.hemiGround, b.hemiGround, k)
  p.sunIntensity = a.sunI + (b.sunI - a.sunI) * k
  p.hemiIntensity = a.hemiI + (b.hemiI - a.hemiI) * k
  p.night = a.night + (b.night - a.night) * k
  p.exposure = a.exposure + (b.exposure - a.exposure) * k

  // Nuvens e chuva: tudo fica mais cinza, a luz direta enfraquece e a difusa ganha peso.
  const overcast = THREE.MathUtils.clamp(cloudiness * 0.85 + rain * 0.5, 0, 1)
  const grey = tmpA.setHex(rain > 0.05 ? 0x6e7780 : 0x8e98a2).multiplyScalar(1 - p.night * 0.85)
  p.zenith.lerp(grey, overcast * 0.75)
  p.horizon.lerp(grey, overcast * 0.6)
  p.hemiSky.lerp(grey, overcast * 0.5)
  p.sunIntensity *= 1 - overcast * 0.7
  p.hemiIntensity *= 1 + overcast * 0.35 * (1 - p.night)

  // Névoa entre o horizonte e o alto do céu (no pôr do sol fica lilás, não laranja).
  p.fog.copy(p.horizon).lerp(p.zenith, 0.3)
  p.abyss.copy(p.fog).lerp(p.zenith, 0.25).multiplyScalar(0.82)
  return p
}

/**
 * Direção do sol pela fração do dia (0 = meia-noite). Nasce a leste (+x),
 * passa um pouco ao norte (−z) e se põe a oeste. À noite devolve a lua.
 */
export function sunDirection(dayFraction: number, out = new THREE.Vector3()): { dir: THREE.Vector3; elevation: number } {
  const ang = (dayFraction - 0.25) * Math.PI * 2 // 0 ao nascer, π ao pôr
  const elevation = Math.sin(ang) * 0.92
  if (elevation > -0.06) {
    out.set(Math.cos(ang) * 0.78, Math.max(0.06, elevation), -0.5).normalize()
  } else {
    // Lua: alta, vinda do lado oposto, fria.
    const m = ang - Math.PI
    out.set(-Math.cos(m) * 0.6, 0.55 + Math.sin(m) * 0.3, -0.45).normalize()
  }
  return { dir: out, elevation }
}

export interface SkyView {
  dome: THREE.Mesh
  mist: THREE.Mesh
  uniforms: {
    uZenith: { value: THREE.Color }
    uHorizon: { value: THREE.Color }
    uAbyss: { value: THREE.Color }
    uSunDir: { value: THREE.Vector3 }
    uSunColor: { value: THREE.Color }
    uNight: { value: number }
    uElevation: { value: number }
  }
  dispose(): void
}

export function buildSky(): SkyView {
  const uniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uAbyss: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uNight: { value: 0 },
    uElevation: { value: 0.5 }
  }
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(900, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { ...uniforms, uTime: sceneUniforms.uTime },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uAbyss; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform float uNight; uniform float uElevation; uniform float uTime;
        varying vec3 vDir;
        ${NOISE_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, d.y));
          c = mix(c, uAbyss, smoothstep(0.0, -0.35, d.y));
          // Brilho do sol (e halo largo no nascer/pôr).
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          float day = 1.0 - uNight;
          c += uSunColor * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.18 + pow(s, 3.0) * 0.08 * smoothstep(0.35, 0.0, abs(uElevation))) * day * step(-0.02, d.y);
          // Estrelas.
          if (uNight > 0.05 && d.y > 0.0) {
            vec2 g = vec2(atan(d.z, d.x) * 120.0, d.y * 160.0);
            vec2 cell = floor(g);
            float h = mcHash(cell);
            vec2 f = fract(g) - 0.5;
            float star = step(0.985, h) * smoothstep(0.22, 0.0, length(f)) * (0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 40.0));
            c += vec3(0.85, 0.9, 1.0) * star * uNight * smoothstep(0.0, 0.25, d.y) * 1.4;
            // Lua.
            float m = max(dot(d, normalize(uSunDir)), 0.0);
            c += vec3(0.75, 0.8, 0.95) * (smoothstep(0.9993, 0.9996, m) * 1.5 + pow(m, 60.0) * 0.08) * uNight;
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`
    })
  )
  dome.renderOrder = -10
  dome.frustumCulled = false

  // Mar de névoa: nuvens baixas e lentas sob o jardim.
  const mistUniforms = { ...uniforms, uTime: sceneUniforms.uTime, uWindDir: sceneUniforms.uWindDir }
  const mist = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400, 1, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: mistUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uAbyss; uniform vec3 uHorizon; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform float uNight; uniform float uTime; uniform vec2 uWindDir;
        varying vec3 vW;
        ${NOISE_GLSL}
        void main() {
          vec2 p = vW.xz * 0.010 + uWindDir * uTime * 0.004;
          float n = mcFbm(p) * 0.6 + mcFbm(p * 2.3 + 7.0) * 0.3 + mcNoise(p * 9.0 - uTime * 0.01) * 0.1;
          float puff = smoothstep(0.32, 0.7, n);
          // Topo das nuvens iluminado pelo sol, vales entre elas mais escuros.
          float top = smoothstep(0.45, 0.85, n);
          vec3 lit = mix(uHorizon, vec3(1.0), 0.35 * (1.0 - uNight)) + uSunColor * 0.3 * (1.0 - uNight) * max(uSunDir.y, 0.1);
          vec3 c = mix(uAbyss * 0.8, mix(uAbyss, lit, 0.65), puff);
          c = mix(c, lit, top * 0.6);
          float dist = length(vW.xz - cameraPosition.xz);
          float a = (0.55 + puff * 0.45) * smoothstep(1000.0, 300.0, dist);
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`
    })
  )
  mist.renderOrder = -5
  mist.frustumCulled = false

  return {
    dome,
    mist,
    uniforms,
    dispose() {
      dome.geometry.dispose()
      ;(dome.material as THREE.Material).dispose()
      mist.geometry.dispose()
      ;(mist.material as THREE.Material).dispose()
    }
  }
}
