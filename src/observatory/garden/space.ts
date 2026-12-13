import { ValueNoise, smoothstep, clamp } from '../../world/noise.ts'
import { Biome, idx, SIZE, WATER_LEVEL, type Terrain } from '../../world/terrain.ts'

/**
 * Espaço da cena (só apresentação). 1 unidade = 1 célula = 8 m no plano;
 * a altura normalizada do terreno vira HEIGHT_SCALE unidades.
 *
 * O Observatório desenha um pouco além do jardim simulado: uma moldura de
 * colinas e mata (MARGIN células) que esconde a borda quadrada e termina num
 * recorte orgânico, como um diorama. Nada fora do jardim existe para Adam e
 * Eve; a moldura é só cenário.
 */

export const HEIGHT_SCALE = 16
export const MARGIN = 26
/** Lado da grade estendida (jardim + moldura). */
export const EXT = SIZE + MARGIN * 2

export interface Field {
  /** Altura para desenhar (normalizada), grade EXT×EXT, já com leito de rio aprofundado. */
  height: Float32Array
  /** Nível da água (normalizado) onde há água; 0 onde não há. */
  water: Float32Array
  canopy: Float32Array
  moisture: Float32Array
  /** 0–1: rocha exposta. */
  rock: Float32Array
  sand: Float32Array
  marsh: Float32Array
  trail: Float32Array
  /** 1 dentro do recorte do diorama, 0 fora (bordas suaves). */
  island: Float32Array
  /** 1 no jardim simulado, 0 na moldura. */
  inside: Float32Array
}

const fieldCache = new WeakMap<Terrain, Field>()

export const ei = (ex: number, ey: number): number => ey * EXT + ex

/** Campo estendido (cache por terreno). */
export function fieldOf(t: Terrain): Field {
  let f = fieldCache.get(t)
  if (!f) {
    f = buildField(t)
    fieldCache.set(t, f)
  }
  return f
}

