import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY, timeOf } from '../src/core/clock.ts'
import { genesis, resume } from '../src/simulation/genesis.ts'
import { getTerrain, idx, isWater } from '../src/world/terrain.ts'

/**
 * Vida diária (Experiment 001, bloco 2): sono contínuo, inquietação,
 * procura e chamado, resumo do dia. Universos de laboratório (semente fixa).
 */

describe('sono e despertar', () => {
  const g = genesis({ kind: 'laboratory', seed: 'calib-1' })
  const starts: Record<string, Set<number>> = { E001: new Set(), E002: new Set() }
  for (let t = 0; t < 6 * TICKS_PER_DAY; t++) {
    g.sim.run(1)
    for (const id of ['E001', 'E002']) {
      const goal = g.sim.view.minds.byId[id]!.goal
      if (goal?.kind === 'sleep') starts[id]!.add(goal.since)
    }
  }
  const events = [...g.events, ...g.sim.drainEvents()]

  it('dorme a noite em um sono só (sem acordar e dormir de novo a cada minuto)', () => {
    for (const id of ['E001', 'E002']) expect(starts[id]!.size).toBeLessThanOrEqual(6 * 3)
  })

  it('abre os olhos ao nascer e só dorme depois de algum cansaço', () => {
    const awake = events.filter((e) => e.summary.includes('abre os olhos pela primeira vez'))
    expect(awake).toHaveLength(2)
    const firstSleep = events.find((e) => e.summary.includes('dorme pela primeira vez'))
    expect(firstSleep).toBeDefined()
    expect(timeOf(firstSleep!.tick).hour).toBeGreaterThanOrEqual(12)
  })

  it('o valor dos lugares fica limitado (sem inflar a cada despertar)', () => {
    for (const m of Object.values(g.sim.view.minds.byId)) for (const v of Object.values(m.placeValue)) expect(Math.abs(v)).toBeLessThanOrEqual(12)
  })

  it('cada dia ganha um resumo na crônica', () => {
    const days = events.filter((e) => e.type === 'chronicle.day')
    expect(days.length).toBeGreaterThanOrEqual(5)
    expect(days[0]!.summary).toMatch(/^Resumo do dia 001 · /)
    expect(days[0]!.summary).toMatch(/Adam andou \d+,\d km e comeu \d+ vez/)
  })
})

describe('inquietação', () => {
  it('de dia, sem necessidades urgentes, eles andam boa parte do tempo', () => {
    const g = genesis({ kind: 'laboratory', seed: 'calib-2' })
    g.sim.run(4 * TICKS_PER_DAY)
    const moving: Record<string, number> = { E001: 0, E002: 0 }
    let daylight = 0
    for (let t = 0; t < 4 * TICKS_PER_DAY; t++) {
      g.sim.run(1)
      const h = timeOf(g.sim.tick).hour
      if (h < 7 || h >= 18) continue
      daylight++
      for (const id of ['E001', 'E002']) if (g.sim.view.entities.byId[id]!.action.action === 'move') moving[id]!++
    }
    for (const id of ['E001', 'E002']) expect(moving[id]! / daylight).toBeGreaterThan(0.25)
  })
})

describe('procura e chamado', () => {
  it('quem já conhece o outro vai procurá-lo longe da vista, chama e o reencontra', () => {
    const g = genesis({ kind: 'laboratory', seed: 'calib-3' })
    g.sim.run(3 * TICKS_PER_DAY + 2 * 60) // 08:00 do dia 4
    const state = g.sim.snapshot()
    const t = getTerrain(state.meta.seed)
    const adam = state.entities.byId.E001!
    const eve = state.entities.byId.E002!
    // Leva a Eve para longe (como se tivesse se perdido), num lugar seco que os dois já conhecem.
    let far: [number, number] | null = null
    for (let r = 40; r < 70 && !far; r += 2) {
      for (let a = 0; a < 16 && !far; a++) {
        const x = Math.round(adam.x + Math.cos(a * 0.4) * r)
        const y = Math.round(adam.y + Math.sin(a * 0.4) * r)
        if (x < 2 || y < 2 || x > 125 || y > 125 || isWater(t.biome[idx(x, y)]!)) continue
        far = [x, y]
      }
    }
    expect(far).not.toBeNull()
    eve.x = far![0]
    eve.y = far![1]
    eve.asleep = false
    for (const m of Object.values(state.minds.byId)) m.socialNeed = 0.9
    const sim = resume(state)
    let met = false
    for (let i = 0; i < 2 * TICKS_PER_DAY && !met; i++) {
      sim.run(1)
      const a = sim.view.entities.byId.E001!
      const e = sim.view.entities.byId.E002!
      met = Math.hypot(a.x - e.x, a.y - e.y) <= 8 && !a.asleep && !e.asleep
    }
    const events = sim.drainEvents()
    expect(met).toBe(true)
    expect(events.some((e) => e.type === 'social.call')).toBe(true)
  })
})
