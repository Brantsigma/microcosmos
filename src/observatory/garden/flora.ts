import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Rng } from '../../core/rng.ts'
import { ValueNoise } from '../../world/noise.ts'
import { idx, SIZE, type Terrain } from '../../world/terrain.ts'
import { EXT, ei, fieldOf, HEIGHT_SCALE, MARGIN, sampleField } from './space.ts'
import { patchMaterial } from './shaders.ts'

/**
 * Vegetação, pedras e troncos: cenário (o que a simulação não come nem usa).
 * Geometrias procedurais low-poly com cor por vértice, instanciadas por blocos
 * do mapa (recorte por câmera e nível de detalhe por distância).
 */

type Rgb = [number, number, number]
/** Cor em hexadecimal (sRGB, como num editor de imagem) → valores lineares para o shader. */
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const hex = (h: number): Rgb => [toLinear(((h >> 16) & 255) / 255), toLinear(((h >> 8) & 255) / 255), toLinear((h & 255) / 255)]

/** Prepara uma peça: sem índice, cor por vértice (com gradiente vertical) e peso de vento. */
function piece(geo: THREE.BufferGeometry, color: Rgb | ((y: number, x: number, z: number) => Rgb), wind: (y: number) => number, shade = 0.35): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  g.deleteAttribute('uv')
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const cols = new Float32Array(p.count * 3)
  const w = new Float32Array(p.count)
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < p.count; i++) {
    minY = Math.min(minY, p.getY(i))
    maxY = Math.max(maxY, p.getY(i))
  }
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const c = typeof color === 'function' ? color(y, p.getX(i), p.getZ(i)) : color
    const k = 1 - shade + shade * ((y - minY) / Math.max(1e-3, maxY - minY))
    cols[i * 3] = c[0] * k
    cols[i * 3 + 1] = c[1] * k
    cols[i * 3 + 2] = c[2] * k
    w[i] = wind(y)
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  g.setAttribute('aWind', new THREE.BufferAttribute(w, 1))
  g.computeVertexNormals()
  return g
}

function jitter(geo: THREE.BufferGeometry, rng: Rng, amount: number): THREE.BufferGeometry {
  const p = geo.getAttribute('position') as THREE.BufferAttribute
  // Vértices na mesma posição recebem o mesmo deslocamento (sem rachaduras).
  const offsets = new Map<string, [number, number, number]>()
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    let o = offsets.get(key)
    if (!o) {
      o = [rng.range(-amount, amount), rng.range(-amount, amount), rng.range(-amount, amount)]
      offsets.set(key, o)
    }
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2])
  }
  return geo
}

/**
 * Normais "de copa": apontam para fora a partir do centro da copa, para que
 * vários volumes se iluminem como uma só massa macia de folhas (e não como
 * facetas soltas).
 */
function spherize(g: THREE.BufferGeometry, center: THREE.Vector3, amount = 0.75, squash = 1): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const n = g.getAttribute('normal') as THREE.BufferAttribute
  const v = new THREE.Vector3()
  const m = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - center.x, (p.getY(i) - center.y) * squash, p.getZ(i) - center.z).normalize()
    m.set(n.getX(i), n.getY(i), n.getZ(i)).lerp(v, amount).normalize()
    n.setXYZ(i, m.x, m.y, m.z)
  }
  return g
}

/** Escurece o miolo da copa (oclusão aproximada) pela distância ao centro. */
function crownShade(g: THREE.BufferGeometry, center: THREE.Vector3, radius: number, depth = 0.35): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const c = g.getAttribute('color') as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i) - center.x, (p.getY(i) - center.y) * 1.2, p.getZ(i) - center.z) / radius
    const below = Math.max(0, center.y - p.getY(i)) / radius
    const k = 1 - depth * Math.max(0, 1 - d) - 0.25 * Math.min(1, below)
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k)
  }
  return g
}

const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts, false)!
  g.computeBoundingSphere()
  return g
}

const vary = (c: Rgb, rng: Rng, k = 0.08): Rgb => [c[0] * rng.range(1 - k, 1 + k), c[1] * rng.range(1 - k, 1 + k), c[2] * rng.range(1 - k, 1 + k)]

// ───────────────────────── arquétipos ─────────────────────────

const BARK: Rgb = hex(0x5d4632)
const TREE_PALETTES: Rgb[][] = [
  [hex(0x5d8f2f), hex(0x6f9f35), hex(0x4c7e2a)], // verde de prado, folha nova
  [hex(0x3f7533), hex(0x356a30), hex(0x4a823a)], // verde de mata
  [hex(0x7a9636), hex(0x8aa23c), hex(0x6a8a32)] // oliva dourado
]

