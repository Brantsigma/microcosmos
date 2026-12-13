import * as THREE from 'three'

/**
 * Pedaços de shader compartilhados: ruído, vento, sombra de nuvens e
 * oclusão. Só apresentação.
 */

/** Uniforms globais da cena (atualizados a cada quadro pelo renderizador). */
export const sceneUniforms = {
  uTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(1, 0.3).normalize() },
  uWindStrength: { value: 0.35 },
  uCloudiness: { value: 0.2 },
  uCloudShift: { value: new THREE.Vector2(0, 0) },
  /** Raio (unidades) a partir da câmera em que detalhes pequenos somem. */
  uDetailFade: { value: new THREE.Vector2(60, 90) },
  /** Ponto que a câmera olha: copas entre a câmera e ele ficam vazadas. */
  uFocus: { value: new THREE.Vector3() },
  /** Raio do recorte (0 desliga). */
  uCut: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** Cor × intensidade do sol (para a luz que atravessa as folhas). */
  uSunLight: { value: new THREE.Color(1, 1, 1) }
}

export const NOISE_GLSL = /* glsl */ `
float mcHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float mcNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mcHash(i), mcHash(i + vec2(1.0, 0.0)), u.x), mix(mcHash(i + vec2(0.0, 1.0)), mcHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float mcFbm(vec2 p) {
  float s = 0.0; float a = 0.5;
  for (int k = 0; k < 4; k++) { s += a * mcNoise(p); p = p * 2.03 + vec2(17.1, 9.7); a *= 0.5; }
  return s;
}
`

export const CLOUD_GLSL = /* glsl */ `
uniform float uCloudiness;
uniform vec2 uCloudShift;
float mcCloudShadow(vec2 xz) {
  float c = mcFbm(xz * 0.018 + uCloudShift);
  float cover = smoothstep(0.62 - uCloudiness * 0.45, 0.82 - uCloudiness * 0.3, c);
  return 1.0 - cover * (0.38 + 0.3 * uCloudiness);
}
`

interface PatchOptions {
  /** Balanço com o vento (vegetação): usa o atributo aWind (0 na base, 1 no topo). */
  wind?: number
  /** Some com a distância da câmera (grama, flores). */
  fade?: boolean
  /** Oclusão de ambiente por vértice (atributo aAO). */
  vertexAO?: boolean
  /** Sombra de nuvens na luz do sol. */
  clouds?: boolean
  /** Luz atravessando as folhas (contraluz) e um pouco de difusão interna. */
  foliage?: boolean
  /** Vaza o que fica entre a câmera e o ponto olhado (copas de perto). */
  cutaway?: boolean
}

/**
 * Injeta vento, sombra de nuvens e oclusão num MeshStandardMaterial, mantendo
 * a iluminação física, as sombras e a névoa do three.js.
 */
export function patchMaterial(material: THREE.MeshStandardMaterial, opts: PatchOptions = {}): THREE.MeshStandardMaterial {
  const clouds = opts.clouds ?? true
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sceneUniforms)
    shader.uniforms.uFlex = { value: opts.wind ?? 0 }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform vec2 uWindDir; uniform float uWindStrength; uniform float uFlex; uniform vec2 uDetailFade;
        varying vec3 vMcWorld;
        ${opts.wind ? 'attribute float aWind;' : ''}
        ${opts.vertexAO ? 'attribute float aAO; varying float vMcAO;' : ''}
        ${NOISE_GLSL}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 mcInst = instanceMatrix[3].xyz;
          float mcScale = length(instanceMatrix[0].xyz);
          vec2 mcAxis = instanceMatrix[0].xz / max(mcScale, 1e-4);
        #else
          vec3 mcInst = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float mcScale = 1.0;
          vec2 mcAxis = vec2(1.0, 0.0);
        #endif
        ${
          opts.wind
            ? `{
          float ph = dot(mcInst.xz, vec2(0.37, 0.61));
          float gust = mcNoise(mcInst.xz * 0.045 - uWindDir * uTime * 0.35);
          float sway = sin(uTime * 1.6 + ph) * 0.55 + sin(uTime * 2.9 + ph * 1.7) * 0.25;
          float w = aWind * aWind * uFlex * uWindStrength * (0.45 + gust);
          // Direção do vento no espaço do objeto (a instância só gira em torno de y).
          float c = mcAxis.x; float s = -mcAxis.y;
          vec2 d = vec2(uWindDir.x * c - uWindDir.y * s, uWindDir.x * s + uWindDir.y * c);
          transformed.xz += d * w * (0.6 + sway * 0.5) / max(mcScale, 0.3);
          transformed.y -= w * w * 0.15;
        }`
            : ''
        }
        ${
          opts.fade
            ? `{
          float camD = distance(mcInst.xz, cameraPosition.xz);
          transformed *= 1.0 - smoothstep(uDetailFade.x, uDetailFade.y, camD);
        }`
            : ''
        }
        ${opts.vertexAO ? 'vMcAO = aAO;' : ''}`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 mcW = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mcW = instanceMatrix * mcW;
          #endif
          vMcWorld = (modelMatrix * mcW).xyz;
        }`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMcWorld;
        uniform vec3 uFocus; uniform float uCut; uniform vec3 uSunDir; uniform vec3 uSunLight;
        ${opts.vertexAO ? 'varying float vMcAO;' : ''}
        ${NOISE_GLSL}
        ${CLOUD_GLSL}`
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        ${
          opts.cutaway
            ? `if (uCut > 0.0) {
          vec3 ab = uFocus - cameraPosition;
          float tt = dot(vMcWorld - cameraPosition, ab) / max(dot(ab, ab), 1e-4);
          if (tt > 0.0 && tt < 0.99) {
            float d = length(vMcWorld - (cameraPosition + ab * tt));
            float k = smoothstep(uCut, uCut * 0.8, d) * smoothstep(0.99, 0.93, tt);
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (k > ign) discard;
          }
        }`
            : ''
        }`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float mcCloud = ${clouds ? 'mcCloudShadow(vMcWorld.xz)' : '1.0'};
        reflectedLight.directDiffuse *= mcCloud; reflectedLight.directSpecular *= mcCloud;
        ${opts.vertexAO ? 'reflectedLight.indirectDiffuse *= vMcAO; reflectedLight.directDiffuse *= mix(1.0, vMcAO, 0.35);' : ''}
        ${
          opts.foliage
            ? `{
          vec3 mcV = normalize(cameraPosition - vMcWorld);
          float back = pow(clamp(dot(mcV, -normalize(uSunDir)), 0.0, 1.0), 3.0);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunLight * (back * 0.22 + 0.05) * mcCloud;
        }`
            : ''
        }`
      )
  }
  // Chave de cache distinta por combinação de opções (o three reaproveita programas).
  material.customProgramCacheKey = () =>
    `mc:${opts.wind ?? 0}:${opts.fade ? 1 : 0}:${opts.vertexAO ? 1 : 0}:${clouds ? 1 : 0}:${opts.foliage ? 1 : 0}:${opts.cutaway ? 1 : 0}`
  return material
}
