import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import type { Quality } from './atmosphere.ts'

/**
 * Pós-processamento: oclusão de ambiente em tela (só na qualidade alta),
 * brilho suave (sol na água, vaga-lumes), tom ACES e um acabamento final de
 * maquete: foco seletivo leve nas bordas de cima e de baixo, vinheta e
 * correção de cor contida.
 */

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTilt: { value: 0.6 },
    uVignette: { value: 0.28 },
    uWarm: { value: 0.0 },
    uNight: { value: 0.0 },
    uSaturation: { value: 0.96 },
    uContrast: { value: 1.04 }
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uResolution; uniform float uTilt; uniform float uVignette;
    uniform float uWarm; uniform float uNight; uniform float uSaturation; uniform float uContrast;
    varying vec2 vUv;
    void main() {
      // Foco seletivo: nítido no meio, levemente desfocado no alto e embaixo.
      float band = smoothstep(0.18, 0.5, abs(vUv.y - 0.52)) * uTilt;
      vec2 px = 1.0 / uResolution;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (band > 0.01) {
        vec3 acc = c; float w = 1.0;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.39996;
          float r = sqrt(float(i) + 0.5) * band * 2.2;
          vec2 o = vec2(cos(a), sin(a)) * r * px;
          acc += texture2D(tDiffuse, vUv + o).rgb; w += 1.0;
        }
        c = acc / w;
      }
      // Cor: contraste suave em torno do meio-tom, saturação contida e um toque de temperatura.
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSaturation);
      c = (c - 0.5) * uContrast + 0.5;
      c *= vec3(1.0 + uWarm * 0.03, 1.0, 1.0 - uWarm * 0.03);
      // Noite: luar frio (o olho perde cor no escuro).
      float nl = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, mix(vec3(nl), c, 0.55) * vec3(0.82, 0.95, 1.22), uNight * 0.75);
      // Vinheta.
      vec2 q = vUv - 0.5;
      float v = 1.0 - dot(q, q) * uVignette * 2.2;
      c *= v;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`
}

export interface Post {
  composer: EffectComposer
  finish: ShaderPass
  bloom: UnrealBloomPass | null
  gtao: GTAOPass | null
  setSize(w: number, h: number, pixelRatio: number): void
  dispose(): void
}

export function buildPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quality: Quality, hideFromAO: () => THREE.Object3D[]): Post {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2())
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: quality === 'baixa' ? 0 : 4
  })
  const composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))

  let gtao: GTAOPass | null = null
  if (quality === 'alta') {
    gtao = new GTAOPass(scene, camera, size.x, size.y)
    gtao.blendIntensity = 0.75
    gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.6, thickness: 1.5, scale: 1.0, samples: 12 })
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 })
    // Céu, névoa e água não devem receber oclusão.
    const pass = gtao as unknown as { _overrideVisibility(): void; _restoreVisibility(): void }
    const over = pass._overrideVisibility.bind(pass)
    const restore = pass._restoreVisibility.bind(pass)
    let hidden: THREE.Object3D[] = []
    pass._overrideVisibility = () => {
      over()
      hidden = hideFromAO().filter((o) => o.visible)
      for (const o of hidden) o.visible = false
    }
    pass._restoreVisibility = () => {
      for (const o of hidden) o.visible = true
      hidden = []
      restore()
    }
    composer.addPass(gtao)
  }

  let bloom: UnrealBloomPass | null = null
  if (quality !== 'baixa') {
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.55, 0.92)
    composer.addPass(bloom)
  }
  composer.addPass(new OutputPass())
  const finish = new ShaderPass(FinishShader)
  if (quality === 'baixa') finish.uniforms.uTilt!.value = 0
  composer.addPass(finish)

  return {
    composer,
    finish,
    bloom,
    gtao,
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio)
      composer.setSize(w, h)
      finish.uniforms.uResolution!.value.set(w * pixelRatio, h * pixelRatio)
    },
    dispose() {
      composer.dispose()
      gtao?.dispose()
      bloom?.dispose()
    }
  }
}
