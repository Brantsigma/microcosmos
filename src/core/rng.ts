/**
 * Aleatoriedade do universo.
 *
 * - A semente do universo vem de entropia real no Genesis (ver entropy.ts):
 *   cada universo é único.
 * - Dada a semente, tudo é determinístico: dá para depurar, salvar e retomar.
 * - Um fluxo independente por domínio ("weather", "entity:001:decision"…),
 *   para que mudar o clima não altere "por tabela" as escolhas de um habitante.
 *
 * Gerador: sfc32 (rápido, 128 bits de estado, serializável).
 */

export type RngState = [number, number, number, number]

/** Hash de string para 128 bits (cyrb128). */
export function hash128(str: string): RngState {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

export class Rng {
  private s: RngState

  constructor(state: RngState) {
    this.s = [...state] as RngState
    // Estado todo zero é degenerado.
    if (state.every((x) => x === 0)) this.s[0] = 1
  }

  static fromSeed(seed: string, domain: string): Rng {
    const r = new Rng(hash128(`${seed}::${domain}`))
    for (let i = 0; i < 12; i++) r.nextUint32()
    return r
  }

  nextUint32(): number {
    let [a, b, c, d] = this.s
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    this.s = [a >>> 0, b >>> 0, c >>> 0, d >>> 0]
    return t >>> 0
  }

  /** [0, 1) */
  next(): number {
    return this.nextUint32() / 4294967296
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next()
  }

  int(minInclusive: number, maxExclusive: number): number {
    return minInclusive + Math.floor(this.next() * (maxExclusive - minInclusive))
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick em lista vazia')
    return items[this.int(0, items.length)] as T
  }

  /** Distribuição normal (Box–Muller). */
  normal(mean = 0, sd = 1): number {
    const u = 1 - this.next()
    const v = this.next()
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  getState(): RngState {
    return [...this.s] as RngState
  }
}

/**
 * Conjunto de fluxos por domínio. Os estados entram no snapshot, então
 * retomar um universo salvo continua exatamente a mesma sequência.
 */
export class RngStreams {
  private readonly streams = new Map<string, Rng>()
  private readonly seed: string

  constructor(seed: string, saved: Record<string, RngState> = {}) {
    this.seed = seed
    for (const [domain, state] of Object.entries(saved)) this.streams.set(domain, new Rng(state))
  }

  get(domain: string): Rng {
    let r = this.streams.get(domain)
    if (!r) {
      r = Rng.fromSeed(this.seed, domain)
      this.streams.set(domain, r)
    }
    return r
  }

  serialize(): Record<string, RngState> {
    const out: Record<string, RngState> = {}
    for (const [domain, r] of [...this.streams].sort(([a], [b]) => a.localeCompare(b))) out[domain] = r.getState()
    return out
  }
}
