import * as THREE from 'three'
import { Rng } from '../../core/rng.ts'
import type { Terrain } from '../../world/terrain.ts'
import { EXT, fieldOf, HEIGHT_SCALE, MARGIN } from './space.ts'
import { SIZE } from '../../world/terrain.ts'

const SIZE_HALF = SIZE / 2 - 0.5
import { NOISE_GLSL, sceneUniforms } from './shaders.ts'

/**
 * Partículas do ambiente, todas animadas na placa de vídeo (nenhum laço por
 * quadro na CPU): pólen e poeira ao sol, vaga-lumes à noite, folhas caindo,
 * chuva, névoa nos vales ao amanhecer e respingos da cachoeira.
 * As partículas vivem numa caixa em volta do ponto que a câmera olha e se
 * repetem ao sair dela, então custam o mesmo em qualquer lugar do mapa.
 */

export type Quality = 'alta' | 'media' | 'baixa'

export interface AtmosphereUniforms {
  uCenter: { value: THREE.Vector3 }
  uBox: { value: number }
  uPixelRatio: { value: number }
  uViewH: { value: number }
  uDay: { value: number }
  uNight: { value: number }
  uSunColor: { value: THREE.Color }
  uRain: { value: number }
  uMistiness: { value: number }
  uFogColor: { value: THREE.Color }
  uFogDensity: { value: number }
  uAmbient: { value: THREE.Color }
}

export interface Atmosphere {
  group: THREE.Group
  uniforms: AtmosphereUniforms
  dispose(): void
}

const COMMON = /* glsl */ `
uniform float uTime; uniform vec2 uWindDir; uniform float uWindStrength;
uniform vec3 uCenter; uniform float uBox; uniform float uPixelRatio; uniform float uViewH;
uniform float uDay; uniform float uNight; uniform vec3 uSunColor; uniform float uRain; uniform float uMistiness;
uniform vec3 uFogColor; uniform float uFogDensity; uniform vec3 uAmbient;
uniform sampler2D uHeight; uniform float uExt; uniform float uMargin; uniform float uScale;
${NOISE_GLSL}
vec4 field(vec2 xz) { return texture2D(uHeight, (xz + uMargin + 0.5) / uExt); }
float groundY(vec2 xz) { return field(xz).g * uScale; }
/** Posição que se repete numa caixa em volta do centro. */
vec2 wrapXZ(vec2 base01, vec2 drift) {
  vec2 rel = fract(base01 + (drift - uCenter.xz) / uBox) - 0.5;
  return uCenter.xz + rel * uBox;
}
float fogF(vec3 w) { float d = length(cameraPosition - w); return 1.0 - exp(-uFogDensity * uFogDensity * d * d); }
float edgeFade(vec2 xz) { vec2 r = abs(xz - uCenter.xz) / (uBox * 0.5); return 1.0 - smoothstep(0.7, 1.0, max(r.x, r.y)); }
`

/** Só para vertex shaders (usa a matriz de projeção). */
const PX = /* glsl */ `
float pxSize(float worldSize, vec4 mv) { return worldSize * uViewH * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1) * uPixelRatio; }
`

function points(n: number, rng: Rng, extra?: (i: number, out: number[]) => void): THREE.BufferGeometry {
  const seed = new Float32Array(n * 4)
  const extras: number[] = []
  for (let i = 0; i < n; i++) {
    seed[i * 4] = rng.next()
    seed[i * 4 + 1] = rng.next()
    seed[i * 4 + 2] = rng.next()
    seed[i * 4 + 3] = rng.next()
    extra?.(i, extras)
  }
  const g = new THREE.BufferGeometry()
  // A posição real é calculada no shader; position só existe para o three.
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
  if (extras.length) g.setAttribute('aExtra', new THREE.Float32BufferAttribute(extras, 3))
  return g
}

