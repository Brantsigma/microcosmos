import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PlantView } from '../../sim-host/protocol.ts'
import { Rng } from '../../core/rng.ts'
import { SPECIES, type SpeciesId } from '../../world/plants.ts'
import type { Terrain } from '../../world/terrain.ts'
import { surfaceY } from './space.ts'
import { patchMaterial } from './shaders.ts'

/**
 * As plantas da simulação (as que dão comida) e seus frutos. Ficam um pouco
 * mais legíveis que a vegetação de cenário: o criador precisa ver onde há
 * comida e quanto resta. Só desenha o estado; não decide nada.
 */

type Rgb = [number, number, number]
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
/** Hexadecimal sRGB → linear (o shader trabalha em linear). */
const rgb = (h: number): Rgb => [toLinear(((h >> 16) & 255) / 255), toLinear(((h >> 8) & 255) / 255), toLinear((h & 255) / 255)]

function paint(geo: THREE.BufferGeometry, color: Rgb, shade: number, wind: (y: number) => number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  g.deleteAttribute('uv')
  const p = g.getAttribute('position') as THREE.BufferAttribute
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < p.count; i++) {
    lo = Math.min(lo, p.getY(i))
    hi = Math.max(hi, p.getY(i))
  }
  const c = new Float32Array(p.count * 3)
  const w = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const k = 1 - shade + shade * ((p.getY(i) - lo) / Math.max(1e-3, hi - lo))
    c[i * 3] = color[0] * k
    c[i * 3 + 1] = color[1] * k
    c[i * 3 + 2] = color[2] * k
    w[i] = wind(p.getY(i))
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  g.setAttribute('aWind', new THREE.BufferAttribute(w, 1))
  g.computeVertexNormals()
  return g
}

function lumpy(geo: THREE.BufferGeometry, rng: Rng, amount: number): THREE.BufferGeometry {
  const p = geo.getAttribute('position') as THREE.BufferAttribute
  const seen = new Map<string, [number, number, number]>()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    let o = seen.get(key)
    if (!o) seen.set(key, (o = [rng.range(-amount, amount), rng.range(-amount, amount), rng.range(-amount, amount)]))
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2])
  }
  return geo
}

/** Arbusto de frutinhas (P1, P4): copa baixa e arredondada. */
function berryBush(seed: string, leaf: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(seed, 'plants-view')
  const parts: THREE.BufferGeometry[] = []
  for (let b = 0; b < 6; b++) {
    const r = b === 0 ? 0.42 : rng.range(0.24, 0.34)
    const a = (b / 6) * Math.PI * 2
    const d = b === 0 ? 0 : 0.3
    const g = lumpy(new THREE.IcosahedronGeometry(r, 1), rng, r * 0.12)
    g.scale(1, 0.82, 1).translate(Math.cos(a) * d, 0.36 + (b === 0 ? 0.08 : rng.range(-0.05, 0.05)), Math.sin(a) * d)
    const c = rgb(leaf)
    parts.push(paint(g, [c[0] * rng.range(0.9, 1.1), c[1] * rng.range(0.92, 1.08), c[2] * rng.range(0.9, 1.1)], 0.5, (y) => Math.min(1, y / 0.8)))
  }
  return mergeGeometries(parts, false)!
}

/** Árvore de frutos dourados (P2): copa larga e baixa, tronco claro. */
function fruitTree(): THREE.BufferGeometry {
  const rng = Rng.fromSeed('P2', 'plants-view')
  const trunk = new THREE.CylinderGeometry(0.11, 0.18, 1.7, 7, 2).translate(0, 0.85, 0)
  const parts = [paint(trunk, rgb(0x6e5440), 0.3, (y) => Math.min(1, y / 3) * 0.4)]
  for (let b = 0; b < 7; b++) {
    const r = b === 0 ? 0.85 : rng.range(0.5, 0.7)
    const a = (b / 6) * Math.PI * 2 + 0.3
    const d = b === 0 ? 0 : rng.range(0.45, 0.65)
    const g = lumpy(new THREE.IcosahedronGeometry(r, 1), rng, r * 0.1)
    g.scale(1, 0.72, 1).translate(Math.cos(a) * d, 2.05 + (b === 0 ? 0.25 : rng.range(-0.15, 0.15)), Math.sin(a) * d)
    const c = rgb(b % 2 ? 0x6d8f3a : 0x5c8034)
    parts.push(paint(g, c, 0.5, (y) => Math.min(1, y / 3)))
  }
  return mergeGeometries(parts, false)!
}

