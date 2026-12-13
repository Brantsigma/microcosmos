import * as THREE from 'three'
import type { AnimalView, BeingView, PlantView, Status } from '../../sim-host/protocol.ts'
import { Biome, getTerrain, idx, SIZE, type Terrain } from '../../world/terrain.ts'
import { Ambience } from './ambience.ts'
import { buildAtmosphere, type Atmosphere, type Quality } from './atmosphere.ts'
import { AnimalsLayer, BeingsLayer, standY } from './beings.ts'
import { CameraRig } from './camera-rig.ts'
import { buildFlora, type FloraView } from './flora.ts'
import { buildPlantsView, type PlantsView } from './plants-view.ts'
import { buildPost, type Post } from './post.ts'
import { sceneUniforms } from './shaders.ts'
import { buildSky, paletteFor, sunDirection, type Palette, type SkyView } from './sky.ts'
import { EXT, ei, fieldOf, MARGIN, sampleField, surfaceY, HEIGHT_SCALE } from './space.ts'
import { buildTerrainView, type TerrainView } from './terrain-view.ts'
import { buildWaterView, type WaterView } from './water-view.ts'

/**
 * O jardim como um diorama: chão esculpido, água viva, vegetação em camadas,
 * céu e luz que mudam com a hora, partículas e som ambiente, visto por uma
 * câmera em perspectiva de lente longa. Só desenha o que o estado diz;
 * nenhuma regra do universo mora aqui.
 */

export type { Quality }

export interface PickedCell {
  x: number
  y: number
  biome: Biome
  height: number
  plant?: PlantView
}

export interface RenderStats {
  fps: number
  calls: number
  triangles: number
  quality: Quality
}

const QUALITY_KEY = 'mc.quality'
const readQuality = (): Quality => {
  const q = localStorage.getItem(QUALITY_KEY)
  return q === 'media' || q === 'baixa' ? q : 'alta'
}