export function buildAtmosphere(t: Terrain, heightTexture: THREE.Texture, fallPoints: THREE.Vector3[], quality: Quality): Atmosphere {
  const rng = Rng.fromSeed(t.seed, 'render:atmosphere')
  const q = quality === 'alta' ? 1 : quality === 'media' ? 0.6 : 0.3
  const uniforms: AtmosphereUniforms = {
    uCenter: { value: new THREE.Vector3() },
    uBox: { value: 80 },
    uPixelRatio: { value: 1 },
    uViewH: { value: 800 },
    uDay: { value: 1 },
    uNight: { value: 0 },
    uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
    uRain: { value: 0 },
    uMistiness: { value: 0 },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.004 },
    uAmbient: { value: new THREE.Color(0.6, 0.65, 0.7) }
  }
  const shared = {
    ...sceneUniforms,
    ...uniforms,
    uHeight: { value: heightTexture },
    uExt: { value: EXT },
    uMargin: { value: MARGIN },
    uScale: { value: HEIGHT_SCALE }
  }
  const group = new THREE.Group()
  const disposables: { dispose(): void }[] = []
  const add = (obj: THREE.Points | THREE.LineSegments, order: number) => {
    obj.frustumCulled = false
    obj.renderOrder = order
    group.add(obj)
    disposables.push(obj.geometry, obj.material as THREE.Material)
  }

  // Pólen e poeira: pontinhos quentes flutuando onde bate sol.
  add(
    new THREE.Points(
      points(Math.round(1100 * q), rng),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: shared,
        vertexShader: /* glsl */ `
          attribute vec4 aSeed; varying float vA; varying vec3 vW;
          ${COMMON}
          ${PX}
          void main() {
            vec2 drift = uWindDir * uTime * (0.25 + uWindStrength * 0.8) + vec2(sin(uTime * 0.3 + aSeed.z * 30.0), cos(uTime * 0.23 + aSeed.w * 30.0)) * 0.6;
            vec2 xz = wrapXZ(aSeed.xy, drift);
            float y = groundY(xz) + 0.4 + aSeed.z * 5.5 + sin(uTime * 0.5 + aSeed.w * 20.0) * 0.3;
            vec3 w = vec3(xz, y);
            vW = w;
            vec4 mv = viewMatrix * vec4(w, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = clamp(pxSize(0.07 + aSeed.w * 0.06, mv), 1.0, 6.0);
            float tw = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed.z * 2.0) + aSeed.x * 50.0);
            vA = uDay * (1.0 - uRain) * tw * edgeFade(xz) * 0.55;
          }`,
        fragmentShader: /* glsl */ `
          varying float vA; varying vec3 vW;
          uniform vec3 uSunColor; uniform vec3 uFogColor; uniform float uFogDensity;
          void main() {
            float r = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, r) * vA;
            float d = length(cameraPosition - vW);
            a *= exp(-uFogDensity * uFogDensity * d * d);
            gl_FragColor = vec4(uSunColor * vec3(1.0, 0.95, 0.8) * a, a);
            #include <colorspace_fragment>
          }`
      })
    ),
    20
  )

  // Vaga-lumes: à noite, perto do chão, mais onde é úmido e há mato.
  add(
    new THREE.Points(
      points(Math.round(420 * q), rng),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: shared,
        vertexShader: /* glsl */ `
          attribute vec4 aSeed; varying float vA;
          ${COMMON}
          ${PX}
          void main() {
            vec2 wander = vec2(mcNoise(vec2(uTime * 0.12, aSeed.z * 40.0)), mcNoise(vec2(aSeed.w * 40.0, uTime * 0.12))) * 3.0 - 1.5;
            vec2 xz = wrapXZ(aSeed.xy, wander);
            vec4 f = field(xz);
            float y = f.g * uScale + 0.25 + aSeed.z * 1.6 + sin(uTime * 0.7 + aSeed.w * 9.0) * 0.25;
            vec4 mv = viewMatrix * vec4(xz, y, 1.0);
            gl_Position = projectionMatrix * mv;
            float habitat = smoothstep(0.35, 0.75, f.a) * (0.4 + 0.6 * smoothstep(0.1, 0.5, f.b));
            float blink = pow(max(0.0, sin(uTime * (0.6 + aSeed.w) + aSeed.x * 80.0)), 6.0);
            vA = uNight * habitat * blink * edgeFade(xz) * (1.0 - uRain);
            gl_PointSize = clamp(pxSize(0.5, mv), 2.0, 18.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            float r = length(gl_PointCoord - 0.5);
            float core = smoothstep(0.12, 0.0, r);
            float glow = smoothstep(0.5, 0.0, r) * 0.35;
            float a = (core + glow) * vA;
            gl_FragColor = vec4(vec3(0.85, 1.0, 0.45) * a * 2.2, a);
            #include <colorspace_fragment>
          }`
      })
    ),
    21
  )

  // Folhas caindo das copas (giram enquanto descem).
  add(
    new THREE.Points(
      points(Math.round(320 * q), rng),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: shared,
        vertexShader: /* glsl */ `
          attribute vec4 aSeed; varying float vA; varying float vSpin; varying vec3 vCol;
          ${COMMON}
          ${PX}
          void main() {
            float period = 9.0 + aSeed.z * 8.0;
            float life = fract(uTime / period + aSeed.w);
            vec2 drift = uWindDir * (life * period) * (0.6 + uWindStrength * 1.6) + vec2(sin(life * 12.0 + aSeed.x * 20.0), cos(life * 9.0 + aSeed.y * 20.0)) * 0.5;
            vec2 home = wrapXZ(aSeed.xy, vec2(0.0));
            vec2 xz = home + drift;
            vec4 f = field(home);
            float top = f.g * uScale + 3.2 + aSeed.z * 1.2;
            float g = groundY(xz) + 0.05;
            float y = mix(top, g, life);
            vec4 mv = viewMatrix * vec4(xz, y, 1.0);
            gl_Position = projectionMatrix * mv;
            vSpin = sin(uTime * (2.0 + aSeed.z * 3.0) + aSeed.x * 30.0);
            gl_PointSize = clamp(pxSize(0.16, mv), 1.5, 14.0);
            vA = smoothstep(0.35, 0.65, f.b) * smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.9, life) * edgeFade(xz) * (1.0 - uNight * 0.85);
            vCol = mix(vec3(0.62, 0.5, 0.18), vec3(0.42, 0.52, 0.2), aSeed.w) * (uAmbient + uSunColor * 0.25 * uDay);
          }`,
        fragmentShader: /* glsl */ `
          varying float vA; varying float vSpin; varying vec3 vCol;
          void main() {
            vec2 p = gl_PointCoord - 0.5;
            p.x /= max(0.15, abs(vSpin));
            float leaf = smoothstep(0.5, 0.35, length(p * vec2(1.0, 1.8)));
            if (leaf * vA < 0.02) discard;
            gl_FragColor = vec4(vCol, leaf * vA);
            #include <colorspace_fragment>
          }`
      })
    ),
    22
  )

  // Chuva: riscos inclinados pelo vento.
  {
    const n = Math.round(5000 * q)
    const g = new THREE.BufferGeometry()
    const seed = new Float32Array(n * 2 * 4)
    const end = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) {
      const s = [rng.next(), rng.next(), rng.next(), rng.next()]
      for (let v = 0; v < 2; v++) {
        seed.set(s, (i * 2 + v) * 4)
        end[i * 2 + v] = v
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4))
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1))
    add(
      new THREE.LineSegments(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: shared,
          vertexShader: /* glsl */ `
            attribute vec4 aSeed; attribute float aEnd; varying float vA;
            ${COMMON}
            void main() {
              float fall = 26.0;
              float span = 30.0;
              vec2 xz = wrapXZ(aSeed.xy, vec2(0.0));
              float g = groundY(xz);
              float y = g + span - mod(uTime * fall + aSeed.z * span, span);
              vec2 slant = uWindDir * (0.15 + uWindStrength * 0.5);
              vec3 w = vec3(xz + slant * (y - g) * 0.15, y);
              w += vec3(slant, 1.0) * aEnd * 0.7;
              vec4 mv = viewMatrix * vec4(w, 1.0);
              gl_Position = projectionMatrix * mv;
              vA = step(aSeed.w, uRain) * edgeFade(xz) * 0.5;
            }`,
          fragmentShader: /* glsl */ `
            varying float vA; uniform vec3 uAmbient;
            void main() {
              if (vA < 0.01) discard;
              gl_FragColor = vec4(mix(vec3(0.75, 0.8, 0.88), uAmbient, 0.4), vA);
              #include <colorspace_fragment>
            }`
        })
      ),
      23
    )
  }

  // Névoa nos vales: lâminas horizontais em alturas baixas. Onde o chão é
  // mais alto que a lâmina ela some sozinha, então a névoa se acumula nos
  // fundos de vale, no lago e nos alagados, como ar frio ao amanhecer.
  {
    const f = fieldOf(t)
    let low = Infinity
    for (let k = 0; k < f.water.length; k++) if (f.water[k]! > 0 && f.inside[k]! > 0) low = Math.min(low, f.water[k]!)
    const base = (Number.isFinite(low) ? low : 0.25) * HEIGHT_SCALE
    const layers = quality === 'baixa' ? [0.7, 1.8] : [0.5, 1.2, 2.0, 2.9]
    const plane = new THREE.PlaneGeometry(EXT + 20, EXT + 20, 1, 1).rotateX(-Math.PI / 2).translate(SIZE_HALF, 0, SIZE_HALF)
    disposables.push(plane)
    layers.forEach((dy, li) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...shared, uLayer: { value: li }, uLift: { value: dy } },
        vertexShader: /* glsl */ `
          varying vec3 vW;
          void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
          uniform float uLayer; uniform float uLift;
          varying vec3 vW;
          ${COMMON}
          void main() {
            float ground = groundY(vW.xz);
            float above = vW.y - ground;
            if (above <= 0.0 || uMistiness < 0.01) discard;
            vec2 drift = uWindDir * uTime * (0.05 + uLayer * 0.02);
            float n = mcFbm(vW.xz * 0.05 + drift + uLayer * 7.3) * 0.65 + mcFbm(vW.xz * 0.16 - drift * 1.7 + 3.0) * 0.35;
            // Fiapos: bandas alongadas pelo vento, com buracos entre elas.
            float streak = mcNoise(vec2(dot(vW.xz, uWindDir) * 0.03, dot(vW.xz, vec2(-uWindDir.y, uWindDir.x)) * 0.12) + drift * 0.5);
            float body = smoothstep(0.48, 0.8, n) * (0.55 + 0.45 * streak);
            // Rente ao chão da lâmina; rala onde o vale é mais fundo que ela.
            float pool = smoothstep(0.0, 0.6, above) * (1.0 - smoothstep(0.8 + uLift * 0.4, 2.6 + uLift * 0.6, above));
            float dist = length(cameraPosition - vW);
            float a = uMistiness * body * pool * (0.2 - uLayer * 0.03) * smoothstep(4.0, 18.0, dist);
            vec3 lit = mix(uFogColor, vec3(0.92, 0.94, 0.96), 0.6) + uSunColor * 0.1 * uDay;
            gl_FragColor = vec4(lit, a);
            #include <colorspace_fragment>
          }`
      })
      const mesh = new THREE.Mesh(plane, mat)
      mesh.position.y = base + dy
      mesh.renderOrder = 24 + li
      mesh.frustumCulled = false
      group.add(mesh)
      disposables.push(mat)
    })
  }

  // Respingos e vapor da cachoeira.
  if (fallPoints.length) {
    const per = Math.round(70 * q) + 10
    const spots = fallPoints.slice(0, 24)
    const g = points(spots.length * per, rng, (i, out) => {
      const p = spots[Math.floor(i / per)]!
      out.push(p.x, p.y, p.z)
    })
    add(
      new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: shared,
          vertexShader: /* glsl */ `
            attribute vec4 aSeed; attribute vec3 aExtra; varying float vA;
            ${COMMON}
          ${PX}
            void main() {
              float life = fract(uTime * (0.35 + aSeed.z * 0.3) + aSeed.w);
              vec2 dir = normalize(aSeed.xy - 0.5 + 1e-3);
              vec3 w = aExtra + vec3(dir.x * life * 1.4, life * (1.2 + aSeed.z) - life * life * 0.6, dir.y * life * 1.4);
              w.xz += uWindDir * life * 0.8;
              vec4 mv = viewMatrix * vec4(w, 1.0);
              gl_Position = projectionMatrix * mv;
              gl_PointSize = clamp(pxSize(0.25 + life * 0.9, mv), 1.5, 60.0);
              vA = (1.0 - life) * 0.35;
            }`,
          fragmentShader: /* glsl */ `
            varying float vA; uniform vec3 uAmbient; uniform vec3 uSunColor; uniform float uDay;
            void main() {
              float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA;
              gl_FragColor = vec4(uAmbient * 1.1 + uSunColor * 0.3 * uDay, a);
              #include <colorspace_fragment>
            }`
        })
      ),
      25
    )
  }

  return {
    group,
    uniforms,
    dispose() {
      for (const d of disposables) d.dispose()
    }
  }
}