/** Raiz branca (P3): roseta de folhas rente ao chão. */
function rosette(): THREE.BufferGeometry {
  const rng = Rng.fromSeed('P3', 'plants-view')
  const parts: THREE.BufferGeometry[] = []
  for (let k = 0; k < 7; k++) {
    const len = rng.range(0.3, 0.42)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.02, 0, 0.09, 0.1, len * 0.45, 0, 0.16, len, 0, 0.02, 0, 0, 0.16, len, -0.09, 0.1, len * 0.45], 3))
    g.rotateY((k / 7) * Math.PI * 2 + rng.range(-0.15, 0.15))
    parts.push(paint(g, rgb(0x5f8f45), 0.4, (y) => y * 3))
  }
  return mergeGeometries(parts, false)!
}

/** Cogumelo (P5): só um tufo de folhas mortas quando não há chapéu. */
function litter(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.22, 0.26, 0.04, 7).translate(0, 0.02, 0)
  return paint(g, rgb(0x5a4632), 0.2, () => 0)
}

interface FruitSpec {
  geo: () => THREE.BufferGeometry
  /** Lugares para frutos (no espaço da planta). */
  slots: (rng: Rng) => THREE.Vector3[]
  roughness: number
}

const ring = (n: number, r: number, y: number, rng: Rng, dy = 0) =>
  Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2 + rng.range(-0.25, 0.25)
    return new THREE.Vector3(Math.cos(a) * r, y + rng.range(-dy, dy), Math.sin(a) * r)
  })

const FRUITS: Record<SpeciesId, FruitSpec> = {
  P1: { geo: () => new THREE.IcosahedronGeometry(0.075, 1), slots: (rng) => [...ring(4, 0.5, 0.42, rng, 0.08), ...ring(2, 0.22, 0.72, rng)], roughness: 0.35 },
  P4: { geo: () => new THREE.IcosahedronGeometry(0.075, 1), slots: (rng) => [...ring(4, 0.5, 0.4, rng, 0.08), ...ring(2, 0.22, 0.7, rng)], roughness: 0.4 },
  P2: { geo: () => new THREE.SphereGeometry(0.13, 8, 6).scale(1, 1.25, 1), slots: (rng) => [...ring(4, 1.0, 1.85, rng, 0.12), ...ring(2, 0.55, 1.6, rng)], roughness: 0.45 },
  P3: {
    geo: () => new THREE.CapsuleGeometry(0.06, 0.2, 2, 6).rotateZ(Math.PI / 2.3).translate(0, 0.04, 0),
    slots: (rng) => ring(3, 0.12, 0.03, rng),
    roughness: 0.7
  },
  P5: {
    geo: () => {
      const cap = new THREE.SphereGeometry(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.2, 0)
      const stem = new THREE.CylinderGeometry(0.05, 0.065, 0.22, 7).translate(0, 0.11, 0)
      const c = paint(cap, rgb(SPECIES.P5.fruitColor), 0.3, () => 0)
      // Pintas brancas no chapéu.
      const col = c.getAttribute('color') as THREE.BufferAttribute
      const pos = c.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < col.count; i++) {
        const s = Math.sin(pos.getX(i) * 41) * Math.sin(pos.getZ(i) * 37)
        if (s > 0.55 && pos.getY(i) > 0.24) col.setXYZ(i, 0.88, 0.84, 0.72)
      }
      return mergeGeometries([c, paint(stem, rgb(0xe8e0cc), 0.2, () => 0)], false)!
    },
    slots: () => [new THREE.Vector3(0.05, 0, 0.02)],
    roughness: 0.55
  }
}

const BODY: Record<SpeciesId, () => THREE.BufferGeometry> = {
  P1: () => berryBush('P1', 0x3f6e33),
  P4: () => berryBush('P4', 0x3d6448),
  P2: fruitTree,
  P3: rosette,
  P5: litter
}

export interface PlantsView {
  group: THREE.Group
  /** Células ocupadas (a vegetação de cenário evita esses lugares). */
  occupied: Set<number>
  setFruits(fruits: number[]): void
  dispose(): void
}

