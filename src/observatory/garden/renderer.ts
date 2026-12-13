import * as THREE from 'three'
import type { AnimalView, BeingView, PlantView, Status } from '../../sim-host/protocol.ts'
import { AnimalsLayer, BeingsLayer, heightAt } from './beings.ts'
import { isSeen } from '../../cognition/seen.ts'
import { Rng } from '../../core/rng.ts'
import { SPECIES, type SpeciesId } from '../../world/plants.ts'
import { Biome, getTerrain, idx, SIZE, WATER_LEVEL, type Terrain } from '../../world/terrain.ts'

/**
 * Jardim em 2.5D: terreno low-poly em 3D, visto por uma câmera ortográfica
 * isométrica (sem perspectiva), como uma maquete. Só desenha: nenhuma regra
 * do universo mora aqui.
 */

/** Altura normalizada → unidades de cena (1 unidade = 1 célula = 8 m). */
const HEIGHT_SCALE = 12
const ELEVATION = Math.atan(1 / Math.SQRT2) // isométrico verdadeiro (~35,3°)

const BIOME_COLORS: Record<number, [number, number]> = {
  [Biome.DeepWater]: [0x1d3f5e, 0x1d3f5e],
  [Biome.ShallowWater]: [0x3f6f78, 0x4a7a7a],
  [Biome.Shore]: [0xc9b98a, 0xd8c99a],
  [Biome.Grass]: [0x6c9a46, 0x86b257],
  [Biome.Forest]: [0x3f6b35, 0x4f7d3e],
  [Biome.Rock]: [0x8a8a84, 0xa3a29a]
}

export interface PickedCell {
  x: number
  y: number
  biome: Biome
  height: number
  plant?: PlantView
}

const sceneHeight = (t: Terrain, x: number, y: number) => t.height[idx(x, y)]! * HEIGHT_SCALE

