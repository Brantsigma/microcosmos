import * as THREE from 'three'
import type { Terrain } from '../../world/terrain.ts'
import { EXT, ei, fieldOf, HEIGHT_SCALE, MARGIN } from './space.ts'
import { NOISE_GLSL, sceneUniforms } from './shaders.ts'

/**
 * Água: superfície que acompanha o nível de cada trecho (o rio desce, a
 * cachoeira cai), com cor pela profundidade, transparência na beira, espuma,
 * ondulação na direção da correnteza, reflexo do céu e brilho do sol.
 */

const RES = 2

export interface WaterUniforms {
  uSunDir: { value: THREE.Vector3 }
  uSunColor: { value: THREE.Color }
  uSkyZenith: { value: THREE.Color }
  uSkyHorizon: { value: THREE.Color }
  uFogColor: { value: THREE.Color }
  uFogDensity: { value: number }
  uNight: { value: number }
}

export interface WaterView {
  mesh: THREE.Mesh
  falls: THREE.Mesh | null
  uniforms: WaterUniforms
  /** Pontos de queda (para respingos e névoa). */
  fallPoints: THREE.Vector3[]
  dispose(): void
}

export function buildWaterView(t: Terrain, heightTexture: THREE.DataTexture): WaterView {
  const f = fieldOf(t)
  // Nível suavizado por célula: média dos níveis das células de água vizinhas.
  const level = new Float32Array(EXT * EXT)
  const has = new Uint8Array(EXT * EXT)
  for (let ey = 0; ey < EXT; ey++) {
    for (let ex = 0; ex < EXT; ex++) {
      let s = 0
      let w = 0
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = ex + dx
          const y = ey + dy
          if (x < 0 || y < 0 || x >= EXT || y >= EXT) continue
          const v = f.water[ei(x, y)]!
          if (v <= 0) continue
          const k = 1 / (1 + dx * dx + dy * dy)
          s += v * k
          w += k
        }
      }
      if (w > 0) {
        level[ei(ex, ey)] = s / w
        has[ei(ex, ey)] = f.water[ei(ex, ey)]! > 0 || Math.abs(ex - MARGIN - (ex - MARGIN)) === 0 ? 1 : 0
      }
    }
  }
  const near = (ex: number, ey: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = ex + dx
      const y = ey + dy
      if (x >= 0 && y >= 0 && x < EXT && y < EXT && f.water[ei(x, y)]! > 0) return true
    }
    return false
  }
  const n = (EXT - 1) * RES + 1
  const pos = new Float32Array(n * n * 3)
  const flow = new Float32Array(n * n * 2)
  const vIndex = new Int32Array(n * n).fill(-1)
  const positions: number[] = []
  const flows: number[] = []
  let count = 0
  const vertex = (i: number, j: number) => {
    const k = j * n + i
    if (vIndex[k]! >= 0) return vIndex[k]!
    const x = i / RES - MARGIN
    const y = j / RES - MARGIN
    const ex = Math.max(0, Math.min(EXT - 1, Math.round(x + MARGIN)))
    const ey = Math.max(0, Math.min(EXT - 1, Math.round(y + MARGIN)))
    const lv = level[ei(ex, ey)]! || 0.25
    positions.push(x, lv * HEIGHT_SCALE, y)
    const cx = Math.max(0, Math.min(t.size - 1, Math.round(x)))
    const cy = Math.max(0, Math.min(t.size - 1, Math.round(y)))
    const ci = cy * t.size + cx
    flows.push(t.flow[ci * 2]!, t.flow[ci * 2 + 1]!)
    vIndex[k] = count
    return count++
  }
  const index: number[] = []
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const ex = Math.round(i / RES)
      const ey = Math.round(j / RES)
      if (!near(ex, ey) || f.island[ei(Math.min(EXT - 1, ex), Math.min(EXT - 1, ey))]! < 0.5) continue
      const a = vertex(i, j)
      const b = vertex(i + 1, j)
      const c = vertex(i, j + 1)
      const d = vertex(i + 1, j + 1)
      index.push(a, c, b, b, c, d)
    }
  }
  void pos
  void flow
  void has
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flows, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()

  const uniforms: WaterUniforms = {
    uSunDir: { value: new THREE.Vector3(0.3, 0.8, 0.2) },
    uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
    uSkyZenith: { value: new THREE.Color(0.35, 0.55, 0.8) },
    uSkyHorizon: { value: new THREE.Color(0.75, 0.82, 0.88) },
    uFogColor: { value: new THREE.Color(0.75, 0.82, 0.88) },
    uFogDensity: { value: 0.004 },
    uNight: { value: 0 }
  }
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...sceneUniforms,
      ...uniforms,
      uHeight: { value: heightTexture },
      uExt: { value: EXT },
      uMargin: { value: MARGIN },
      uScale: { value: HEIGHT_SCALE }
    },
    vertexShader: /* glsl */ `
      attribute vec2 aFlow;
      varying vec3 vW; varying vec2 vFlow; varying vec3 vN;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vFlow = aFlow; vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec2 uWindDir; uniform float uWindStrength;
      uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyZenith; uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor; uniform float uFogDensity; uniform float uNight;
      uniform sampler2D uHeight; uniform float uExt; uniform float uMargin; uniform float uScale;
      varying vec3 vW; varying vec2 vFlow; varying vec3 vN;
      ${NOISE_GLSL}
      float waves(vec2 p, vec2 flowDir, float speed) {
        vec2 drift = flowDir * uTime * speed + uWindDir * uTime * 0.08 * uWindStrength;
        return mcNoise(p * 1.3 - drift) * 0.6 + mcNoise(p * 3.1 - drift * 1.7 + 4.0) * 0.3 + mcNoise(p * 7.0 - drift * 2.3) * 0.1;
      }
      void main() {
        vec2 uv = (vW.xz + uMargin + 0.5) / uExt;
        float bed = texture2D(uHeight, uv).r * uScale;
        float depth = max(0.0, vW.y - bed);
        float flowing = length(vFlow);
        vec2 fd = flowing > 0.01 ? vFlow / flowing : vec2(0.0);
        float speed = 0.6 + flowing * 1.6;
        // Normal perturbada pela ondulação.
        float e = 0.15;
        float h0 = waves(vW.xz, fd, speed);
        float hx = waves(vW.xz + vec2(e, 0.0), fd, speed);
        float hz = waves(vW.xz + vec2(0.0, e), fd, speed);
        float rough = 0.1 + flowing * 0.3 + uWindStrength * 0.12;
        vec3 n = normalize(vec3((h0 - hx) / e * rough, 1.0, (h0 - hz) / e * rough));
        // Corredeira: onde a superfície inclina (a cachoeira e trechos rápidos).
        float steep = 1.0 - clamp(vN.y, 0.0, 1.0);
        vec3 V = normalize(cameraPosition - vW);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 R = reflect(-V, n);
        vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, R.y));
        // Cor pela profundidade: verde-água raso, azul petróleo fundo.
        vec3 shallow = pow(vec3(0.36, 0.60, 0.52), vec3(2.2));
        vec3 deep = pow(vec3(0.07, 0.27, 0.33), vec3(2.2));
        vec3 body = mix(shallow, deep, 1.0 - exp(-depth * 0.9));
        body *= mix(1.0, 0.25, uNight);
        vec3 col = mix(body, sky, fres * 0.85);
        float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 220.0) * 1.4 + pow(max(dot(R, normalize(uSunDir)), 0.0), 24.0) * 0.06;
        col += uSunColor * spec * (1.0 - uNight * 0.7);
        // Espuma na beira e na corredeira.
        float foamN = mcNoise(vW.xz * 2.4 - fd * uTime * speed * 1.4 + uTime * 0.05);
        float shore = smoothstep(0.35, 0.0, depth) * smoothstep(0.35, 0.75, foamN);
        float rapids = smoothstep(0.08, 0.35, steep) * (0.55 + 0.45 * foamN);
        float foam = max(shore * 0.55, rapids);
        col = mix(col, vec3(0.8, 0.86, 0.86) * mix(1.0, 0.25, uNight), foam);
        float alpha = clamp(smoothstep(0.0, 0.45, depth) * 0.75 + fres * 0.25 + foam * 0.5, 0.0, 0.94);
        // Névoa (mesma da cena).
        float dist = length(cameraPosition - vW);
        float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`
  })
  material.toneMapped = true
  const mesh = new THREE.Mesh(geo, material)
  mesh.renderOrder = 2

  // Cachoeira: lâminas verticais onde o nível cai de repente.
  const fallPoints: THREE.Vector3[] = []
  const fallVerts: number[] = []
  const fallUV: number[] = []
  for (let y = 0; y < t.size; y++) {
    for (let x = 0; x < t.size; x++) {
      const i = y * t.size + x
      const lv = t.waterLevel[i]!
      if (lv <= 0) continue
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= t.size || ny >= t.size) continue
        const lv2 = t.waterLevel[ny * t.size + nx]!
        if (lv2 <= 0 || lv - lv2 < 0.05) continue
        // Lâmina na fronteira entre as duas células, perpendicular ao fluxo.
        const mx = x + dx * 0.5
        const my = y + dy * 0.5
        const px = -dy * 0.6
        const py = dx * 0.6
        const top = lv * HEIGHT_SCALE
        const bottom = lv2 * HEIGHT_SCALE
        fallVerts.push(mx - px, top, my - py, mx + px, top, my + py, mx + px + dx * 0.35, bottom, my + py + dy * 0.35)
        fallVerts.push(mx - px, top, my - py, mx + px + dx * 0.35, bottom, my + py + dy * 0.35, mx - px + dx * 0.35, bottom, my - py + dy * 0.35)
        const hgt = top - bottom
        fallUV.push(0, 0, 1, 0, 1, hgt, 0, 0, 1, hgt, 0, hgt)
        fallPoints.push(new THREE.Vector3(mx + dx * 0.5, bottom, my + dy * 0.5))
      }
    }
  }
  let falls: THREE.Mesh | null = null
  if (fallVerts.length) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(fallVerts, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(fallUV, 2))
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...sceneUniforms, uNight: uniforms.uNight },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uNight; varying vec2 vUv;
        ${NOISE_GLSL}
        void main() {
          float streak = mcNoise(vec2(vUv.x * 9.0, vUv.y * 0.6 + uTime * 3.2));
          float s2 = mcNoise(vec2(vUv.x * 23.0 + 5.0, vUv.y * 1.4 + uTime * 4.5));
          float w = smoothstep(0.35, 0.8, streak * 0.7 + s2 * 0.5);
          vec3 c = mix(vec3(0.26, 0.45, 0.52), vec3(0.85, 0.9, 0.92), w) * mix(1.0, 0.3, uNight);
          float edge = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
          gl_FragColor = vec4(c, (0.55 + w * 0.4) * edge);
          #include <colorspace_fragment>
        }`
    })
    falls = new THREE.Mesh(g, m)
    falls.renderOrder = 3
  }

  return {
    mesh,
    falls,
    uniforms,
    fallPoints,
    dispose() {
      geo.dispose()
      material.dispose()
      if (falls) {
        falls.geometry.dispose()
        ;(falls.material as THREE.Material).dispose()
      }
    }
  }
}