function trunk(rng: Rng, r0: number, r1: number, h: number, color: Rgb = BARK, sides = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, sides, 2, true).translate(0, h / 2, 0)
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const bend = rng.range(-0.12, 0.12)
  for (let i = 0; i < p.count; i++) {
    const k = p.getY(i) / h
    p.setX(i, p.getX(i) + bend * k * k)
  }
  return piece(g, vary(color, rng, 0.06), (y) => Math.min(1, y / 2.8) * 0.4, 0.3)
}

export function broadleaf(seed: number, palette: number, low = false): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`broadleaf:${seed}:${palette}`, 'flora')
  const pal = TREE_PALETTES[palette % TREE_PALETTES.length]!
  const h = rng.range(1.0, 1.3)
  const parts = [trunk(rng, 0.17, 0.1, h + 0.45, BARK, low ? 4 : 6)]
  // Galhos curtos saindo do tronco (só de perto).
  if (!low) {
    for (let k = 0; k < 2; k++) {
      const a = rng.range(0, Math.PI * 2)
      const br = new THREE.CylinderGeometry(0.03, 0.06, 0.7, 4, 1, true).rotateZ(-0.85).translate(0.25, h + 0.15, 0).rotateY(a)
      parts.push(piece(br, BARK, () => 0.4, 0.2))
    }
  }
  const crownY = h + 0.85
  const center = new THREE.Vector3(0, crownY, 0)
  const blobs = low ? 2 : rng.int(4, 6)
  const crown: THREE.BufferGeometry[] = []
  for (let b = 0; b < blobs; b++) {
    const main = b === 0
    const r = main ? rng.range(0.78, 0.9) : rng.range(0.42, 0.6)
    const ang = rng.range(0, Math.PI * 2)
    const d = main ? 0 : rng.range(0.4, 0.62)
    const geo = new THREE.IcosahedronGeometry(low && main ? 0.95 : r, main && !low ? 1 : 0)
    jitter(geo, rng, r * 0.12)
    geo.scale(1, rng.range(0.78, 0.9), 1)
    geo.translate(Math.cos(ang) * d, crownY + (main ? 0.1 : rng.range(-0.25, 0.3)), Math.sin(ang) * d)
    crown.push(piece(geo, vary(pal[b % pal.length]!, rng, 0.06), (y) => Math.min(1, y / 2.8), 0.15))
  }
  for (const g of crown) {
    spherize(g, center, 0.8, 1.15)
    crownShade(g, center, 1.1)
  }
  return merge([...parts, ...crown])
}

export function conifer(seed: number, low = false): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`conifer:${seed}`, 'flora')
  const parts = [trunk(rng, 0.11, 0.06, 0.9, hex(0x4a3526), low ? 4 : 5)]
  const tiers = low ? 2 : rng.int(4, 6)
  const base = rng.range(0.75, 0.95)
  const col = vary(rng.chance(0.5) ? hex(0x3f7046) : hex(0x386650), rng, 0.06)
  for (let k = 0; k < tiers; k++) {
    const f = k / tiers
    const r = base * (1 - f * 0.7)
    const hgt = low ? 1.6 : rng.range(0.75, 0.95)
    const geo = new THREE.ConeGeometry(r, hgt, low ? 5 : 7, 1)
    if (!low) jitter(geo, rng, 0.05)
    geo.translate(0, 0.55 + (low ? k * 1.0 : f * 2.3) + hgt / 2, 0)
    const c: Rgb = [col[0] * (0.85 + f * 0.35), col[1] * (0.85 + f * 0.35), col[2] * (0.9 + f * 0.2)]
    parts.push(piece(geo, c, (y) => Math.min(1, y / 3.2), 0.5))
  }
  return merge(parts)
}

export function birch(seed: number, low = false): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`birch:${seed}`, 'flora')
  const h = rng.range(2.1, 2.6)
  const bark = trunk(rng, 0.08, 0.05, h, hex(0xd9d4c4), low ? 4 : 6)
  // Manchas escuras na casca.
  const c = bark.getAttribute('color') as THREE.BufferAttribute
  const p = bark.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < c.count; i++) if (Math.sin(p.getY(i) * 13 + seed) > 0.75) c.setXYZ(i, 0.035, 0.03, 0.025)
  const parts = [bark]
  const blobs = low ? 2 : 4
  for (let b = 0; b < blobs; b++) {
    const r = rng.range(0.3, 0.45)
    const geo = new THREE.IcosahedronGeometry(r, low ? 0 : 1)
    jitter(geo, rng, r * 0.18)
    geo.translate(rng.range(-0.3, 0.3), h - 0.3 + rng.range(-0.2, 0.4), rng.range(-0.3, 0.3))
    const g = piece(geo, vary(hex(0x9ab048), rng, 0.08), (y) => Math.min(1, y / 2.8), 0.2)
    const center = new THREE.Vector3(0, h - 0.15, 0)
    spherize(g, center, 0.75, 1)
    crownShade(g, center, 0.7, 0.3)
    parts.push(g)
  }
  return merge(parts)
}