export class GardenRenderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly rig: CameraRig
  private readonly terrain: Terrain
  private readonly host: HTMLElement
  private readonly onPick: (cell: PickedCell | undefined) => void
  private readonly onSelectBeing: (id: string | null) => void
  private readonly plants: PlantView[]
  private readonly sun = new THREE.DirectionalLight(0xffffff, 3)
  private readonly hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a4a2a, 0.7)
  private readonly sky: SkyView
  private readonly ground: TerrainView
  private readonly water: WaterView
  private readonly plantsView: PlantsView
  private flora!: FloraView
  private atmosphere!: Atmosphere
  private post!: Post
  private readonly beings: BeingsLayer
  private readonly animals: AnimalsLayer
  private readonly selection: THREE.Mesh
  private readonly ambience = new Ambience()
  private readonly statsEl: HTMLDivElement
  private readonly resizeObserver: ResizeObserver
  private readonly keys = new Set<string>()
  private readonly palette: Palette
  private readonly shown: Palette
  private qualityLevel: Quality
  private status?: Status
  private following: string | null = null
  private focusedOnce = false
  private mindMapKey = ''
  private frame = 0
  private disposed = false
  private lastFrame = performance.now()
  private fpsTime = 0
  private fpsFrames = 0
  private fps = 0
  private windPhase = Math.random() * 100
  private readonly cleanup: (() => void)[] = []
  /** Chamado a cada ~0,5 s com quadros por segundo e custo de desenho. */
  onStats: ((s: RenderStats) => void) | null = null
  /** Para capturas de tela e ajuste da direção de arte: força hora e clima (só desenho). */
  readonly preview: { dayFraction: number | null; cloudiness: number | null; rain: number | null } = { dayFraction: null, cloudiness: null, rain: null }

  constructor(
    host: HTMLElement,
    seed: string,
    terrainVersion: number,
    plants: PlantView[],
    onPick: (cell: PickedCell | undefined) => void,
    onSelectBeing: (id: string | null) => void
  ) {
    this.host = host
    this.onPick = onPick
    this.onSelectBeing = onSelectBeing
    this.terrain = getTerrain(seed, terrainVersion)
    this.plants = plants.map((p) => ({ ...p }))
    this.qualityLevel = readQuality()

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false })
    // Tom neutro: preserva matiz e saturação da paleta (o ACES puxa os verdes para o amarelo).
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.info.autoReset = false
    host.appendChild(this.renderer.domElement)

    const t = this.terrain
    this.rig = new CameraRig(1, { min: -8, max: SIZE + 8 })
    this.rig.groundAt = (x, z) => surfaceY(t, x, z)
    this.rig.focus(SIZE / 2, surfaceY(t, SIZE / 2, SIZE / 2), SIZE / 2, true)
    this.rig.zoomTo(240)

    this.palette = paletteFor(0.5, 0, 0)
    this.shown = paletteFor(0.5, 0, 0)
    this.scene.fog = new THREE.FogExp2(this.palette.fog.getHex(), 0.003)

    // Luz.
    this.sun.castShadow = true
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun, this.sun.target, this.hemi)

    // Céu e névoa.
    this.sky = buildSky()
    this.sky.mist.position.y = -10
    this.scene.add(this.sky.dome, this.sky.mist)

    // Chão, água e plantas da simulação.
    this.ground = buildTerrainView(t)
    this.scene.add(this.ground.mesh, this.ground.skirt)
    this.water = buildWaterView(t, this.ground.heightTexture)
    this.scene.add(this.water.mesh)
    if (this.water.falls) this.scene.add(this.water.falls)
    this.plantsView = buildPlantsView(t, this.plants)
    this.scene.add(this.plantsView.group)

    this.beings = new BeingsLayer(host, t, (id) => this.onSelectBeing(id))
    this.scene.add(this.beings.group)
    this.animals = new AnimalsLayer(host, t)
    this.scene.add(this.animals.group)

    this.selection = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.9, depthTest: false, fog: false })
    )
    this.selection.visible = false
    this.selection.renderOrder = 30
    this.scene.add(this.selection)

    this.statsEl = document.createElement('div')
    this.statsEl.className = 'render-stats'
    host.appendChild(this.statsEl)

    this.buildQualityDependent()
    this.bindInput()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(host)
    this.resize()
    this.ambience.start()
    ;(window as unknown as { __mcGarden?: GardenRenderer }).__mcGarden = this
    this.loop()
  }

  /** Enquadra um ponto na hora (capturas de tela). */
  view(x: number, y: number, distance: number, yaw?: number, tilt?: number): void {
    this.following = null
    this.rig.focus(x, surfaceY(this.terrain, x, y), y)
    this.rig.zoomTo(distance)
    this.rig.snap(yaw, tilt)
  }

  /** Posições exibidas dos habitantes (para capturas). */
  beingsList(): { id: string; x: number; y: number }[] {
    return this.beings.ids.map((id) => {
      const p = this.beings.positionOf(id)!
      return { id, x: p.x, y: p.y }
    })
  }

  /** Pula as transições de luz e vento (capturas de tela). */
  settle(): void {
    this.applyEnvironment(0.016)
    const P = this.palette
    const S = this.shown
    for (const key of ['zenith', 'horizon', 'abyss', 'sun', 'hemiSky', 'hemiGround', 'fog'] as const) S[key].copy(P[key])
    S.sunIntensity = P.sunIntensity
    S.hemiIntensity = P.hemiIntensity
    S.night = P.night
    S.exposure = P.exposure
  }

  /** Pontos de interesse do jardim (para capturas e, no futuro, um tour). */
  get landmarks(): { kind: string; x: number; y: number }[] {
    return this.terrain.landmarks.map((l) => ({ kind: l.kind, x: l.x, y: l.y }))
  }

  // ───────────────────────── qualidade ─────────────────────────

  get quality(): Quality {
    return this.qualityLevel
  }

  get soundOn(): boolean {
    return this.ambience.on
  }

  toggleSound(): boolean {
    return this.ambience.toggle()
  }

  setQuality(q: Quality): void {
    if (q === this.qualityLevel) return
    this.qualityLevel = q
    localStorage.setItem(QUALITY_KEY, q)
    this.scene.remove(this.flora.group, this.atmosphere.group)
    this.flora.dispose()
    this.atmosphere.dispose()
    this.post.dispose()
    this.buildQualityDependent()
    this.resize()
  }

  private buildQualityDependent(): void {
    const q = this.qualityLevel
    this.flora = buildFlora(this.terrain, this.plantsView.occupied, q)
    this.scene.add(this.flora.group)
    this.atmosphere = buildAtmosphere(this.terrain, this.ground.heightTexture, this.water.fallPoints, q)
    this.scene.add(this.atmosphere.group)
    const size = q === 'alta' ? 4096 : q === 'media' ? 2048 : 1024
    this.sun.shadow.mapSize.set(size, size)
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    // PCF com raio: borda de sombra macia, mais larga quanto maior o mapa.
    this.sun.shadow.radius = q === 'alta' ? 3 : q === 'media' ? 2 : 1
    this.renderer.setPixelRatio(this.pixelRatio())
    this.post = buildPost(this.renderer, this.scene, this.rig.camera, q, () => {
      const list: THREE.Object3D[] = [this.sky.dome, this.sky.mist, this.water.mesh, this.selection]
      if (this.water.falls) list.push(this.water.falls)
      return list
    })
  }

  private pixelRatio(): number {
    const dpr = window.devicePixelRatio || 1
    return this.qualityLevel === 'alta' ? Math.min(dpr, 2) : this.qualityLevel === 'media' ? Math.min(dpr, 1.25) : 1
  }

  // ───────────────────────── dados da simulação ─────────────────────────

  setStatus(status: Status): void {
    this.status = status
  }

  setBeings(views: BeingView[]): void {
    this.beings.set(views)
    if (!this.focusedOnce && views.length && this.preview.dayFraction === null) {
      this.focusedOnce = true
      // Plano de abertura: do jardim inteiro até onde estão os habitantes.
      const alive = views.filter((v) => v.alive)
      const list = alive.length ? alive : views
      const a = list[0]!
      const b = list[1]
      const close = b && Math.hypot(a.x - b.x, a.y - b.y) < 30
      const x = close ? (a.x + b.x) / 2 : a.x
      const y = close ? (a.y + b.y) / 2 : a.y
      this.rig.focus(x, surfaceY(this.terrain, x, y), y)
      this.rig.zoomTo(close ? 70 : 60)
    }
  }

  setAnimals(views: AnimalView[]): void {
    this.animals.set(views)
  }

  /** Seleciona um habitante e passa a acompanhá-lo com a câmera. */
  follow(id: string | null): void {
    this.following = id
    this.beings.select(id)
    if (id && this.rig.zoomGoal > 50) this.rig.zoomTo(34)
  }

  /** Mostra só o que um habitante já viu (o resto fica escuro). null desliga. */
  setMindMap(seen: readonly number[] | null): void {
    const key = seen ? `${seen.length}:${seen[0] ?? ''}:${seen[seen.length - 1] ?? ''}:${seen.reduce((s, v) => (s + v) | 0, 0)}` : ''
    if (key === this.mindMapKey) return
    this.mindMapKey = key
    this.ground.setSeen(seen)
  }

  setFruits(fruits: number[]): void {
    fruits.forEach((f, i) => {
      const p = this.plants[i]
      if (p) p.fruits = f
    })
    this.plantsView.setFruits(fruits)
  }

  // ───────────────────────── câmera ─────────────────────────

  rotate(steps: number): void {
    this.rig.rotate(steps)
  }

  zoomBy(factor: number): void {
    this.rig.zoomBy(factor)
  }

  focus(x: number, y: number): void {
    this.rig.focus(x, surfaceY(this.terrain, x, y), y)
  }

  private resize(): void {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    const pr = this.pixelRatio()
    this.renderer.setPixelRatio(pr)
    this.renderer.setSize(w, h)
    this.post.setSize(w, h, pr)
    this.rig.setAspect(w / h)
    this.atmosphere.uniforms.uPixelRatio.value = pr
    this.atmosphere.uniforms.uViewH.value = h
  }

  private bindInput(): void {
    const el = this.renderer.domElement
    let mode: 'pan' | 'orbit' | null = null
    let moved = 0
    let last = { x: 0, y: 0 }
    el.addEventListener('contextmenu', (e) => e.preventDefault())
    el.addEventListener('pointerdown', (e) => {
      this.ambience.start()
      mode = e.button === 2 || e.button === 1 || e.shiftKey ? 'orbit' : 'pan'
      moved = 0
      last = { x: e.clientX, y: e.clientY }
      el.setPointerCapture(e.pointerId)
    })
    el.addEventListener('pointermove', (e) => {
      if (!mode) return
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      moved += Math.abs(dx) + Math.abs(dy)
      last = { x: e.clientX, y: e.clientY }
      if (mode === 'orbit') this.rig.orbit(-dx * 0.006, dy * 0.003)
      else {
        this.rig.pan(dx, dy, el.clientHeight)
        if (moved > 4) this.following = null
      }
    })
    el.addEventListener('pointerup', (e) => {
      const wasPan = mode === 'pan'
      mode = null
      if (wasPan && moved < 4) this.pick(e)
    })
    el.addEventListener('dblclick', (e) => {
      const hit = this.groundHit(e)
      if (hit) {
        this.following = null
        this.rig.focus(hit.x, hit.y, hit.z)
        this.rig.zoomBy(1.6)
      }
    })
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.rig.zoomBy(Math.exp(-e.deltaY * 0.0012))
      },
      { passive: false }
    )
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k)
        this.following = null
      }
    }
    const up = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase())
    const blur = () => this.keys.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    this.cleanup.push(() => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    })
  }

  private ray(e: { clientX: number; clientY: number }): THREE.Raycaster {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, this.rig.camera)
    return ray
  }

  /** Onde o raio toca o chão desenhado (marcha pelo relevo e refina por bisseção). */
  private groundHit(e: { clientX: number; clientY: number }): THREE.Vector3 | null {
    const r = this.ray(e).ray
    const f = fieldOf(this.terrain)
    const p = new THREE.Vector3()
    const above = (s: number) => {
      r.at(s, p)
      return p.y > sampleField(f.height, p.x, p.z) * HEIGHT_SCALE
    }
    const step = Math.max(0.4, this.rig.distance / 300)
    let prev = 0
    for (let s = step; s < 3000; s += step) {
      if (above(s)) {
        prev = s
        continue
      }
      r.at(s, p)
      const ex = Math.round(p.x + MARGIN)
      const ey = Math.round(p.z + MARGIN)
      if (ex < 0 || ey < 0 || ex >= EXT || ey >= EXT || f.island[ei(ex, ey)]! < 0.5) {
        if (p.y < -12) return null
        prev = s
        continue
      }
      let lo = prev
      let hi = s
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2
        if (above(mid)) lo = mid
        else hi = mid
      }
      return r.at(hi, new THREE.Vector3())
    }
    return null
  }

  private pick(e: PointerEvent): void {
    const being = this.beings.pick(this.ray(e))
    if (being) {
      this.onSelectBeing(being)
      return
    }
    const hit = this.groundHit(e)
    const x = hit ? Math.round(hit.x) : -1
    const y = hit ? Math.round(hit.z) : -1
    if (!hit || x < 0 || y < 0 || x >= SIZE || y >= SIZE) {
      this.selection.visible = false
      this.onPick(undefined)
      return
    }
    this.selection.position.set(x, standY(this.terrain, x, y) + 0.06, y)
    this.selection.visible = true
    const plant = this.plants.find((p) => p.x === x && p.y === y)
    this.onPick({ x, y, biome: this.terrain.biome[idx(x, y)]! as Biome, height: this.terrain.height[idx(x, y)]!, plant })
  }

  // ───────────────────────── luz, tempo e ambiente ─────────────────────────

  private applyEnvironment(dt: number): void {
    const st = this.status
    const pv = this.preview
    const f = pv.dayFraction ?? st?.time.dayFraction ?? 0.4
    const cloud = pv.cloudiness ?? st?.weather.cloudiness ?? 0.2
    const rain = pv.rain ?? (st?.weather.raining ? st.weather.rainIntensity : 0)
    const { dir, elevation } = sunDirection(f)
    paletteFor(elevation, cloud, rain, this.palette)
    // Transições suaves (a hora avança em saltos de status).
    const k = 1 - Math.exp(-dt * 2.5)
    const P = this.palette
    const S = this.shown
    for (const key of ['zenith', 'horizon', 'abyss', 'sun', 'hemiSky', 'hemiGround', 'fog'] as const) S[key].lerp(P[key], k)
    S.sunIntensity += (P.sunIntensity - S.sunIntensity) * k
    S.hemiIntensity += (P.hemiIntensity - S.hemiIntensity) * k
    S.night += (P.night - S.night) * k
    S.exposure += (P.exposure - S.exposure) * k

    // Vento de apresentação: mais forte com nuvens e chuva, com rajadas lentas.
    this.windPhase += dt
    const gust = 0.5 + 0.5 * Math.sin(this.windPhase * 0.11) * Math.sin(this.windPhase * 0.047 + 1.3)
    const windTarget = 0.22 + cloud * 0.25 + rain * 0.4 + gust * 0.2
    const W = sceneUniforms.uWindStrength
    W.value += (windTarget - W.value) * (1 - Math.exp(-dt * 0.5))
    const ang = 0.35 + Math.sin(this.windPhase * 0.013) * 0.6
    sceneUniforms.uWindDir.value.set(Math.cos(ang), Math.sin(ang))
    sceneUniforms.uCloudiness.value += (cloud - sceneUniforms.uCloudiness.value) * k
    sceneUniforms.uCloudShift.value.addScaledVector(sceneUniforms.uWindDir.value, dt * 0.012 * (0.5 + W.value))
    sceneUniforms.uTime.value += dt

    // Sol (ou lua) e sombras ajustadas ao que a câmera vê.
    const target = this.rig.target
    const ext = THREE.MathUtils.clamp(this.rig.distance * 0.62, 22, 125)
    const sc = this.sun.shadow.camera
    if (sc.right !== ext) {
      sc.left = -ext
      sc.right = ext
      sc.top = ext
      sc.bottom = -ext
      sc.near = 1
      sc.far = 420
      sc.updateProjectionMatrix()
    }
    const texel = (2 * ext) / this.sun.shadow.mapSize.x
    const basis = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.clone().negate(), new THREE.Vector3(0, 1, 0))
    const inv = basis.clone().invert()
    const p = target.clone().applyMatrix4(inv)
    p.x = Math.round(p.x / texel) * texel
    p.y = Math.round(p.y / texel) * texel
    p.applyMatrix4(basis)
    this.sun.target.position.copy(p)
    this.sun.position.copy(p).addScaledVector(dir, 200)
    this.sun.color.copy(S.sun)
    this.sun.intensity = S.sunIntensity
    this.hemi.color.copy(S.hemiSky)
    this.hemi.groundColor.copy(S.hemiGround)
    this.hemi.intensity = S.hemiIntensity
    this.renderer.toneMappingExposure = S.exposure
    sceneUniforms.uSunDir.value.copy(dir)
    sceneUniforms.uSunLight.value.copy(S.sun).multiplyScalar(S.sunIntensity * 0.32)
    // Recorte das copas entre a câmera e o que ela olha (só de perto).
    sceneUniforms.uFocus.value.copy(target)
    // Só ao acompanhar um habitante: aí o que importa é vê-lo, não a copa.
    const cut = this.following ? (1 - THREE.MathUtils.smoothstep(this.rig.distance, 45, 85)) * 3.2 : 0
    sceneUniforms.uCut.value += (cut - sceneUniforms.uCut.value) * k

    // Névoa proporcional ao zoom: perspectiva aérea sem apagar o jardim de longe.
    const fog = this.scene.fog as THREE.FogExp2
    fog.color.copy(S.fog)
    fog.density = (0.42 + rain * 0.35) / (this.rig.distance + 75)

    const su = this.sky.uniforms
    su.uZenith.value.copy(S.zenith)
    su.uHorizon.value.copy(S.horizon)
    su.uAbyss.value.copy(S.abyss)
    su.uSunDir.value.copy(dir)
    su.uSunColor.value.copy(S.sun)
    su.uNight.value = S.night
    su.uElevation.value = elevation
    this.sky.dome.position.copy(this.rig.camera.position)
    this.sky.mist.position.x = target.x
    this.sky.mist.position.z = target.z

    const wu = this.water.uniforms
    wu.uSunDir.value.copy(dir)
    wu.uSunColor.value.copy(S.sun).multiplyScalar(Math.min(1.4, S.sunIntensity / 2.2))
    wu.uSkyZenith.value.copy(S.zenith)
    wu.uSkyHorizon.value.copy(S.horizon)
    wu.uFogColor.value.copy(S.fog)
    wu.uFogDensity.value = fog.density
    wu.uNight.value = S.night

    const au = this.atmosphere.uniforms
    au.uCenter.value.copy(target)
    au.uBox.value = THREE.MathUtils.clamp(this.rig.distance * 1.1, 40, 150)
    au.uDay.value = Math.max(0, 1 - S.night * 1.3) * (1 - cloud * 0.6)
    au.uNight.value = S.night
    au.uSunColor.value.copy(S.sun)
    au.uRain.value = rain
    // Névoa nos vales: ao amanhecer, à noite e com chuva.
    const dawn = Math.exp(-(((f - 0.27) / 0.05) ** 2))
    au.uMistiness.value = Math.min(1, dawn * 0.85 + S.night * 0.4 + rain * 0.4 + cloud * 0.12)
    au.uFogColor.value.copy(S.fog)
    au.uFogDensity.value = fog.density
    au.uAmbient.value.copy(S.hemiSky).multiplyScalar(0.35 + S.hemiIntensity * 0.4)

    this.post.finish.uniforms.uWarm!.value = Math.max(0, 1 - Math.abs(elevation - 0.08) / 0.25) * (1 - cloud)
    this.post.finish.uniforms.uNight!.value = S.night

    // Som: perto de água corrente e da cachoeira, conforme o que a câmera olha.
    const near = Math.max(0, 1 - this.rig.distance / 140)
    this.ambience.update({
      wind: W.value,
      water: this.waterNear(target) * near,
      fall: this.fallNear(target) * near,
      day: Math.max(0, 1 - S.night * 1.5),
      night: S.night,
      rain,
      activity: st && st.speed === 0 ? 0.6 : 1
    })
  }

  private waterCache = { x: Infinity, z: Infinity, v: 0 }
  private waterNear(p: THREE.Vector3): number {
    const c = this.waterCache
    if (Math.abs(p.x - c.x) + Math.abs(p.z - c.z) < 2) return c.v
    const f = fieldOf(this.terrain)
    let best = 99
    for (let dy = -14; dy <= 14; dy += 2) {
      for (let dx = -14; dx <= 14; dx += 2) {
        const ex = Math.round(p.x + dx + MARGIN)
        const ey = Math.round(p.z + dy + MARGIN)
        if (ex < 0 || ey < 0 || ex >= EXT || ey >= EXT) continue
        if (f.water[ei(ex, ey)]! > 0) best = Math.min(best, Math.hypot(dx, dy))
      }
    }
    c.x = p.x
    c.z = p.z
    c.v = Math.max(0, 1 - best / 16)
    return c.v
  }

  private fallNear(p: THREE.Vector3): number {
    let best = Infinity
    for (const q of this.water.fallPoints) best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z))
    return Math.max(0, 1 - best / 26)
  }

  private loop = (): void => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const now = performance.now()
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000)
    this.lastFrame = now

    // Teclado: mover o alvo.
    if (this.keys.size) {
      const fwd = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0)
      const right = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0)
      this.rig.nudge(fwd, right, dt)
    }
    if (this.following) {
      const p = this.beings.positionOf(this.following)
      if (p) this.rig.focus(p.x, standY(this.terrain, p.x, p.y) + 0.6, p.y)
    }
    this.rig.update(dt)
    this.applyEnvironment(dt)
    this.flora.update(this.rig.camera)
    const night = this.shown.night
    this.beings.animate(dt, this.rig.camera, this.host.clientWidth, this.host.clientHeight, night)
    this.animals.animate(dt, this.rig.camera, this.host.clientWidth, this.host.clientHeight)
    if (this.selection.visible) (this.selection.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.3 * Math.sin(now / 300)

    this.renderer.info.reset()
    this.post.composer.render(dt)

    this.fpsFrames++
    this.fpsTime += dt
    if (this.fpsTime >= 0.5) {
      this.fps = this.fpsFrames / this.fpsTime
      this.fpsFrames = 0
      this.fpsTime = 0
      const info = this.renderer.info.render
      const s: RenderStats = { fps: this.fps, calls: info.calls, triangles: info.triangles, quality: this.qualityLevel }
      this.statsEl.textContent = `${Math.round(s.fps)} fps · ${s.calls} chamadas · ${(s.triangles / 1e6).toFixed(2)} M triângulos`
      this.onStats?.(s)
    }
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    for (const c of this.cleanup) c()
    this.ambience.dispose()
    this.beings.dispose()
    this.animals.dispose()
    this.flora.dispose()
    this.atmosphere.dispose()
    this.plantsView.dispose()
    this.water.dispose()
    this.ground.dispose()
    this.sky.dispose()
    this.post.dispose()
    this.statsEl.remove()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
