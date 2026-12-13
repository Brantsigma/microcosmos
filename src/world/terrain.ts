import { Rng } from '../core/rng.ts'
import { clamp, smoothstep, ValueNoise } from './noise.ts'

/**
 * O Jardim de Genesis (GENESIS §4).
 *
 * Gerado da semente do universo: o terreno não vai para o snapshot, é
 * recalculado ao abrir. Puro TypeScript, roda igual no Observatório, que
 * desenha o mesmo jardim sem precisar recebê-lo pela rede.
 *
 * Coordenadas: x = coluna, y = linha, índice = y * SIZE + x.
 */

export const TERRAIN_VERSION = 1
export const SIZE = 128
export const CELL_METERS = 8
/** Altura normalizada da superfície da água. */
export const WATER_LEVEL = 0.25
/** Para o Observatório: altura normalizada → metros. */
export const METERS_PER_HEIGHT = 120

export const Biome = {
  DeepWater: 0,
  ShallowWater: 1,
  Shore: 2,
  Grass: 3,
  Forest: 4,
  Rock: 5
} as const
export type Biome = (typeof Biome)[keyof typeof Biome]

export const BIOME_LABEL: Record<Biome, string> = {
  0: 'água funda',
  1: 'água rasa',
  2: 'margem',
  3: 'campo',
  4: 'floresta',
  5: 'rocha'
}

export interface Cell {
  x: number
  y: number
}

export interface Terrain {
  seed: string
  size: number
  /** Altura normalizada (~0 a 1). */
  height: Float32Array
  biome: Uint8Array
  /** Distância (em células) até a água mais próxima. */
  waterDistance: Uint16Array
  moisture: Float32Array
  /** Lado do rio de cada célula (-1 ou +1). */
  riverSide: Int8Array
  /** Pontos de surgimento sugeridos, em lados opostos do rio. */
  spawns: [Cell, Cell]
  mountainEdge: 0 | 1 | 2 | 3
}

export const idx = (x: number, y: number): number => y * SIZE + x
export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE

export function isWater(b: number): boolean {
  return b === Biome.DeepWater || b === Biome.ShallowWater
}

/** Custo de atravessar uma célula (Infinity = intransponível). */
export function moveCost(t: Terrain, x: number, y: number): number {
  if (!inBounds(x, y)) return Infinity
  const b = t.biome[idx(x, y)]!
  switch (b) {
    case Biome.DeepWater:
      return Infinity
    case Biome.ShallowWater:
      return 4
    case Biome.Rock:
      return 2.5
    case Biome.Forest:
      return 1.5
    default:
      return 1
  }
}

/** Temperatura local: o alto é mais frio. */
export function altitudeTempOffset(t: Terrain, x: number, y: number): number {
  return -(t.height[idx(x, y)]! - 0.3) * 14
}

const cache = new Map<string, Terrain>()

export function getTerrain(seed: string): Terrain {
  let t = cache.get(seed)
  if (!t) {
    t = generateTerrain(seed)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
    cache.set(seed, t)
  }
  return t
}

