import { Rng } from '../core/rng.ts'
import { clamp, smoothstep, ValueNoise } from './noise.ts'
import { generateTerrainV2 } from './terrain-v2.ts'

/**
 * O Jardim de Genesis (GENESIS §4).
 *
 * Gerado da semente do universo: o terreno não vai para o snapshot, é
 * recalculado ao abrir. Puro TypeScript, roda igual no Observatório, que
 * desenha o mesmo jardim sem precisar recebê-lo pela rede.
 *
 * Coordenadas: x = coluna, y = linha, índice = y * SIZE + x.
 */

/** Versão do gerador usada por universos novos. Universos antigos guardam a sua (meta.terrainVersion). */
export const TERRAIN_VERSION = 2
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
  Rock: 5,
  /** Alagado: terra encharcada perto da água (terreno v2). */
  Marsh: 6
} as const
export type Biome = (typeof Biome)[keyof typeof Biome]

export const BIOME_LABEL: Record<Biome, string> = {
  0: 'água funda',
  1: 'água rasa',
  2: 'margem',
  3: 'campo',
  4: 'floresta',
  5: 'rocha',
  6: 'alagado'
}

export interface Cell {
  x: number
  y: number
}

/** Lugar marcante da paisagem (só o Observatório e o mapa de trilhas usam). */
export interface Landmark {
  kind: 'waterfall' | 'lookout' | 'ancient-tree' | 'pond' | 'lake' | 'clearing' | 'boulders'
  x: number
  y: number
  r: number
  hidden?: boolean
}

export interface Terrain {
  seed: string
  /** Versão do gerador (1 = vale simples do G1; 2 = vale composto). */
  version: number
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
  /** Nível da superfície da água em cada célula de água (rios descem; lagoas têm o seu). */
  waterLevel: Float32Array
  /** Direção da correnteza (x, y) por célula de água. */
  flow: Float32Array
  /** Densidade de copa (0–1): floresta fechada, bosque aberto, campo. */
  canopy: Float32Array
  /** 1 = trilha de bicho (andar é mais fácil). */
  trail: Uint8Array
  /** Trilhas como linhas de células (para desenhar). */
  trails: Cell[][]
  landmarks: Landmark[]
}

export const idx = (x: number, y: number): number => y * SIZE + x
export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIZE && y < SIZE

export function isWater(b: number): boolean {
  return b === Biome.DeepWater || b === Biome.ShallowWater
}

/** Custo de atravessar uma célula (Infinity = intransponível). */
export function moveCost(t: Terrain, x: number, y: number): number {
  if (!inBounds(x, y)) return Infinity
  const i = idx(x, y)
  const b = t.biome[i]!
  const trail = t.trail[i] ? 0.8 : 1
  switch (b) {
    case Biome.DeepWater:
      return Infinity
    case Biome.ShallowWater:
      return 4
    case Biome.Rock:
      return 2.5
    case Biome.Marsh:
      return 2
    case Biome.Forest:
      return 1.5 * trail
    default:
      return 1 * trail
  }
}

/** Temperatura local: o alto é mais frio. */
export function altitudeTempOffset(t: Terrain, x: number, y: number): number {
  return -(t.height[idx(x, y)]! - 0.3) * 14
}

const cache = new Map<string, Terrain>()

/** Terreno de um universo. Sem versão: o gerador atual (universos novos). */
export function getTerrain(seed: string, version: number = TERRAIN_VERSION): Terrain {
  const key = `${seed}:v${version}`
  let t = cache.get(key)
  if (!t) {
    t = generateTerrain(seed, version)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
    cache.set(key, t)
  }
  return t
}

/** Terreno a partir dos metadados do universo (universos antigos não guardavam a versão: v1). */
export const terrainOf = (meta: { readonly seed: string; readonly terrainVersion?: number }): Terrain => getTerrain(meta.seed, meta.terrainVersion ?? 1)

export function generateTerrain(seed: string, version: number = TERRAIN_VERSION): Terrain {
  return version >= 2 ? generateTerrainV2(seed) : generateTerrainV1(seed)
}

function generateTerrainV1(seed: string): Terrain {
  const N = SIZE
  const rng = Rng.fromSeed(seed, 'world:terrain:v1')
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
  // Campos do v2 que o v1 não tinha: água num só nível, sem correnteza, copa pela floresta.
  const waterLevel = new Float32Array(N * N)
  const canopy = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) {
    if (water[i]) waterLevel[i] = WATER_LEVEL
    canopy[i] = biome[i] === Biome.Forest ? 0.85 : biome[i] === Biome.Grass ? 0.08 : 0
  }
  return {
    seed,
    version: 1,
    size: N,
    height,
    biome,
    waterDistance,
    moisture,
    riverSide,
    spawns,
    mountainEdge,
    waterLevel,
    flow: new Float32Array(N * N * 2),
    canopy,
    trail: new Uint8Array(N * N),
    trails: [],
    landmarks: []
  }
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
