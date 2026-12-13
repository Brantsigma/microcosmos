import { describe, expect, it } from 'vitest'
import { Rng, RngStreams } from '../src/core/rng.ts'

const take = (r: Rng, n: number) => Array.from({ length: n }, () => r.next())

describe('aleatoriedade', () => {
  it('mesma semente e domínio → mesma sequência', () => {
    expect(take(Rng.fromSeed('abc', 'clima'), 20)).toEqual(take(Rng.fromSeed('abc', 'clima'), 20))
  })
  it('sementes diferentes → sequências diferentes', () => {
    expect(take(Rng.fromSeed('abc', 'clima'), 5)).not.toEqual(take(Rng.fromSeed('abd', 'clima'), 5))
  })
  it('fluxos por domínio são independentes', () => {
    const a = new RngStreams('s')
    const b = new RngStreams('s')
    take(a.get('clima'), 1000) // consumir um domínio…
    expect(take(a.get('adam'), 10)).toEqual(take(b.get('adam'), 10)) // …não afeta outro
  })
  it('estado salvo retoma a mesma sequência', () => {
    const a = new RngStreams('s')
    take(a.get('x'), 37)
    const restored = new RngStreams('s', JSON.parse(JSON.stringify(a.serialize())))
    expect(take(restored.get('x'), 10)).toEqual(take(a.get('x'), 10))
  })
  it('distribuição uniforme razoável', () => {
    const xs = take(Rng.fromSeed('u', 'd'), 20000)
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length
    expect(mean).toBeGreaterThan(0.49)
    expect(mean).toBeLessThan(0.51)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...xs)).toBeLessThan(1)
  })
})
