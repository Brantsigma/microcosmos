import { hash128 } from '../core/rng.ts'

/**
 * Ruído de valor 2D determinístico (mesma semente → mesmo terreno).
 * Puro TypeScript, sem dependências: roda igual na simulação e no Observatório.
 */
export class ValueNoise {
  private readonly perm: Uint16Array
  private readonly values: Float32Array

  constructor(seed: string) {
    const [a, b, c, d] = hash128(seed)
    let s = (a ^ b ^ c ^ d) >>> 0 || 1
    const rand = () => {
      // xorshift32
      s ^= s << 13
      s >>>= 0
      s ^= s >>> 17
      s ^= s << 5
      s >>>= 0
      return s / 4294967296
    }
    this.values = new Float32Array(256)
    this.perm = new Uint16Array(512)
    const p = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[p[i], p[j]] = [p[j]!, p[i]!]
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]!
    for (let i = 0; i < 256; i++) this.values[i] = rand()
  }

  private lattice(ix: number, iy: number): number {
    return this.values[this.perm[(this.perm[ix & 255]! + iy) & 511]!]!
  }

  /** Valor em [0, 1]. */
  sample(x: number, y: number): number {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const v00 = this.lattice(x0, y0)
    const v10 = this.lattice(x0 + 1, y0)
    const v01 = this.lattice(x0, y0 + 1)
    const v11 = this.lattice(x0 + 1, y0 + 1)
    const top = v00 + (v10 - v00) * sx
    const bottom = v01 + (v11 - v01) * sx
    return top + (bottom - top) * sy
  }

  /** Soma de oitavas (fBm), normalizada para [0, 1]. */
  fbm(x: number, y: number, octaves = 4, lacunarity = 2, gain = 0.5): number {
    let amp = 1
    let freq = 1
    let sum = 0
    let norm = 0
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.sample(x * freq + o * 17.3, y * freq + o * 9.1)
      norm += amp
      amp *= gain
      freq *= lacunarity
    }
    return sum / norm
  }
}

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))
