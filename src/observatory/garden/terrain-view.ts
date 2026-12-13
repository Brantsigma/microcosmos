import * as THREE from 'three'
import { isSeen } from '../../cognition/seen.ts'
import { idx, SIZE, type Terrain } from '../../world/terrain.ts'
import { EXT, ei, fieldOf, HEIGHT_SCALE, MARGIN, sampleField, type Field } from './space.ts'
import { CLOUD_GLSL, NOISE_GLSL, sceneUniforms } from './shaders.ts'

/**
 * Chão do diorama: malha suave (bicúbica) com material pintado por shader a
 * partir de campos do terreno (copa, umidade, trilha, rocha, margem, alagado)
 * e oclusão de ambiente calculada no relevo. Embaixo, o recorte de terra com
 * camadas de solo.
 */

/** Vértices por célula. */
const RES = 2
const BASE_Y = -7

export interface TerrainView {
  mesh: THREE.Mesh
  skirt: THREE.Mesh
  /** Atualiza o mapa mental (null = tudo visível). */
  setSeen(seen: readonly number[] | null): void
  heightTexture: THREE.DataTexture
  dispose(): void
}

export function buildTerrainView(t: Terrain): TerrainView {
  const f = fieldOf(t)
  const n = (EXT - 1) * RES + 1
  const pos = new Float32Array(n * n * 3)
  const ao = new Float32Array(n * n)
  const keep = new Uint8Array(n * n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = i / RES - MARGIN
      const y = j / RES - MARGIN
      const k = j * n + i
      const h = sampleField(f.height, x, y)
      pos[k * 3] = x
      pos[k * 3 + 1] = h * HEIGHT_SCALE
      pos[k * 3 + 2] = y
      keep[k] = sampleField(f.island, x, y) > 0.5 ? 1 : 0
    }
  }
  // Oclusão de ambiente: quanto do céu o relevo esconde (horizonte em 8 direções).
  const hAt = (x: number, y: number) => bilinear(f.height, x, y) * HEIGHT_SCALE
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const x = pos[k * 3]!
      const y = pos[k * 3 + 2]!
      const h0 = pos[k * 3 + 1]!
      let occ = 0
      for (let a = 0; a < 8; a++) {
        const dx = Math.cos((a * Math.PI) / 4)
        const dy = Math.sin((a * Math.PI) / 4)
        let worst = 0
        for (const r of [1.5, 3.5, 7]) worst = Math.max(worst, (hAt(x + dx * r, y + dy * r) - h0) / r)
        occ += Math.min(1, Math.max(0, worst) * 1.4)
      }
      const canopy = bilinear(f.canopy, x, y)
      ao[k] = Math.max(0.35, 1 - (occ / 8) * 0.85) * (1 - canopy * 0.28)
    }
  }
  const index: number[] = []
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i
      const b = a + 1
      const c = a + n
      const d = c + 1
      if (!(keep[a] && keep[b] && keep[c] && keep[d])) continue
      // Diagonal alternada para evitar padrão.
      if ((i + j) % 2) index.push(a, c, b, b, c, d)
      else index.push(a, c, d, a, d, b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('aAO', new THREE.BufferAttribute(ao, 1))
  geo.setIndex(index)
  geo.computeVertexNormals()
  geo.computeBoundingSphere()

  const tex1 = fieldTexture(f, (k) => [f.canopy[k]!, f.moisture[k]!, f.trail[k]!, f.rock[k]!])
  const tex2 = fieldTexture(f, (k) => [f.sand[k]!, f.marsh[k]!, 1, f.inside[k]!])
  // R: chão desenhado; G: superfície (chão ou água); B: copa; A: umidade.
  // Meia precisão: filtrável em qualquer WebGL2 (float32 linear depende de extensão).
  const half = THREE.DataUtils.toHalfFloat
  const hdata = new Uint16Array(EXT * EXT * 4)
  for (let k = 0; k < EXT * EXT; k++) {
    hdata[k * 4] = half(f.height[k]!)
    hdata[k * 4 + 1] = half(Math.max(f.height[k]!, f.water[k]!))
    hdata[k * 4 + 2] = half(f.canopy[k]!)
    hdata[k * 4 + 3] = half(f.moisture[k]!)
  }
  const heightTexture = new THREE.DataTexture(hdata, EXT, EXT, THREE.RGBAFormat, THREE.HalfFloatType)
  heightTexture.magFilter = THREE.LinearFilter
  heightTexture.minFilter = THREE.LinearFilter
  heightTexture.needsUpdate = true

  const material = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sceneUniforms)
    shader.uniforms.uField1 = { value: tex1 }
    shader.uniforms.uField2 = { value: tex2 }
    shader.uniforms.uExt = { value: EXT }
    shader.uniforms.uMargin = { value: MARGIN }
    shader.uniforms.uWaterY = { value: 0.25 * HEIGHT_SCALE }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aAO; varying float vAO; varying vec3 vW; varying vec3 vNW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAO = aAO; vW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNW = normalize(mat3(modelMatrix) * normal);`)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uField1; uniform sampler2D uField2; uniform float uExt; uniform float uMargin; uniform float uTime;
        varying float vAO; varying vec3 vW; varying vec3 vNW;
        ${NOISE_GLSL}
        ${CLOUD_GLSL}
        // Paleta pensada em sRGB (como numa pintura) e convertida para luz linear.
        vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
        vec3 mcAlbedo(out float wetness, out float unseen) {
          vec2 uv = (vW.xz + uMargin + 0.5) / uExt;
          vec4 f1 = texture2D(uField1, uv);
          vec4 f2 = texture2D(uField2, uv);
          float canopy = f1.r, moist = f1.g, trail = f1.b, rockF = f1.a;
          float sand = f2.r, marsh = f2.g;
          unseen = 1.0 - f2.b;
          float macro = mcFbm(vW.xz * 0.035);
          float meso = mcFbm(vW.xz * 0.19 + 3.1);
          float micro = mcNoise(vW.xz * 2.7);
          float alt = vW.y / ${HEIGHT_SCALE.toFixed(1)};
          // Campo: manchas de verde quente e verde fundo, capim seco no alto e no que é seco.
          vec3 sunlit = vec3(0.56, 0.68, 0.29);
          vec3 lush = vec3(0.37, 0.56, 0.21);
          vec3 deepG = vec3(0.30, 0.48, 0.19);
          vec3 straw = vec3(0.71, 0.66, 0.40);
          vec3 grass = mix(sunlit, lush, smoothstep(0.3, 0.7, macro));
          grass = mix(grass, deepG, smoothstep(0.55, 0.8, meso) * 0.45);
          float dryness = smoothstep(0.5, 0.85, alt + (0.45 - moist) * 0.45 + (meso - 0.5) * 0.25);
          grass = mix(grass, straw, dryness * 0.8);
          grass = mix(grass, vec3(0.33, 0.52, 0.25), smoothstep(0.6, 0.9, moist) * 0.45);
          // Chão de mata: musgo e folhas secas, mais escuro sob a copa.
          vec3 moss = vec3(0.25, 0.36, 0.17);
          vec3 litter = vec3(0.42, 0.33, 0.21);
          vec3 floorC = mix(moss, litter, smoothstep(0.35, 0.75, meso));
          vec3 col = mix(grass, floorC, smoothstep(0.35, 0.8, canopy));
          // Alagado: verde-oliva escuro com poças.
          vec3 bog = mix(vec3(0.31, 0.36, 0.20), vec3(0.24, 0.30, 0.17), meso);
          col = mix(col, bog, marsh * 0.9);
          // Margem: areia úmida perto da água, seca mais acima, com tufos.
          vec3 sandC = mix(vec3(0.72, 0.66, 0.50), vec3(0.58, 0.52, 0.39), micro);
          col = mix(col, sandC, sand * 0.75 * smoothstep(0.2, 0.6, meso + 0.2));
          // Trilha: terra batida com bordas gastas.
          // Trilha estreita e sinuosa: só o miolo do caminho é terra; em volta, capim pisado.
          float wob = (mcNoise(vW.xz * 0.9) - 0.5) * 0.35 + (micro - 0.5) * 0.1;
          float tr = smoothstep(0.7, 0.82, trail + wob * 0.5);
          col = mix(col, mix(col, vec3(0.62, 0.6, 0.38), 0.55), smoothstep(0.45, 0.7, trail + wob) * 0.6);
          col = mix(col, vec3(0.58, 0.48, 0.34), tr * 0.9);
          // Rocha: encostas íngremes sempre; no alto, afloramentos entre capim seco.
          float slope = 1.0 - clamp(vNW.y, 0.0, 1.0);
          float outcrop = rockF * smoothstep(0.5, 0.72, meso + micro * 0.15);
          float rock = max(smoothstep(0.3, 0.55, slope + (micro - 0.5) * 0.12), outcrop);
          col = mix(col, mix(col, straw, 0.6), rockF * (1.0 - rock) * 0.7);
          vec3 stone = mix(vec3(0.60, 0.57, 0.51), vec3(0.47, 0.44, 0.40), micro);
          stone = mix(stone, vec3(0.68, 0.63, 0.55), smoothstep(0.6, 0.9, meso) * 0.5);
          stone = mix(stone, vec3(0.40, 0.48, 0.25), smoothstep(0.75, 0.95, vNW.y) * smoothstep(0.4, 0.7, macro) * 0.55);
          col = mix(col, stone, rock);
          // Solo molhado na beira d'água.
          float wet = smoothstep(${(0.25 * HEIGHT_SCALE + 1.0).toFixed(2)}, ${(0.25 * HEIGHT_SCALE + 0.1).toFixed(2)}, vW.y) * (1.0 - rock * 0.5);
          col = mix(col, col * vec3(0.7, 0.72, 0.66), wet);
          wetness = wet;
          col *= 0.93 + micro * 0.14;
          return lin(col);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float mcWet; float mcUnseen;
        diffuseColor.rgb = mcAlbedo(mcWet, mcUnseen);`
      )
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, mcWet);`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float mcCloud = mcCloudShadow(vW.xz);
        reflectedLight.directDiffuse *= mcCloud; reflectedLight.directSpecular *= mcCloud;
        reflectedLight.indirectDiffuse *= vAO;
        reflectedLight.directDiffuse *= mix(1.0, vAO, 0.3);`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        // Mapa mental: o que o habitante nunca viu fica escuro e frio, como névoa.
        float mcLum = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(mcLum) * vec3(0.25, 0.3, 0.42), mcUnseen * 0.88);`
      )
  }
  material.customProgramCacheKey = () => 'mc-terrain'
  const mesh = new THREE.Mesh(geo, material)
  mesh.receiveShadow = true
  mesh.castShadow = true

  const skirt = buildSkirt(pos, keep, n)

  return {
    mesh,
    skirt,
    heightTexture,
    setSeen(seen) {
      const data = tex2.image.data as Uint8Array
      for (let ey = 0; ey < EXT; ey++) {
        for (let ex = 0; ex < EXT; ex++) {
          const x = ex - MARGIN
          const y = ey - MARGIN
          const inside = x >= 0 && y >= 0 && x < SIZE && y < SIZE
          data[ei(ex, ey) * 4 + 2] = !seen ? 255 : inside && isSeen(seen, idx(x, y)) ? 255 : 0
        }
      }
      tex2.needsUpdate = true
    },
    dispose() {
      geo.dispose()
      material.dispose()
      tex1.dispose()
      tex2.dispose()
      heightTexture.dispose()
      skirt.geometry.dispose()
      ;(skirt.material as THREE.Material).dispose()
    }
  }
}

function bilinear(grid: Float32Array, x: number, y: number): number {
  const gx = Math.max(0, Math.min(EXT - 1.001, x + MARGIN))
  const gy = Math.max(0, Math.min(EXT - 1.001, y + MARGIN))
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const fx = gx - x0
  const fy = gy - y0
  const a = grid[ei(x0, y0)]!
  const b = grid[ei(x0 + 1, y0)]!
  const c = grid[ei(x0, y0 + 1)]!
  const d = grid[ei(x0 + 1, y0 + 1)]!
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}

function fieldTexture(f: Field, at: (k: number) => [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(EXT * EXT * 4)
  for (let k = 0; k < EXT * EXT; k++) {
    const v = at(k)
    for (let c = 0; c < 4; c++) data[k * 4 + c] = Math.round(Math.max(0, Math.min(1, v[c]!)) * 255)
  }
  // Trilha: borra um pouco para virar caminho, não quadradinhos.
  const tex = new THREE.DataTexture(data, EXT, EXT, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  void f
  return tex
}

/** Paredes do recorte: da borda da ilha até a base, com camadas de solo. */
function buildSkirt(pos: Float32Array, keep: Uint8Array, n: number): THREE.Mesh {
  // Arestas de borda: lados de quadrados mantidos cujo vizinho não foi mantido.
  const quadKept = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < n - 1 && j < n - 1 && keep[j * n + i] && keep[j * n + i + 1] && keep[(j + 1) * n + i] && keep[(j + 1) * n + i + 1]
  const verts: number[] = []
  const depth: number[] = []
  const wall = (a: number, b: number) => {
    const ax = pos[a * 3]!
    const ay = pos[a * 3 + 1]!
    const az = pos[a * 3 + 2]!
    const bx = pos[b * 3]!
    const by = pos[b * 3 + 1]!
    const bz = pos[b * 3 + 2]!
    verts.push(ax, ay, az, bx, by, bz, bx, BASE_Y, bz, ax, ay, az, bx, BASE_Y, bz, ax, BASE_Y, az)
    depth.push(0, 0, by - BASE_Y, 0, by - BASE_Y, ay - BASE_Y)
  }
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      if (!quadKept(i, j)) continue
      const a = j * n + i
      if (!quadKept(i, j - 1)) wall(a + 1, a)
      if (!quadKept(i, j + 1)) wall(a + n, a + n + 1)
      if (!quadKept(i - 1, j)) wall(a, a + n)
      if (!quadKept(i + 1, j)) wall(a + n + 1, a + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1))
  geo.computeVertexNormals()
  const material = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aDepth; varying float vDepth; varying vec3 vSW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = aDepth; vSW = transformed;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vDepth; varying vec3 vSW;\n${NOISE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // Camadas: relva e raízes, terra escura, argila, pedra.
          float along = vSW.x + vSW.z;
          float wob = (mcFbm(vec2(along * 0.15, vSW.y * 0.3)) - 0.5) * 1.6;
          float y = vSW.y + wob;
          float top = smoothstep(0.0, 0.25, vDepth);
          vec3 soil = vec3(0.36, 0.26, 0.18);
          vec3 clay = vec3(0.58, 0.41, 0.27);
          vec3 stone = vec3(0.52, 0.49, 0.45);
          vec3 c = vec3(0.33, 0.45, 0.20);
          c = mix(c, soil, top);
          c = mix(c, clay, smoothstep(1.2, 2.2, vDepth + wob * 0.3) * (0.6 + 0.4 * mcNoise(vec2(along * 0.4, y))));
          c = mix(c, stone, smoothstep(${(BASE_Y + 5).toFixed(1)}, ${(BASE_Y + 3).toFixed(1)}, y));
          c *= 0.85 + 0.3 * mcNoise(vec2(along * 1.3, y * 2.0));
          // Pedrinhas incrustadas.
          float peb = step(0.86, mcNoise(vec2(along * 2.2, y * 2.6)));
          c = mix(c, vec3(0.66, 0.63, 0.58), peb * 0.6);
          diffuseColor.rgb = pow(c, vec3(2.2));
        }`
      )
  }
  const mesh = new THREE.Mesh(geo, material)
  mesh.receiveShadow = true
  return mesh
}