export class GardenRenderer {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.OrthographicCamera
  private readonly terrain: Terrain
  private readonly terrainMesh: THREE.Mesh
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2)
  private readonly hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a4a2a, 0.6)
  private readonly rain: THREE.Points
  private readonly fruitMeshes = new Map<SpeciesId, { mesh: THREE.InstancedMesh; plants: number[] }>()
  private readonly plants: PlantView[]
  private readonly selection: THREE.Mesh
  private readonly target = new THREE.Vector3(SIZE / 2, 0, SIZE / 2)
  private rotation = Math.PI / 4
  private status?: Status
  private frame = 0
  private disposed = false
  private readonly resizeObserver: ResizeObserver
  private readonly host: HTMLElement
  private readonly onPick: (cell: PickedCell | undefined) => void
  private readonly onSelectBeing: (id: string | null) => void
  private readonly beings: BeingsLayer
  private readonly animals: AnimalsLayer
  private following: string | null = null
  private focusedOnce = false
  private lastFrame = performance.now()
  private baseColors?: Float32Array
  private mindMapKey = ''

  constructor(
    host: HTMLElement,
    seed: string,
    plants: PlantView[],
    onPick: (cell: PickedCell | undefined) => void,
    onSelectBeing: (id: string | null) => void
  ) {
    this.host = host
    this.onPick = onPick
    this.onSelectBeing = onSelectBeing
    this.terrain = getTerrain(seed)
    this.plants = plants.map((p) => ({ ...p }))

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    host.appendChild(this.renderer.domElement)

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 1000)
    this.camera.zoom = 1.3

    this.scene.add(this.hemi)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    const sc = this.sun.shadow.camera
    sc.left = -80
    sc.right = 80
    sc.top = 80
    sc.bottom = -80
    sc.near = 1
    sc.far = 400
    this.sun.shadow.bias = -0.0008
    this.sun.shadow.normalBias = 0.06
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)

    this.terrainMesh = this.buildTerrain()
    this.scene.add(this.terrainMesh)
    this.scene.add(this.buildWater())
    this.buildPlants()
    this.buildDecoration()
    this.rain = this.buildRain()
    this.scene.add(this.rain)
    this.beings = new BeingsLayer(host, this.terrain, (id) => this.onSelectBeing(id))
    this.scene.add(this.beings.group)
    this.animals = new AnimalsLayer(host, this.terrain)
    this.scene.add(this.animals.group)

    this.selection = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.75, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false })
    )
    this.selection.visible = false
    this.selection.renderOrder = 10
    this.scene.add(this.selection)

    this.bindInput()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(host)
    this.resize()
    this.loop()
  }

  // ───────────────────────── construção da cena ─────────────────────────

  private buildTerrain(): THREE.Mesh {
    const t = this.terrain
    const tris = (SIZE - 1) * (SIZE - 1) * 2
    const pos = new Float32Array(tris * 9)
    const col = new Float32Array(tris * 9)
    const rng = Rng.fromSeed(t.seed, 'render:terrain-tint')
    const c = new THREE.Color()
    const a = new THREE.Color()
    const b = new THREE.Color()
    let p = 0
    const put = (x: number, y: number, color: THREE.Color) => {
      pos[p] = x
      pos[p + 1] = sceneHeight(t, x, y)
      pos[p + 2] = y
      col[p] = color.r
      col[p + 1] = color.g
      col[p + 2] = color.b
      p += 3
    }
    for (let y = 0; y < SIZE - 1; y++) {
      for (let x = 0; x < SIZE - 1; x++) {
        const biome = t.biome[idx(x, y)]!
        const [c1, c2] = BIOME_COLORS[biome]!
        a.setHex(c1)
        b.setHex(c2)
        // Variação suave por célula e leve escurecimento com a altitude.
        c.copy(a).lerp(b, rng.next())
        const alt = t.height[idx(x, y)]!
        if (biome === Biome.Grass || biome === Biome.Forest) c.lerp(new THREE.Color(0x8d9a6a), Math.max(0, alt - 0.45) * 1.2)
        const c2b = c.clone().multiplyScalar(0.96)
        put(x, y, c)
        put(x, y + 1, c)
        put(x + 1, y, c)
        put(x + 1, y, c2b)
        put(x, y + 1, c2b)
        put(x + 1, y + 1, c2b)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    geo.computeVertexNormals()
    this.baseColors = col.slice()
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }))
    mesh.receiveShadow = true
    return mesh
  }

  private buildWater(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(SIZE - 1, SIZE - 1).rotateX(-Math.PI / 2)
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ color: 0x3f86c6, transparent: true, opacity: 0.78, roughness: 0.15, metalness: 0.1 })
    )
    mesh.position.set((SIZE - 1) / 2, WATER_LEVEL * HEIGHT_SCALE - 0.05, (SIZE - 1) / 2)
    mesh.receiveShadow = true
    return mesh
  }

  private buildPlants(): void {
    const t = this.terrain
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const v = new THREE.Vector3()
    const rng = Rng.fromSeed(t.seed, 'render:plants')

    const leaf = (hex: number) => new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness: 0.9 })
    const bodies = {
      tree: { geo: new THREE.IcosahedronGeometry(0.62, 0), mat: leaf(0x2f6a2c), list: [] as PlantView[] },
      trunk: { geo: new THREE.CylinderGeometry(0.08, 0.13, 1.0, 5), mat: leaf(0x6b4a2b), list: [] as PlantView[] },
      bush: { geo: new THREE.IcosahedronGeometry(0.36, 0), mat: leaf(0x3d7a35), list: [] as PlantView[] },
      ground: { geo: new THREE.ConeGeometry(0.22, 0.25, 5), mat: leaf(0x5d8f3e), list: [] as PlantView[] }
    }
    for (const p of this.plants) {
      const form = SPECIES[p.species].features.form
      if (form === 'tree') {
        bodies.tree.list.push(p)
        bodies.trunk.list.push(p)
      } else bodies[form].list.push(p)
    }
    for (const [key, b] of Object.entries(bodies)) {
      const mesh = new THREE.InstancedMesh(b.geo, b.mat, b.list.length)
      mesh.castShadow = true
      b.list.forEach((p, i) => {
        const h = sceneHeight(t, p.x, p.y)
        const jitter = rng.range(0.85, 1.15)
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, Math.PI * 2))
        if (key === 'tree') v.set(p.x, h + 1.25, p.y)
        else if (key === 'trunk') v.set(p.x, h + 0.5, p.y)
        else if (key === 'bush') v.set(p.x, h + 0.25, p.y)
        else v.set(p.x, h + 0.1, p.y)
        s.setScalar(jitter)
        m.compose(v, q, s)
        mesh.setMatrixAt(i, m)
      })
      this.scene.add(mesh)
    }

    // Frutos: uma malha instanciada por espécie, escalada pela quantidade.
    const fruitGeo: Record<SpeciesId, THREE.BufferGeometry> = {
      P1: new THREE.IcosahedronGeometry(0.11, 0),
      P2: new THREE.SphereGeometry(0.15, 6, 4).scale(1, 1.3, 1),
      P3: new THREE.CapsuleGeometry(0.06, 0.22, 2, 5).rotateZ(Math.PI / 2.5),
      P4: new THREE.IcosahedronGeometry(0.11, 0),
      P5: new THREE.SphereGeometry(0.17, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)
    }
    for (const id of Object.keys(SPECIES) as SpeciesId[]) {
      const indices = this.plants.map((p, i) => (p.species === id ? i : -1)).filter((i) => i >= 0)
      // Até 3 frutos visíveis por planta, em posições fixas ao redor.
      const mesh = new THREE.InstancedMesh(
        fruitGeo[id],
        new THREE.MeshStandardMaterial({ color: SPECIES[id].fruitColor, roughness: 0.5, flatShading: true }),
        indices.length * 3
      )
      mesh.castShadow = true
      this.fruitMeshes.set(id, { mesh, plants: indices })
      this.scene.add(mesh)
    }
    this.updateFruits()
  }

  private updateFruits(): void {
    const t = this.terrain
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const v = new THREE.Vector3()
    for (const [id, { mesh, plants }] of this.fruitMeshes) {
      const sp = SPECIES[id]
      plants.forEach((pi, k) => {
        const p = this.plants[pi]!
        const h = sceneHeight(t, p.x, p.y)
        const visible = Math.ceil((p.fruits / sp.maxFruits) * 3)
        for (let j = 0; j < 3; j++) {
          const ang = (j / 3) * Math.PI * 2 + p.id
          let y: number
          let r: number
          if (sp.features.form === 'tree') {
            y = h + 1.1 + (j % 2) * 0.35
            r = 0.55
          } else if (sp.features.form === 'bush') {
            y = h + 0.3 + (j % 2) * 0.12
            r = 0.33
          } else {
            y = h + 0.06
            r = 0.2
          }
          v.set(p.x + Math.cos(ang) * r, y, p.y + Math.sin(ang) * r)
          s.setScalar(j < visible ? 1 : 0.0001)
          m.compose(v, q, s)
          mesh.setMatrixAt(k * 3 + j, m)
        }
      })
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  /** Árvores sem fruto e pedras: só paisagem, mesma em toda abertura. */
  private buildDecoration(): void {
    const t = this.terrain
    const rng = Rng.fromSeed(t.seed, 'render:decoration')
    const occupied = new Set(this.plants.map((p) => idx(p.x, p.y)))
    const pines: THREE.Vector3[] = []
    const rocks: THREE.Vector3[] = []
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const i = idx(x, y)
        if (occupied.has(i)) continue
        const b = t.biome[i]
        const h = sceneHeight(t, x, y)
        if (b === Biome.Forest && rng.chance(0.38)) pines.push(new THREE.Vector3(x + rng.range(-0.3, 0.3), h, y + rng.range(-0.3, 0.3)))
        else if (b === Biome.Grass && rng.chance(0.012)) pines.push(new THREE.Vector3(x, h, y))
        else if (b === Biome.Rock && rng.chance(0.07)) rocks.push(new THREE.Vector3(x + rng.range(-0.3, 0.3), h, y))
      }
    }
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const pineMesh = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.55, 1.9, 6).translate(0, 1.35, 0),
      new THREE.MeshStandardMaterial({ color: 0x24502a, flatShading: true, roughness: 0.9 }),
      pines.length
    )
    const trunkMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.1, 0.5, 5).translate(0, 0.25, 0),
      new THREE.MeshStandardMaterial({ color: 0x5a3e24, flatShading: true }),
      pines.length
    )
    pines.forEach((p, i) => {
      s.setScalar(rng.range(0.75, 1.3))
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28))
      m.compose(p, q, s)
      pineMesh.setMatrixAt(i, m)
      trunkMesh.setMatrixAt(i, m)
    })
    pineMesh.castShadow = true
    trunkMesh.castShadow = true
    const rockMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.4, 0),
      new THREE.MeshStandardMaterial({ color: 0x7d7b74, flatShading: true }),
      rocks.length
    )
    rocks.forEach((p, i) => {
      s.set(rng.range(0.6, 1.6), rng.range(0.5, 1.1), rng.range(0.6, 1.6))
      q.setFromEuler(new THREE.Euler(rng.range(0, 3), rng.range(0, 3), 0))
      m.compose(p, q, s)
      rockMesh.setMatrixAt(i, m)
    })
    rockMesh.castShadow = true
    this.scene.add(pineMesh, trunkMesh, rockMesh)
  }

  private buildRain(): THREE.Points {
    const n = 4000
    const pos = new Float32Array(n * 3)
    const rng = Rng.fromSeed('rain', 'render')
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rng.range(0, SIZE)
      pos[i * 3 + 1] = rng.range(0, 40)
      pos[i * 3 + 2] = rng.range(0, SIZE)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xbfd4ef, size: 0.12, transparent: true, opacity: 0 }))
    points.visible = false
    return points
  }

  // ───────────────────────── atualização ─────────────────────────

  setStatus(status: Status): void {
    this.status = status
  }

  setBeings(views: BeingView[]): void {
    this.beings.set(views)
    if (!this.focusedOnce && views.length) {
      this.focusedOnce = true
      this.target.set(views[0]!.x, 0, views[0]!.y)
    }
  }

  setAnimals(views: AnimalView[]): void {
    this.animals.set(views)
  }

  /** Seleciona um habitante e passa a acompanhá-lo com a câmera. */
  follow(id: string | null): void {
    this.following = id
    this.beings.select(id)
    if (id && this.camera.zoom < 4) {
      this.camera.zoom = 4
      this.camera.updateProjectionMatrix()
    }
  }

  /** Mostra só o que um habitante já viu (o resto fica escuro). null desliga. */
  setMindMap(seen: readonly number[] | null): void {
    const key = seen ? seen.join(',') : ''
    if (key === this.mindMapKey || !this.baseColors) return
    this.mindMapKey = key
    const attr = this.terrainMesh.geometry.getAttribute('color') as THREE.BufferAttribute
    const col = attr.array as Float32Array
    const base = this.baseColors
    let p = 0
    for (let y = 0; y < SIZE - 1; y++) {
      for (let x = 0; x < SIZE - 1; x++) {
        const known = !seen || isSeen(seen, idx(x, y))
        for (let k = 0; k < 18; k++) {
          const i = p + k
          if (known) col[i] = base[i]!
          else {
            // Desconhecido: escuro e frio, como névoa.
            const lum = (base[p + (k - (k % 3))]! + base[p + (k - (k % 3)) + 1]! + base[p + (k - (k % 3)) + 2]!) / 3
            col[i] = lum * 0.22 + (k % 3 === 2 ? 0.07 : 0.03)
          }
        }
        p += 18
      }
    }
    attr.needsUpdate = true
  }

  setFruits(fruits: number[]): void {
    fruits.forEach((f, i) => {
      const p = this.plants[i]
      if (p) p.fruits = f
    })
    this.updateFruits()
  }

  private applyLighting(): void {
    const st = this.status
    const light = st?.light ?? 0.6
    const f = st?.time.dayFraction ?? 0.4
    const day = f >= 0.25 && f < 0.75
    // Sol nasce a leste (+x) e se põe a oeste; à noite, a lua faz uma luz fraca e fria.
    const arc = day ? (f - 0.25) / 0.5 : ((f + 0.25) % 1) / 0.5
    const ang = arc * Math.PI
    const dir = new THREE.Vector3(Math.cos(ang) * 0.9, Math.max(0.15, Math.sin(ang)), 0.45).normalize()
    this.sun.position.copy(this.target).addScaledVector(dir, 150)
    this.sun.target.position.copy(this.target)
    const low = 1 - Math.sin(ang)
    if (day) {
      this.sun.color.setHSL(0.09 - 0.03 * (1 - low), 0.5 + 0.4 * low, 0.85 - 0.15 * low)
      this.sun.intensity = 0.3 + light * 2.4
    } else {
      this.sun.color.setHex(0x9fb4ff)
      this.sun.intensity = 0.35
    }
    const night = new THREE.Color(0x0b1026)
    const sky = new THREE.Color(0x9cc6ec)
    const clouds = st?.weather.cloudiness ?? 0
    sky.lerp(new THREE.Color(0x8b96a3), clouds * 0.7)
    const bg = night.clone().lerp(sky, Math.min(1, light * 1.4))
    this.scene.background = bg
    this.hemi.color.copy(bg).lerp(new THREE.Color(0xffffff), 0.3)
    this.hemi.groundColor.setHex(day ? 0x3a4a2a : 0x101418)
    this.hemi.intensity = 0.25 + light * 0.75

    const rainI = st?.weather.raining ? st.weather.rainIntensity : 0
    this.rain.visible = rainI > 0
    ;(this.rain.material as THREE.PointsMaterial).opacity = 0.25 + rainI * 0.5
  }

  private animateRain(dt: number): void {
    if (!this.rain.visible) return
    const pos = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute
    const arr = pos.array as Float32Array
    for (let i = 1; i < arr.length; i += 3) {
      arr[i] = arr[i]! - dt * 28
      if (arr[i]! < 0) arr[i] = 40
    }
    pos.needsUpdate = true
  }

  // ───────────────────────── câmera e entrada ─────────────────────────

  private updateCamera(): void {
    const dir = new THREE.Vector3(Math.sin(this.rotation) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(this.rotation) * Math.cos(ELEVATION))
    this.camera.position.copy(this.target).addScaledVector(dir, 300)
    this.camera.lookAt(this.target)
  }

  private resize(): void {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    const halfH = 36
    const halfW = halfH * (w / h)
    this.camera.left = -halfW
    this.camera.right = halfW
    this.camera.top = halfH
    this.camera.bottom = -halfH
    this.camera.updateProjectionMatrix()
  }

  rotate(steps: number): void {
    this.rotation += (steps * Math.PI) / 4
  }

  zoomBy(factor: number): void {
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * factor, 0.6, 10)
    this.camera.updateProjectionMatrix()
  }

  focus(x: number, y: number): void {
    this.target.set(x, 0, y)
  }

  private bindInput(): void {
    const el = this.renderer.domElement
    let dragging = false
    let moved = 0
    let last = { x: 0, y: 0 }
    el.addEventListener('pointerdown', (e) => {
      dragging = true
      moved = 0
      last = { x: e.clientX, y: e.clientY }
      el.setPointerCapture(e.pointerId)
    })
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      moved += Math.abs(dx) + Math.abs(dy)
      last = { x: e.clientX, y: e.clientY }
      const unitsPerPx = (this.camera.top - this.camera.bottom) / this.camera.zoom / el.clientHeight
      const right = new THREE.Vector3(Math.cos(this.rotation), 0, -Math.sin(this.rotation))
      const forward = new THREE.Vector3(-Math.sin(this.rotation), 0, -Math.cos(this.rotation))
      this.target.addScaledVector(right, -dx * unitsPerPx)
      this.target.addScaledVector(forward, (dy * unitsPerPx) / Math.sin(ELEVATION))
      if (moved > 4) this.following = null
      this.target.x = THREE.MathUtils.clamp(this.target.x, 0, SIZE)
      this.target.z = THREE.MathUtils.clamp(this.target.z, 0, SIZE)
    })
    el.addEventListener('pointerup', (e) => {
      dragging = false
      if (moved < 4) this.pick(e)
    })
    el.addEventListener('wheel', (e) => {
      e.preventDefault()
      this.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12)
    }, { passive: false })
  }

  private pick(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, this.camera)
    const being = this.beings.pick(ray)
    if (being) {
      this.onSelectBeing(being)
      return
    }
    const hit = ray.intersectObject(this.terrainMesh)[0]
    if (!hit) {
      this.selection.visible = false
      this.onPick(undefined)
      return
    }
    const x = THREE.MathUtils.clamp(Math.round(hit.point.x), 0, SIZE - 1)
    const y = THREE.MathUtils.clamp(Math.round(hit.point.z), 0, SIZE - 1)
    this.selection.position.set(x, sceneHeight(this.terrain, x, y) + 0.05, y)
    this.selection.visible = true
    const plant = this.plants.find((p) => p.x === x && p.y === y)
    this.onPick({ x, y, biome: this.terrain.biome[idx(x, y)]! as Biome, height: this.terrain.height[idx(x, y)]!, plant })
  }

  private loop = (): void => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const now = performance.now()
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000)
    this.lastFrame = now
    this.applyLighting()
    this.animateRain(dt)
    if (this.following) {
      const p = this.beings.positionOf(this.following)
      if (p) {
        const k = Math.min(1, dt * 3)
        this.target.x += (p.x - this.target.x) * k
        this.target.z += (p.y - this.target.z) * k
        // Mira na altura do habitante (no alto do morro ele ficaria fora do centro).
        this.target.y += (heightAt(this.terrain, p.x, p.y) * HEIGHT_SCALE - this.target.y) * k
      }
    }
    this.updateCamera()
    this.beings.animate(dt, this.camera, this.host.clientWidth, this.host.clientHeight)
    this.animals.animate(dt, this.camera, this.host.clientWidth, this.host.clientHeight)
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.beings.dispose()
    this.animals.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
