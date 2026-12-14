import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { blameSickness, learnFromEating, predict } from '../src/cognition/beliefs.ts'
import { practice } from '../src/cognition/capacities.ts'
import { newMind } from '../src/cognition/cognitive-engine.ts'
import { ADAM } from '../src/simulation/population.ts'
import { genesis } from '../src/simulation/genesis.ts'
import { SPECIES } from '../src/world/plants.ts'

const RED_BERRY = SPECIES.P1.features
const RED_MUSHROOM = SPECIES.P5.features

describe('crenças por característica', () => {
  it('sem experiência, nada se sabe', () => {
    const m = newMind('X', ADAM.traits)
    expect(predict(m, RED_BERRY)).toMatchObject({ confidence: 0, tried: false })
  })

  it('generaliza pela cor: depois de bagas vermelhas boas, o cogumelo vermelho parece bom', () => {
    const m = newMind('X', ADAM.traits)
    for (let i = 0; i < 4; i++) learnFromEating(m, RED_BERRY, i, 0.07, 0.015, 0.5)
    const guess = predict(m, RED_MUSHROOM)
    expect(guess.tried).toBe(false)
    expect(guess.nutrition).toBeGreaterThan(0.03) // herdou a boa fama do vermelho
    expect(guess.sickness).toBeLessThan(0.1)
  })

  it('uma única experiência ruim cria aversão forte (efeito Garcia)', () => {
    const m = newMind('X', ADAM.traits)
    for (let i = 0; i < 4; i++) learnFromEating(m, RED_BERRY, i, 0.07, 0.015, 0.5)
    learnFromEating(m, RED_MUSHROOM, 400, 0.02, 0, 0.5)
    const blamed = blameSickness(m, 405, 0.9)
    expect(blamed).toHaveLength(1)
    expect(predict(m, RED_MUSHROOM).sickness).toBeGreaterThan(0.7)
    // A baga vermelha continua boa: a culpa vai para a aparência específica.
    expect(predict(m, RED_BERRY).sickness).toBeLessThan(0.2)
  })

  it('o mal-estar só é atribuído ao que foi comido nas últimas horas', () => {
    const m = newMind('X', ADAM.traits)
    learnFromEating(m, RED_MUSHROOM, 0, 0.02, 0, 0.5)
    expect(blameSickness(m, 600, 0.9)).toHaveLength(0)
  })
})

describe('Cognitive Development', () => {
  it('capacidade não cresce com o tempo, só com uso bem-sucedido', () => {
    const m = newMind('X', ADAM.traits)
    const start = m.capacities.planning.level
    for (let i = 0; i < 100; i++) practice(m, 'planning', 0, 0.6)
    expect(m.capacities.planning.level).toBe(start)
    for (let i = 0; i < 100; i++) practice(m, 'planning', 1, 0.6)
    expect(m.capacities.planning.level).toBeGreaterThan(start + 0.2)
    expect(m.capacities.planning.level).toBeLessThan(1)
  })
})

describe('Adam no jardim (universo de laboratório)', () => {
  const g = genesis({ kind: 'laboratory', seed: 'adam-teste' })
  const sim = g.sim
  sim.run(8 * TICKS_PER_DAY)
  const events = [...g.events, ...sim.drainEvents()]
  const adam = sim.view.entities.byId.E001!
  const mind = sim.view.minds.byId.E001!

  it('nasce como Entidade 001', () => {
    expect(events.some((e) => e.type === 'entity.born' && e.summary.includes('Adam'))).toBe(true)
  })

  it('sobrevive à primeira semana e descobre a água sozinho', () => {
    expect(adam.alive).toBe(true)
    expect(events.some((e) => e.data.key === 'drink')).toBe(true)
    expect(mind.beliefs.water!.hydration).toBeGreaterThan(0.1)
  })

  it('aprende o valor real dos alimentos que come', () => {
    const golden = mind.beliefs['look:yellow|plain|oval|large|tree']
    const berry = mind.beliefs['look:red|plain|round|small|bush']
    const known = [golden, berry].filter((b) => b && b.n >= 2)
    expect(known.length).toBeGreaterThan(0)
    for (const b of known) expect(b!.nutrition).toBeGreaterThan(0.05)
  })

  it('explora o jardim e guarda um mapa mental', () => {
    expect(mind.stats.cellsSeen).toBeGreaterThan(3000)
    expect(Object.keys(mind.places).length).toBeGreaterThan(50)
  })

  it('o comportamento muda: registros diários mostram a distribuição de objetivos', () => {
    expect(mind.history.length).toBeGreaterThanOrEqual(7)
    const first = mind.history[0]!.goals
    const last = mind.history.at(-1)!.goals
    expect(first).not.toEqual(last)
  })
})

describe('memória episódica de longo prazo', () => {
  it('lembranças intensas são consolidadas no sono e sobrevivem a meses; as banais somem', async () => {
    const { remember, consolidate, decayEpisodes } = await import('../src/memory/episodic.ts')
    const m = newMind('X', ADAM.traits)
    remember(m, { tick: 0, kind: 'attacked', x: 10, y: 10, valence: -1, arousal: 1, note: 'ferido', novelty: 1 }, 100)
    remember(m, { tick: 0, kind: 'walk', x: 50, y: 50, valence: 0, arousal: 0.1, note: 'andou', novelty: 0 }, 100)
    consolidate(m, 1000)
    for (let h = 0; h < 24 * 90; h++) {
      decayEpisodes(m)
      if (h % 24 === 0) consolidate(m, 1000 + h * 60)
    }
    expect(m.episodes.map((e) => e.note)).toEqual(['ferido'])
  })
})