export function willow(seed: number, low = false): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`willow:${seed}`, 'flora')
  const t = trunk(rng, 0.2, 0.12, 1.3, hex(0x4e3c2c), low ? 4 : 6)
  t.rotateZ(rng.range(-0.15, 0.15))
  const parts = [t]
  const dome = new THREE.IcosahedronGeometry(0.85, low ? 0 : 1)
  jitter(dome, rng, 0.1)
  dome.scale(1.15, 0.65, 1.15).translate(0, 1.75, 0)
  parts.push(spherize(piece(dome, hex(0x7f9e52), (y) => Math.min(1, y / 2.4), 0.3), new THREE.Vector3(0, 1.6, 0), 0.7))
  const strands = low ? 0 : 9
  for (let k = 0; k < strands; k++) {
    const a = (k / strands) * Math.PI * 2 + rng.range(-0.2, 0.2)
    const s = new THREE.IcosahedronGeometry(0.3, 0)
    s.scale(0.7, 2.0, 0.7).translate(Math.cos(a) * 0.85, 1.25 + rng.range(-0.1, 0.15), Math.sin(a) * 0.85)
    parts.push(piece(s, vary(hex(0x8aa866), rng, 0.08), () => 1, 0.5))
  }
  return merge(parts)
}

export function ancientTree(): THREE.BufferGeometry {
  const rng = Rng.fromSeed('ancient', 'flora')
  const parts: THREE.BufferGeometry[] = [trunk(rng, 0.55, 0.32, 2.4, hex(0x4d3828), 9)]
  // Raízes expostas.
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rng.range(-0.2, 0.2)
    const root = new THREE.CylinderGeometry(0.05, 0.16, 1.4, 5).rotateZ(Math.PI / 2 - 0.35).translate(0.65, 0.18, 0).rotateY(a)
    parts.push(piece(root, hex(0x4a3626), () => 0, 0.2))
  }
  // Galhos grossos.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4
    const br = new THREE.CylinderGeometry(0.08, 0.18, 1.5, 6).rotateZ(-0.9).translate(0.55, 2.6, 0).rotateY(a)
    parts.push(piece(br, hex(0x4d3828), (y) => y / 5 * 0.3, 0.2))
  }
  const greens = [hex(0x3d6e2e), hex(0x4f8034), hex(0x5d8c38), hex(0x6f9440)]
  for (let b = 0; b < 12; b++) {
    const r = rng.range(0.9, 1.35)
    const a = rng.range(0, Math.PI * 2)
    const d = b < 2 ? rng.range(0, 0.4) : rng.range(0.9, 1.9)
    const geo = new THREE.IcosahedronGeometry(r, 1)
    jitter(geo, rng, r * 0.12)
    geo.scale(1, 0.75, 1).translate(Math.cos(a) * d, 3.4 + rng.range(-0.4, 0.6), Math.sin(a) * d)
    const g = piece(geo, vary(greens[b % greens.length]!, rng, 0.06), (y) => Math.min(1, y / 5) * 0.6, 0.2)
    const center = new THREE.Vector3(0, 3.4, 0)
    spherize(g, center, 0.75, 1.2)
    crownShade(g, center, 2.4, 0.35)
    parts.push(g)
  }
  return merge(parts)
}

export function bush(seed: number, palette: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`bush:${seed}:${palette}`, 'flora')
  const cols = [hex(0x55862f), hex(0x3f7232), hex(0x6f8f38)]
  const parts: THREE.BufferGeometry[] = []
  const n = rng.int(3, 6)
  for (let b = 0; b < n; b++) {
    const r = rng.range(0.2, 0.36)
    const geo = new THREE.IcosahedronGeometry(r, 0)
    jitter(geo, rng, r * 0.18)
    geo.translate(rng.range(-0.25, 0.25), r * 0.8 + rng.range(0, 0.15), rng.range(-0.25, 0.25))
    const g = piece(geo, vary(cols[palette % cols.length]!, rng, 0.1), (y) => Math.min(1, y / 0.7), 0.35)
    spherize(g, new THREE.Vector3(0, 0.15, 0), 0.7, 1.3)
    parts.push(g)
  }
  return merge(parts)
}

