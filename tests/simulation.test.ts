import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { Simulation, type Engine } from '../src/core/simulation.ts'
import { genesis, initialState, resume } from '../src/simulation/genesis.ts'
import { lightAt } from '../src/world/daylight.ts'

describe('Genesis', () => {
  it('cada universo canônico nasce com semente nova', () => {
    const seeds = new Set(Array.from({ length: 20 }, () => genesis().sim.view.meta.seed))
    expect(seeds.size).toBe(20)
  })
  it('universo canônico recusa semente fixa', () => {
    expect(() => genesis({ seed: 'fixa' })).toThrow(/laboratory/)
    expect(genesis({ seed: 'fixa', kind: 'laboratory' }).sim.view.meta.seed).toBe('fixa')
  })
  it('registra o protocolo de Genesis como marco', () => {
    const { events } = genesis()
    expect(events.map((e) => e.type)).toEqual(['genesis.protocol', 'genesis.environment', 'genesis.conditions', 'entity.born', 'entity.born'])
    expect(events.every((e) => e.relevance === 1)).toBe(true)
    expect(events[1]?.causes).toEqual([events[0]?.seq])
  })
})

describe('simulação', () => {
  it('o mundo amanhece e anoitece', () => {
    const { sim } = genesis()
    sim.run(TICKS_PER_DAY * 2)
    const types = sim.drainEvents().map((e) => e.type)
    expect(types.filter((t) => t === 'world.dawn')).toHaveLength(2)
    expect(types.filter((t) => t === 'world.dusk')).toHaveLength(2)
    expect(lightAt(0.5)).toBeGreaterThan(0.9)
    expect(lightAt(0)).toBe(0)
  })

  it('retomar de um snapshot dá exatamente a mesma história que rodar direto', () => {
    // A propriedade que sustenta a progressão offline e a continuidade.
    const direct = genesis({ kind: 'laboratory', seed: 'continuidade' }).sim
    direct.run(3 * TICKS_PER_DAY + 17)
    const directEvents = direct.drainEvents()

    const split = genesis({ kind: 'laboratory', seed: 'continuidade' }).sim
    split.run(TICKS_PER_DAY + 5)
    const first = split.drainEvents()
    const saved = JSON.parse(JSON.stringify(split.snapshot()))
    const resumed = resume(saved)
    resumed.run(2 * TICKS_PER_DAY + 12)
    const second = resumed.drainEvents()

    expect([...first, ...second]).toEqual(directEvents)
    const a = direct.snapshot()
    const b = resumed.snapshot()
    expect({ ...b, meta: { ...b.meta, id: a.meta.id, createdAtReal: 0 } }).toEqual({ ...a, meta: { ...a.meta, createdAtReal: 0 } })
  })

  it('cada seção do estado tem um único motor dono', () => {
    const e1: Engine<'world'> = { name: 'a', owns: ['world'], update() {} }
    const e2: Engine<'world'> = { name: 'b', owns: ['world'], update() {} }
    expect(() => new Simulation(initialState(), [e1, e2])).toThrow(/dois donos/)
  })

  it('motor só recebe para escrita as seções que possui', () => {
    let seen: string[] = []
    const e: Engine<'world'> = { name: 'w', owns: ['world'], update: ({ own }) => { seen = Object.keys(own) } }
    new Simulation(initialState(), [e]).step()
    expect(seen).toEqual(['world'])
  })
})