export function generateTerrain(seed: string): Terrain {
  const N = SIZE
  const rng = Rng.fromSeed(seed, `world:terrain:v${TERRAIN_VERSION}`)
  const noise = new ValueNoise(`${seed}:terrain`)
  const detail = new ValueNoise(`${seed}:detail`)
  const mountainEdge = rng.int(0, 4) as 0 | 1 | 2 | 3

  // (u, v): u segue o rio, da montanha até a borda oposta; v é lateral.
  const toUV = (x: number, y: number): [number, number] => {
    switch (mountainEdge) {
      case 0:
        return [y, x]
      case 1:
        return [N - 1 - x, y]
      case 2:
        return [N - 1 - y, x]
      default:
        return [x, y]
    }
  }

  // Rio: curso sinuoso.
  const riverFreq = rng.range(1.2, 2.2)
  const riverPhase = rng.range(0, Math.PI * 2)
  const riverAmp = N * rng.range(0.08, 0.14)
  const riverCenter = (u: number) =>
    N * 0.5 + riverAmp * Math.sin((u / N) * Math.PI * riverFreq + riverPhase) + (noise.sample(u / 18, 3.7) - 0.5) * N * 0.12
  const riverWidth = (u: number) => 1.4 + (1.3 * u) / N

  // Lago: num lado do rio, rio abaixo.
  const lakeU = rng.range(0.5, 0.78) * N
  const lakeSide = rng.chance(0.5) ? 1 : -1
  const lakeV = riverCenter(lakeU) + lakeSide * rng.range(18, 26)
  const lakeR = rng.range(5.5, 8)

  const height = new Float32Array(N * N)
  const biome = new Uint8Array(N * N)
  const riverSide = new Int8Array(N * N)
  const water = new Uint8Array(N * N) // 0 terra, 1 rasa, 2 funda

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y)
      const [u, v] = toUV(x, y)
      const rc = riverCenter(u)
      const dRiver = Math.abs(v - rc)
      riverSide[i] = v < rc ? -1 : 1

      const mountain = smoothstep(N * 0.42, 0, u)
      let h = 0.3 + 0.22 * noise.fbm(x / 26, y / 26, 4)
      h += 0.6 * mountain * (0.45 + 0.55 * detail.fbm(x / 11, y / 11, 5))
      // Vale do rio: o terreno desce em direção à água.
      h = h - (h - (WATER_LEVEL + 0.035)) * Math.exp(-dRiver / 7) * 0.85

      const dLake = Math.hypot(u - lakeU, v - lakeV)
      const lakeEdge = lakeR * (0.8 + 0.45 * detail.sample(x / 5, y / 5))
      if (dLake < lakeEdge * 1.8) h = h - (h - (WATER_LEVEL + 0.03)) * smoothstep(lakeEdge * 1.8, lakeEdge, dLake)

      if (dRiver <= riverWidth(u)) {
        water[i] = 1
      } else if (dLake <= lakeEdge) {
        water[i] = dLake <= lakeEdge * 0.55 ? 2 : 1
      }

      if (water[i]) h = WATER_LEVEL - (water[i] === 2 ? 0.08 : 0.015)
      else h = Math.max(h, WATER_LEVEL + 0.012)
      height[i] = h
    }
  }

  // Distância até a água (BFS, vizinhança de 4).
  const waterDistance = new Uint16Array(N * N).fill(0xffff)
  const queue = new Int32Array(N * N)
  let head = 0
  let tail = 0
  for (let i = 0; i < N * N; i++) {
    if (water[i]) {
      waterDistance[i] = 0
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++]!
    const x = i % N
    const y = (i - x) / N
    const d = waterDistance[i]! + 1
    for (const [nx, ny] of [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1]
    ] as const) {
      if (!inBounds(nx, ny)) continue
      const j = idx(nx, ny)
      if (waterDistance[j]! > d) {
        waterDistance[j] = d
        queue[tail++] = j
      }
    }
  }

  const moisture = new Float32Array(N * N)
  const forestNoise = new ValueNoise(`${seed}:forest`)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y)
      moisture[i] = clamp(1 - waterDistance[i]! / 28, 0, 1) * 0.55 + 0.45 * forestNoise.fbm(x / 15 + 40, y / 15 + 40, 3)
      const h = height[i]!
      let b: Biome
      if (water[i] === 2) b = Biome.DeepWater
      else if (water[i] === 1) b = Biome.ShallowWater
      else if (h > 0.74) b = Biome.Rock
      else if (waterDistance[i]! <= 1) b = Biome.Shore
      else if (0.42 * clamp(1 - waterDistance[i]! / 16, 0, 1) + 0.58 * forestNoise.fbm(x / 11, y / 11, 3) > 0.53 && h < 0.68)
        b = Biome.Forest
      else b = Biome.Grass
      biome[i] = b
    }
  }

  const spawns = chooseSpawns(rng, { height, biome, waterDistance, riverSide }, toUV)
  return { seed, size: N, height, biome, waterDistance, moisture, riverSide, spawns, mountainEdge }
}

function chooseSpawns(
  rng: Rng,
  t: Pick<Terrain, 'height' | 'biome' | 'waterDistance' | 'riverSide'>,
  toUV: (x: number, y: number) => [number, number]
): [Cell, Cell] {
  const N = SIZE
  const candidates = (side: number, uMin: number, uMax: number, strict: boolean) => {
    const out: Cell[] = []
    for (let y = 2; y < N - 2; y++) {
      for (let x = 2; x < N - 2; x++) {
        const i = idx(x, y)
        const [u] = toUV(x, y)
        if (t.riverSide[i] !== side || u < uMin || u > uMax) continue
        if (t.biome[i] !== Biome.Grass) continue
        const wd = t.waterDistance[i]!
        if (strict && (wd < 6 || wd > 22 || t.height[i]! > 0.6)) continue
        out.push({ x, y })
      }
    }
    return out
  }
  for (const strict of [true, false]) {
    const a = candidates(-1, N * 0.15, N * 0.6, strict)
    const b = candidates(1, N * 0.4, N * 0.9, strict)
    if (a.length === 0 || b.length === 0) continue
    for (let attempt = 0; attempt < 200; attempt++) {
      const ca = rng.pick(a)
      const cb = rng.pick(b)
      if (Math.hypot(ca.x - cb.x, ca.y - cb.y) >= (strict ? 45 : 30)) return [ca, cb]
    }
  }
  // Último recurso: quaisquer duas células de campo distantes.
  const grass: Cell[] = []
  for (let i = 0; i < N * N; i++) if (t.biome[i] === Biome.Grass) grass.push({ x: i % N, y: Math.floor(i / N) })
  return [grass[0]!, grass[grass.length - 1]!]
}