export function fern(seed: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`fern:${seed}`, 'flora')
  const parts: THREE.BufferGeometry[] = []
  const fronds = rng.int(6, 9)
  for (let k = 0; k < fronds; k++) {
    const len = rng.range(0.35, 0.55)
    const g = new THREE.BufferGeometry()
    // Folha: losango curvado para fora e para baixo.
    const v = [0, 0, 0.0, 0.07, len * 0.35, len * 0.35, 0, len * 0.45, len * 0.95, -0.07, len * 0.35, len * 0.35]
    g.setAttribute('position', new THREE.Float32BufferAttribute([v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!, v[8]!, v[0]!, v[1]!, v[2]!, v[6]!, v[7]!, v[8]!, v[9]!, v[10]!, v[11]!], 3))
    g.rotateY((k / fronds) * Math.PI * 2 + rng.range(-0.2, 0.2))
    parts.push(piece(g, vary(hex(0x4a7a34), rng, 0.12), (y) => Math.min(1, y / 0.45), 0.45))
  }
  return merge(parts)
}

export function grassTuft(seed: number, dry: boolean): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`grass:${seed}:${dry}`, 'flora')
  const blades = rng.int(9, 14)
  const pos: number[] = []
  for (let k = 0; k < blades; k++) {
    const a = rng.range(0, Math.PI * 2)
    const r = rng.range(0, 0.14)
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const h = rng.range(0.12, dry ? 0.36 : 0.26)
    const lean = rng.range(0.04, 0.14)
    const w = 0.04
    const bx = Math.cos(a + Math.PI / 2) * w
    const bz = Math.sin(a + Math.PI / 2) * w
    pos.push(x - bx, 0, z - bz, x + bx, 0, z + bz, x + Math.cos(a) * lean, h, z + Math.sin(a) * lean)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  // Cor neutra (do escuro na base ao claro na ponta); o tom vem do chão, por instância.
  const tipTone: Rgb = dry ? [1.05, 0.98, 0.8] : [0.95, 1.0, 0.85]
  return piece(g, (y) => {
    const k = Math.min(1, y / 0.3)
    return [0.62 + (tipTone[0] - 0.62) * k, 0.62 + (tipTone[1] - 0.62) * k, 0.62 + (tipTone[2] - 0.62) * k]
  }, (y) => Math.min(1, y / 0.3), 0.0)
}

const FLOWER_COLORS = [hex(0xf2efe6), hex(0xf0d25c), hex(0xb79ad8), hex(0x8fb4e6)]
export function flowers(seed: number, color: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`flowers:${seed}:${color}`, 'flora')
  const parts: THREE.BufferGeometry[] = []
  const stems = rng.int(3, 6)
  for (let k = 0; k < stems; k++) {
    const x = rng.range(-0.15, 0.15)
    const z = rng.range(-0.15, 0.15)
    const h = rng.range(0.16, 0.3)
    const s = new THREE.BufferGeometry()
    s.setAttribute('position', new THREE.Float32BufferAttribute([x - 0.012, 0, z, x + 0.012, 0, z, x, h, z], 3))
    parts.push(piece(s, hex(0x4f7a30), (y) => Math.min(1, y / 0.3), 0))
    const head = new THREE.IcosahedronGeometry(rng.range(0.035, 0.05), 0).translate(x, h, z)
    parts.push(piece(head, vary(FLOWER_COLORS[color % FLOWER_COLORS.length]!, rng, 0.05), () => 1, 0))
  }
  return merge(parts)
}

export function reeds(seed: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`reeds:${seed}`, 'flora')
  const parts: THREE.BufferGeometry[] = []
  const n = rng.int(6, 10)
  for (let k = 0; k < n; k++) {
    const x = rng.range(-0.2, 0.2)
    const z = rng.range(-0.2, 0.2)
    const h = rng.range(0.5, 0.9)
    const lean = rng.range(-0.08, 0.08)
    const s = new THREE.BufferGeometry()
    s.setAttribute('position', new THREE.Float32BufferAttribute([x - 0.018, 0, z, x + 0.018, 0, z, x + lean, h, z + lean * 0.5], 3))
    parts.push(piece(s, (y) => (y > h * 0.7 ? hex(0xb2b46a) : hex(0x7a9a48)), (y) => Math.min(1, y / 0.8), 0))
    if (rng.chance(0.35)) {
      const cat = new THREE.CapsuleGeometry(0.03, 0.12, 2, 5).translate(x + lean * 0.85, h * 0.85, z + lean * 0.4)
      parts.push(piece(cat, hex(0x5a3e24), () => 1, 0))
    }
  }
  return merge(parts)
}

