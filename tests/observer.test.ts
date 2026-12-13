import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { genesis } from '../src/simulation/genesis.ts'
import { beingViews, mindView } from '../src/simulation/observer.ts'

describe('Observatório: visões da mente', () => {
  const g = genesis({ kind: 'laboratory', seed: 'observador' })
  g.sim.run(2 * TICKS_PER_DAY)
  const view = g.sim.view

  it('lista os habitantes com posição e o que estão fazendo', () => {
    const beings = beingViews(view)
    expect(beings.map((b) => b.name)).toContain('Adam')
    const adam = beings.find((b) => b.id === 'E001')!
    expect(adam.alive).toBe(true)
    expect(Number.isInteger(adam.x) && Number.isInteger(adam.y)).toBe(true)
  })

  it('mostra crenças com a verdade do mundo ao lado, só para o criador', () => {
    const m = mindView(view, 'E001')!
    expect(m).not.toBeNull()
    const tasted = m.beliefs.filter((b) => b.scope === 'aparência')
    expect(tasted.length).toBeGreaterThan(0)
    for (const b of tasted) expect(b.truth).not.toBeNull()
    // Generalizações por característica não têm "verdade" única.
    for (const b of m.beliefs.filter((x) => x.scope === 'característica')) expect(b.truth).toBeNull()
  })

  it('não expõe referências ao estado (cópias, para não alterar o universo)', () => {
    const m = mindView(view, 'E001')!
    m.seen[0] = 12345
    m.capacities[0]!.level = 99
    expect(view.minds.byId.E001!.seen[0]).not.toBe(12345)
    expect(view.minds.byId.E001!.capacities.exploration.level).toBeLessThan(1)
  })

  it('habitante desconhecido retorna null', () => {
    expect(mindView(view, 'E999')).toBeNull()
  })
})