export function buildPlantsView(t: Terrain, plants: PlantView[]): PlantsView {
  const group = new THREE.Group()
  const rng = Rng.fromSeed(t.seed, 'render:plants')
  const disposables: { dispose(): void }[] = []
  const bodyMat = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), { wind: 0.06, foliage: true, cutaway: true })
  disposables.push(bodyMat)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const fruitLayers: { species: SpeciesId; mesh: THREE.InstancedMesh; owners: number[]; order: number[]; total: number[]; slots: THREE.Matrix4[] }[] = []
  for (const id of Object.keys(SPECIES) as SpeciesId[]) {
    const list = plants.map((p, i) => ({ p, i })).filter((e) => e.p.species === id)
    if (!list.length) continue
    const bodyGeo = BODY[id]()
    disposables.push(bodyGeo)
    const body = new THREE.InstancedMesh(bodyGeo, bodyMat, list.length)
    body.castShadow = id === 'P2' || id === 'P1' || id === 'P4'
    body.receiveShadow = true
    const spec = FRUITS[id]
    const owners: number[] = []
    const order: number[] = []
    const total: number[] = []
    const slots: THREE.Matrix4[] = []
    list.forEach(({ p, i }, k) => {
      const x = p.x + rng.range(-0.18, 0.18)
      const y = p.y + rng.range(-0.18, 0.18)
      const yaw = rng.range(0, Math.PI * 2)
      const s = rng.range(0.92, 1.1)
      q.setFromAxisAngle(up, yaw)
      const base = new THREE.Matrix4().compose(new THREE.Vector3(x, surfaceY(t, x, y) - 0.03, y), q, new THREE.Vector3(s, s, s))
      body.setMatrixAt(k, base)
      const mine = spec.slots(rng)
      mine.forEach((slot, n) => {
        owners.push(i)
        order.push(n)
        total.push(mine.length)
        const local = new THREE.Matrix4().compose(slot, new THREE.Quaternion().setFromAxisAngle(up, rng.range(0, 6.28)), new THREE.Vector3(1, 1, 1))
        slots.push(base.clone().multiply(local))
      })
    })
    body.computeBoundingSphere()
    group.add(body)
    const fruitGeo = spec.geo()
    const fruitMat = new THREE.MeshStandardMaterial({
      color: id === 'P5' ? 0xffffff : SPECIES[id].fruitColor,
      vertexColors: id === 'P5',
      roughness: spec.roughness,
      metalness: 0,
      flatShading: id !== 'P2'
    })
    // Um brilho próprio discreto: frutos são o que o criador procura.
    if (id !== 'P5') {
      fruitMat.emissive = new THREE.Color(SPECIES[id].fruitColor)
      fruitMat.emissiveIntensity = 0.12
    }
    patchMaterial(fruitMat, { cutaway: true })
    disposables.push(fruitGeo, fruitMat)
    const mesh = new THREE.InstancedMesh(fruitGeo, fruitMat, slots.length)
    mesh.castShadow = id !== 'P3'
    group.add(mesh)
    fruitLayers.push({ species: id, mesh, owners, order, total, slots })
  }

  const counts = plants.map((p) => p.fruits)
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const apply = () => {
    for (const layer of fruitLayers) {
      const sp = SPECIES[layer.species]
      layer.owners.forEach((owner, k) => {
        const have = counts[owner] ?? 0
        // Pelo menos um fruto visível enquanto houver algum.
        const visible = have > 0 ? Math.max(1, Math.round(Math.min(1, have / sp.maxFruits) * layer.total[k]!)) : 0
        layer.mesh.setMatrixAt(k, layer.order[k]! < visible ? layer.slots[k]! : hidden)
      })
      layer.mesh.instanceMatrix.needsUpdate = true
      layer.mesh.computeBoundingSphere()
    }
  }
  apply()

  const occupied = new Set(plants.map((p) => p.y * t.size + p.x))
  return {
    group,
    occupied,
    setFruits(fruits) {
      let changed = false
      fruits.forEach((f, i) => {
        if (counts[i] !== f) {
          counts[i] = f
          changed = true
        }
      })
      if (changed) apply()
    },
    dispose() {
      for (const d of disposables) d.dispose()
    }
  }
}