export function rock(seed: number, kind: 'pebble' | 'rock' | 'boulder'): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`rock:${seed}:${kind}`, 'flora')
  const geo = new THREE.IcosahedronGeometry(1, kind === 'pebble' ? 0 : 1)
  jitter(geo, rng, kind === 'boulder' ? 0.22 : 0.18)
  geo.scale(rng.range(0.9, 1.3), rng.range(0.5, 0.75), rng.range(0.8, 1.1))
  const s = kind === 'pebble' ? 0.12 : kind === 'rock' ? 0.38 : 0.95
  geo.scale(s, s, s).translate(0, s * 0.25, 0)
  const base = vary(hex(0x8a857a), rng, 0.08)
  const g = piece(geo, base, () => 0, 0.25)
  // Musgo na face de cima.
  const n = g.getAttribute('normal') as THREE.BufferAttribute
  const c = g.getAttribute('color') as THREE.BufferAttribute
  for (let i = 0; i < c.count; i++) {
    const up = n.getY(i)
    if (up > 0.6 && kind !== 'pebble') {
      const k = Math.min(1, (up - 0.6) * 2.2) * 0.7
      c.setXYZ(i, c.getX(i) * (1 - k) + 0.07 * k, c.getY(i) * (1 - k) + 0.15 * k, c.getZ(i) * (1 - k) + 0.035 * k)
    }
  }
  return g
}

export function log(seed: number): THREE.BufferGeometry {
  const rng = Rng.fromSeed(`log:${seed}`, 'flora')
  const len = rng.range(1.2, 2.0)
  const body = new THREE.CylinderGeometry(0.13, 0.15, len, 7).rotateZ(Math.PI / 2).translate(0, 0.12, 0)
  const g = piece(body, hex(0x5a4532), () => 0, 0)
  const n = g.getAttribute('normal') as THREE.BufferAttribute
  const c = g.getAttribute('color') as THREE.BufferAttribute
  for (let i = 0; i < c.count; i++) if (n.getY(i) > 0.5) c.setXYZ(i, 0.07, 0.14, 0.03)
  const stub = new THREE.CylinderGeometry(0.04, 0.06, 0.35, 5).rotateZ(-0.7).translate(len * 0.2, 0.3, 0)
  return merge([g, piece(stub, hex(0x5a4532), () => 0, 0)])
}

// ───────────────────────── distribuição ─────────────────────────

export type Quality = 'alta' | 'media' | 'baixa'

interface Kind {
  key: string
  geo: () => THREE.BufferGeometry
  low?: () => THREE.BufferGeometry
  material: 'tree' | 'conifer' | 'bush' | 'grass' | 'fern' | 'rock'
  shadow: boolean
  /** Some à distância (detalhe pequeno). */
  detail: boolean
}

const KINDS: Kind[] = [
  ...[0, 1, 2].map((p) => ({ key: `broadleaf${p}`, geo: () => broadleaf(1, p), low: () => broadleaf(1, p, true), material: 'tree' as const, shadow: true, detail: false })),
  ...[0, 1].map((v) => ({ key: `conifer${v}`, geo: () => conifer(v + 1), low: () => conifer(v + 1, true), material: 'conifer' as const, shadow: true, detail: false })),
  { key: 'birch', geo: () => birch(1), low: () => birch(1, true), material: 'tree', shadow: true, detail: false },
  { key: 'willow', geo: () => willow(1), low: () => willow(1, true), material: 'tree', shadow: true, detail: false },
  ...[0, 1, 2].map((p) => ({ key: `bush${p}`, geo: () => bush(p + 1, p), material: 'bush' as const, shadow: true, detail: false })),
  { key: 'fern', geo: () => fern(1), material: 'fern', shadow: false, detail: true },
  { key: 'grass', geo: () => grassTuft(1, false), material: 'grass', shadow: false, detail: true },
  { key: 'grassDry', geo: () => grassTuft(2, true), material: 'grass', shadow: false, detail: true },
  ...[0, 1, 2, 3].map((c) => ({ key: `flowers${c}`, geo: () => flowers(c + 1, c), material: 'grass' as const, shadow: false, detail: true })),
  { key: 'reeds', geo: () => reeds(1), material: 'grass', shadow: false, detail: true },
  { key: 'pebble', geo: () => rock(1, 'pebble'), material: 'rock', shadow: false, detail: true },
  { key: 'rock', geo: () => rock(2, 'rock'), material: 'rock', shadow: true, detail: false },
  { key: 'boulder', geo: () => rock(3, 'boulder'), material: 'rock', shadow: true, detail: false },
  { key: 'log', geo: () => log(1), material: 'rock', shadow: true, detail: false },
  { key: 'ancient', geo: () => ancientTree(), material: 'tree', shadow: true, detail: false }
]

const CHUNK = 45