function buildField(t: Terrain): Field {
  const n = EXT * EXT
  const f: Field = {
    height: new Float32Array(n),
    water: new Float32Array(n),
    canopy: new Float32Array(n),
    moisture: new Float32Array(n),
    rock: new Float32Array(n),
    sand: new Float32Array(n),
    marsh: new Float32Array(n),
    trail: new Float32Array(n),
    island: new Float32Array(n),
    inside: new Float32Array(n)
  }
  const hills = new ValueNoise(`${t.seed}:frame:hills`)
  const wobble = new ValueNoise(`${t.seed}:frame:outline`)
  const woods = new ValueNoise(`${t.seed}:frame:woods`)
  const half = SIZE / 2
  for (let ey = 0; ey < EXT; ey++) {
    for (let ex = 0; ex < EXT; ex++) {
      const x = ex - MARGIN
      const y = ey - MARGIN
      const cx = Math.max(0, Math.min(SIZE - 1, x))
      const cy = Math.max(0, Math.min(SIZE - 1, y))
      const ci = idx(cx, cy)
      const out = Math.hypot(x - cx, y - cy) // células fora do jardim
      const k = ei(ex, ey)
      const b = t.biome[ci]!
      const isWater = b === Biome.ShallowWater || b === Biome.DeepWater
      let h = t.height[ci]!
      if (isWater) h = t.waterLevel[ci]! - (b === Biome.DeepWater ? 0.11 : 0.06)
      if (out > 0) {
        // Moldura: o rio continua para fora; o resto sobe em colinas de mata.
        const rise = smoothstep(0, MARGIN * 0.55, out)
        const hill = 0.1 + 0.24 * hills.fbm(x / 13, y / 13, 4)
        if (!isWater) h += rise * hill
        f.canopy[k] = clamp(0.55 + 0.6 * (woods.fbm(x / 9, y / 9, 3) - 0.5) + rise * 0.3, 0, 1) * (isWater ? 0 : 1)
        f.moisture[k] = t.moisture[ci]!
      } else {
        f.canopy[k] = t.canopy[ci]!
        f.moisture[k] = t.moisture[ci]!
        f.inside[k] = 1
        f.trail[k] = t.trail[ci]!
      }
      if (isWater) f.water[k] = t.waterLevel[ci]!
      f.height[k] = h
      f.rock[k] = b === Biome.Rock ? 1 : 0
      f.sand[k] = b === Biome.Shore ? 1 : 0
      f.marsh[k] = b === Biome.Marsh ? 1 : 0
      // Recorte do diorama: quadrado arredondado com bordas irregulares.
      const dx = Math.max(0, Math.abs(x - half + 0.5) - (half - 6))
      const dy = Math.max(0, Math.abs(y - half + 0.5) - (half - 6))
      const r = Math.hypot(dx, dy)
      const limit = MARGIN + 2 + (wobble.fbm(Math.atan2(y - half, x - half) * 3 + 10, 0.5, 3) - 0.5) * 12
      f.island[k] = smoothstep(limit + 1, limit - 1, r)
    }
  }
  // Trilhas: distância até o traçado suavizado (curvas em vez de degraus de célula).
  f.trail.fill(0)
  const smoothPath = (pts: [number, number][]) => {
    let p = pts
    for (let it = 0; it < 2; it++) {
      const out: [number, number][] = [p[0]!]
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i]!
        const b = p[i + 1]!
        out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75])
      }
      out.push(p[p.length - 1]!)
      p = out
    }
    return p
  }
  const isWater = (x: number, y: number) => {
    const b = t.biome[idx(Math.round(x), Math.round(y))]
    return b === Biome.ShallowWater || b === Biome.DeepWater
  }
  for (const path of t.trails) {
    if (path.length < 2) continue
    const pts = smoothPath(path.map((c) => [c.x, c.y] as [number, number]))
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]!
      const [bx, by] = pts[i + 1]!
      if (isWater(ax, ay) || isWater(bx, by)) continue
      const x0 = Math.floor(Math.min(ax, bx)) - 2
      const x1 = Math.ceil(Math.max(ax, bx)) + 2
      const y0 = Math.floor(Math.min(ay, by)) - 2
      const y1 = Math.ceil(Math.max(ay, by)) + 2
      const dx = bx - ax
      const dy = by - ay
      const len2 = dx * dx + dy * dy || 1
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue
          const tt = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
          const d = Math.hypot(x - (ax + dx * tt), y - (ay + dy * tt))
          const k = ei(x + MARGIN, y + MARGIN)
          f.trail[k] = Math.max(f.trail[k]!, 1 - d / 2)
        }
      }
    }
  }
  // Rocha também onde a moldura fica íngreme.
  for (let ey = 1; ey < EXT - 1; ey++) {
    for (let ex = 1; ex < EXT - 1; ex++) {
      const k = ei(ex, ey)
      if (f.inside[k]) continue
      const g = Math.hypot(f.height[k + 1]! - f.height[k - 1]!, f.height[k + EXT]! - f.height[k - EXT]!) / 2
      f.rock[k] = Math.max(f.rock[k]!, smoothstep(0.03, 0.05, g))
    }
  }
  return f
}

/** Catmull-Rom 1D. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))

/** Amostra bicúbica de uma grade EXT×EXT em coordenadas do jardim (células, podem ser fracionárias e negativas). */
export function sampleField(grid: Float32Array, x: number, y: number): number {
  const gx = clamp(x + MARGIN, 0, EXT - 1.001)
  const gy = clamp(y + MARGIN, 0, EXT - 1.001)
  const x1 = Math.floor(gx)
  const y1 = Math.floor(gy)
  const fx = gx - x1
  const fy = gy - y1
  const at = (xx: number, yy: number) => grid[ei(Math.max(0, Math.min(EXT - 1, xx)), Math.max(0, Math.min(EXT - 1, yy)))]!
  const row = (yy: number) => cr(at(x1 - 1, yy), at(x1, yy), at(x1 + 1, yy), at(x1 + 2, yy), fx)
  return cr(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), fy)
}

/** Altura da superfície desenhada (unidades de cena) em coordenadas do jardim. */
export function surfaceY(t: Terrain, x: number, y: number): number {
  return sampleField(fieldOf(t).height, x, y) * HEIGHT_SCALE
}

/** Nível da água mais próxima (unidades de cena) ou null se não há água ali. */
export function waterY(t: Terrain, x: number, y: number): number | null {
  const f = fieldOf(t)
  const ex = Math.round(x + MARGIN)
  const ey = Math.round(y + MARGIN)
  if (ex < 0 || ey < 0 || ex >= EXT || ey >= EXT) return null
  const w = f.water[ei(ex, ey)]!
  return w > 0 ? w * HEIGHT_SCALE : null
}

export const SEA = WATER_LEVEL * HEIGHT_SCALE