interface Chunk {
  center: THREE.Vector3
  /** Pares perto/longe (árvores). */
  lod: { high: THREE.Object3D; low: THREE.Object3D }[]
  /** Somem longe (grama, flores, pedrinhas). */
  detail: THREE.Object3D[]
}

export interface FloraView {
  group: THREE.Group
  /** Atualiza o nível de detalhe pelos blocos visíveis. */
  update(camera: THREE.Camera): void
  dispose(): void
  stats: { instances: number; meshes: number }
}

export function buildFlora(t: Terrain, occupied: Set<number>, quality: Quality): FloraView {
  const f = fieldOf(t)
  const rng = Rng.fromSeed(t.seed, `render:flora:v${t.version}`)
  const patch = new ValueNoise(`${t.seed}:flora:patch`)
  const density = quality === 'alta' ? 1 : quality === 'media' ? 0.6 : 0.35
  const nChunks = Math.ceil(EXT / CHUNK)
  const buckets = new Map<string, THREE.Matrix4[]>() // `${chunk}:${kind}`
  /** Tom por instância (capim tingido pela cor do chão onde nasce). */
  const tints = new Map<string, number[]>()
  let tint: [number, number, number] | null = null
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const add = (kind: string, x: number, y: number, scale: number, sy = scale, yaw = rng.range(0, Math.PI * 2), sink = 0) => {
    const ex = Math.floor(x + MARGIN)
    const ey = Math.floor(y + MARGIN)
    if (ex < 0 || ey < 0 || ex >= EXT || ey >= EXT) return
    if (sampleField(f.island, x, y) < 0.6) return
    const chunk = Math.floor(ey / CHUNK) * nChunks + Math.floor(ex / CHUNK)
    const h = sampleField(f.height, x, y) * HEIGHT_SCALE - sink
    q.setFromAxisAngle(up, yaw)
    m.compose(new THREE.Vector3(x, h, y), q, new THREE.Vector3(scale, sy, scale))
    const key = `${chunk}:${kind}`
    let list = buckets.get(key)
    if (!list) buckets.set(key, (list = []))
    list.push(m.clone())
    if (tint) {
      let tl = tints.get(key)
      if (!tl) tints.set(key, (tl = []))
      tl.push(tint[0], tint[1], tint[2])
    }
  }
  const lin = (v: number) => v ** 2.2
  const smooth = (a: number, b: number, v: number) => {
    const k = Math.max(0, Math.min(1, (v - a) / (b - a)))
    return k * k * (3 - 2 * k)
  }
  /** Mesma lógica de cor do chão (terrain-view), aproximada, para o capim combinar com ele. */
  const groundTint = (x: number, y: number, h: number, moist: number, canopy: number, rockF: number): [number, number, number] => {
    const macro = patch.fbm(x / 28 + 9, y / 28 + 9, 3)
    const v = rng.range(-0.04, 0.04)
    let r = 0.56 + (0.37 - 0.56) * smooth(0.3, 0.7, macro)
    let g = 0.68 + (0.56 - 0.68) * smooth(0.3, 0.7, macro)
    let b = 0.29 + (0.21 - 0.29) * smooth(0.3, 0.7, macro)
    const dry = Math.min(1, smooth(0.5, 0.85, h + (0.45 - moist) * 0.45) * 0.8 + rockF * 0.5)
    r += (0.71 - r) * dry
    g += (0.66 - g) * dry
    b += (0.4 - b) * dry
    const shade = 1 - canopy * 0.35
    // Pontas um pouco mais claras que o chão.
    return [lin(r * shade + v) * 1.25, lin(g * shade + v) * 1.25, lin(b * shade + v) * 1.25]
  }
  const poisson = (lambda: number) => {
    // Poucos por célula: aproximação simples e determinística.
    let n = Math.floor(lambda)
    if (rng.chance(lambda - n)) n++
    return n
  }

  for (let ey = 0; ey < EXT; ey++) {
    for (let ex = 0; ex < EXT; ex++) {
      const k = ei(ex, ey)
      if (f.island[k]! < 0.5) continue
      const x = ex - MARGIN
      const y = ey - MARGIN
      const inside = f.inside[k]! > 0
      const ci = inside ? idx(x, y) : -1
      const water = f.water[k]! > 0
      if (water) continue
      const c = f.canopy[k]!
      const moist = f.moisture[k]!
      const rockF = f.rock[k]!
      const marsh = f.marsh[k]!
      const sand = f.sand[k]!
      const trail = f.trail[k]!
      const h = f.height[k]!
      const wd = inside ? t.waterDistance[ci]! : 99
      const plant = inside && occupied.has(ci)
      const j = () => [x + rng.range(-0.48, 0.48), y + rng.range(-0.48, 0.48)] as const

      // Árvores.
      if (!plant && trail < 0.45 && rockF < 0.6) {
        // Borda de mata nítida: mata fechada, campo aberto e poucas árvores soltas entre os dois.
        const smooth = (a: number, b: number, v: number) => {
          const k = Math.max(0, Math.min(1, (v - a) / (b - a)))
          return k * k * (3 - 2 * k)
        }
        const lone = c < 0.25
        const trees = poisson(1.45 * smooth(0.42, 0.88, c) + 0.05 * c + (lone ? 0.008 : 0))
        for (let i = 0; i < trees; i++) {
          const [px, py] = j()
          // Árvores solitárias no campo são maiores: pontos de foco na paisagem.
          const s = rng.range(0.78, 1.22) * (inside ? 1 : 1.15) * (lone ? rng.range(1.35, 1.7) : 1)
          if (wd <= 2 && h < 0.4 && rng.chance(0.55)) add('willow', px, py, s * 0.95)
          else if ((h > 0.55 && rng.chance(0.75)) || rng.chance(0.18)) add(`conifer${rng.int(0, 2)}`, px, py, s, s * rng.range(0.95, 1.2))
          else if (c > 0.25 && c < 0.65 && rng.chance(0.3)) add('birch', px, py, s * 0.95)
          else add(`broadleaf${rng.int(0, 3)}`, px, py, s, s * rng.range(0.9, 1.1))
        }
      }
      // Arbustos: bordas de mata e sub-bosque.
      if (!plant && trail < 0.4) {
        const edge = Math.max(0, 1 - Math.abs(c - 0.58) * 2.8)
        const bushes = poisson((edge * 0.75 + c * 0.12 + 0.03) * (1 - rockF * 0.7))
        for (let i = 0; i < bushes; i++) {
          const [px, py] = j()
          add(`bush${rng.int(0, 3)}`, px, py, rng.range(0.7, 1.25))
        }
      }
      // Samambaias no chão úmido da mata.
      if (c > 0.5 && moist > 0.4) {
        const n = poisson(c * 1.6 * density)
        for (let i = 0; i < n; i++) {
          const [px, py] = j()
          add('fern', px, py, rng.range(0.7, 1.3))
        }
      }
      // Capim.
      const grassL = ((1 - c) * 6.5 + c * 1.2) * (1 - rockF * 0.8) * (1 - sand * 0.6) * (1 - marsh * 0.7) * (trail > 0.75 ? 0.3 : 1) * density
      const dryness = Math.max(0, h - 0.5) * 2 + (0.5 - moist)
      for (let i = 0, n = poisson(grassL); i < n; i++) {
        const [px, py] = j()
        tint = groundTint(px, py, h, moist, c, rockF)
        add(rng.chance(0.25 + dryness * 0.5) ? 'grassDry' : 'grass', px, py, rng.range(0.7, 1.4), rng.range(0.6, 1.3))
        tint = null
      }
      // Flores em manchas, nos campos e clareiras.
      const bloom = patch.fbm(x / 7, y / 7, 3)
      if (c < 0.4 && rockF < 0.3 && bloom > 0.56) {
        const color = Math.floor(patch.sample(x / 19 + 50, y / 19 + 50) * 4) % 4
        for (let i = 0, n = poisson((bloom - 0.56) * 10 * density); i < n; i++) {
          const [px, py] = j()
          add(`flowers${color}`, px, py, rng.range(0.8, 1.3))
        }
      }
      // Juncos no alagado e na beira.
      if (marsh > 0.5 || (sand > 0.5 && moist > 0.55) || (wd <= 1 && h < 0.45)) {
        for (let i = 0, n = poisson((marsh > 0.5 ? 2.5 : 1.2) * density); i < n; i++) {
          const [px, py] = j()
          add('reeds', px, py, rng.range(0.8, 1.3))
        }
      }
      // Pedras.
      const pebbles = poisson((rockF * 0.7 + 0.03 + sand * 0.3) * density)
      for (let i = 0; i < pebbles; i++) {
        const [px, py] = j()
        add('pebble', px, py, rng.range(0.6, 1.6), undefined, undefined, 0.02)
      }
      if (!plant && rng.chance(rockF * 0.12 + 0.005)) {
        const [px, py] = j()
        add('rock', px, py, rng.range(0.6, 1.5), undefined, undefined, 0.08)
      }
      if (!plant && rng.chance(rockF * 0.035)) {
        const [px, py] = j()
        add('boulder', px, py, rng.range(0.7, 1.4), undefined, undefined, 0.25)
      }
      // Troncos caídos na mata.
      if (!plant && c > 0.6 && rng.chance(0.03)) {
        const [px, py] = j()
        add('log', px, py, rng.range(0.8, 1.2))
      }
    }
  }
  // Lugares marcantes.
  for (const l of t.landmarks) {
    if (l.kind === 'ancient-tree') add('ancient', l.x, l.y, 1.25, 1.25, 0.6)
    if (l.kind === 'boulders') {
      for (let i = 0; i < 7; i++) {
        const a = rng.range(0, Math.PI * 2)
        const r = rng.range(0, l.r)
        add(i < 3 ? 'boulder' : 'rock', l.x + Math.cos(a) * r, l.y + Math.sin(a) * r, rng.range(0.8, 1.6), undefined, undefined, 0.2)
      }
    }
    if (l.kind === 'lookout') {
      for (let i = 0; i < 4; i++) add('boulder', l.x + rng.range(-1.5, 1.5), l.y + rng.range(-1.5, 1.5), rng.range(1.1, 1.8), rng.range(0.7, 1.1), undefined, 0.3)
    }
  }

  // Materiais (um por família, com vento).
  const std = (flat = true) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: flat, roughness: flat ? 0.88 : 0.82, metalness: 0 })
  const materials = {
    tree: patchMaterial(std(false), { wind: 0.22, foliage: true, cutaway: true }),
    conifer: patchMaterial(std(true), { wind: 0.18, foliage: true, cutaway: true }),
    bush: patchMaterial(std(false), { wind: 0.14, foliage: true, cutaway: true }),
    grass: patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), { wind: 0.7, fade: true }),
    fern: patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), { wind: 0.35, fade: true }),
    rock: patchMaterial(std(), {})
  }
  const geos = new Map<string, { high: THREE.BufferGeometry; low?: THREE.BufferGeometry }>()
  const geoOf = (kind: Kind) => {
    let g = geos.get(kind.key)
    if (!g) geos.set(kind.key, (g = { high: kind.geo(), low: kind.low?.() }))
    return g
  }

  const group = new THREE.Group()
  const chunks: Chunk[] = []
  let instances = 0
  let meshes = 0
  for (let c = 0; c < nChunks * nChunks; c++) {
    const cx = (c % nChunks) * CHUNK + CHUNK / 2 - MARGIN
    const cy = Math.floor(c / nChunks) * CHUNK + CHUNK / 2 - MARGIN
    const chunk: Chunk = { center: new THREE.Vector3(cx, sampleField(f.height, cx, cy) * HEIGHT_SCALE, cy), lod: [], detail: [] }
    for (const kind of KINDS) {
      const list = buckets.get(`${c}:${kind.key}`)
      if (!list?.length) continue
      const g = geoOf(kind)
      const make = (geo: THREE.BufferGeometry) => {
        const mesh = new THREE.InstancedMesh(geo, materials[kind.material], list.length)
        list.forEach((mm, i) => mesh.setMatrixAt(i, mm))
        const tl = tints.get(`${c}:${kind.key}`)
        if (tl) {
          const col = new THREE.Color()
          for (let i = 0; i < list.length; i++) mesh.setColorAt(i, col.setRGB(tl[i * 3]!, tl[i * 3 + 1]!, tl[i * 3 + 2]!, THREE.LinearSRGBColorSpace))
        }
        mesh.castShadow = kind.shadow
        mesh.receiveShadow = true
        mesh.computeBoundingSphere()
        group.add(mesh)
        meshes++
        return mesh
      }
      instances += list.length
      const high = make(g.high)
      if (kind.detail) chunk.detail.push(high)
      else if (g.low) {
        const low = make(g.low)
        low.visible = false
        chunk.lod.push({ high, low })
      }
    }
    chunks.push(chunk)
  }
  void SIZE

  const lodNear = quality === 'alta' ? 70 : quality === 'media' ? 55 : 40
  const detailNear = quality === 'alta' ? 95 : quality === 'media' ? 75 : 55
  const tmp = new THREE.Vector3()
  return {
    group,
    stats: { instances, meshes },
    update(camera) {
      const cam = camera.position
      for (const ch of chunks) {
        // Distância até a borda do bloco (não até o centro).
        tmp.copy(ch.center)
        const dx = Math.max(0, Math.abs(cam.x - tmp.x) - CHUNK / 2)
        const dz = Math.max(0, Math.abs(cam.z - tmp.z) - CHUNK / 2)
        const d = Math.hypot(dx, dz, cam.y - tmp.y)
        const near = d < lodNear
        for (const p of ch.lod) {
          p.high.visible = near
          p.low.visible = !near
        }
        for (const o of ch.detail) o.visible = d < detailNear
      }
    },
    dispose() {
      for (const g of geos.values()) {
        g.high.dispose()
        g.low?.dispose()
      }
      for (const mat of Object.values(materials)) mat.dispose()
    }
  }
}
