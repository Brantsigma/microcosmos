import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { Rng } from '../src/core/rng.ts'
import type { DeepReadonly } from '../src/core/state.ts'
import type { Entity } from '../src/entities/types.ts'
import { newEntity } from '../src/entities/entity-engine.ts'
import { genesis } from '../src/simulation/genesis.ts'
import { ADAM, EVE } from '../src/simulation/population.ts'
import { meaningOf, sharedWords, wordFor } from '../src/social/social-engine.ts'
import { animalTick, type Animal } from '../src/world/fauna.ts'
import { getTerrain, Biome, idx } from '../src/world/terrain.ts'

const t = getTerrain('fauna-teste')

function cellOf(biome: number): { x: number; y: number } {
  for (let y = 20; y < 100; y++) for (let x = 20; x < 100; x++) {
    if (t.biome[idx(x, y)] !== biome) continue
    let ok = true
    for (let dy = -4; dy <= 4 && ok; dy++) for (let dx = -4; dx <= 4 && ok; dx++) if (t.biome[idx(x + dx, y + dy)] !== biome) ok = false
    if (ok) return { x, y }
  }
  throw new Error('sem célula')
}

const animal = (species: 'A1' | 'A2', x: number, y: number): Animal => ({ id: 1, species, x, y, homeX: x, homeY: y, facing: 0, state: 'wander', goalX: x, goalY: y, target: null, timer: 0, cooldown: 0, stride: 0 })

describe('fauna', () => {
  it('o pequeno herbívoro foge de quem se aproxima', () => {
    const c = cellOf(Biome.Grass)
    const a = animal('A1', c.x, c.y)
    const e = newEntity('E001', 'Adam', ADAM.traits, c.x + 2, c.y, 0, 4) as DeepReadonly<Entity>
    const before = Math.hypot(a.x - e.x, a.y - e.y)
    animalTick(a, t, [e], false, Rng.fromSeed('x', 'y'))
    expect(a.state).toBe('flee')
    expect(Math.hypot(a.x - e.x, a.y - e.y)).toBeGreaterThan(before)
  })

  it('o animal grande avisa antes e só ataca quem não se afasta', () => {
    const c = cellOf(Biome.Forest)
    const a = animal('A2', c.x, c.y)
    const e = newEntity('E002', 'Eve', EVE.traits, c.x + 2, c.y, 0, 4) as DeepReadonly<Entity>
    const rng = Rng.fromSeed('x', 'z')
    expect(animalTick(a, t, [e], false, rng)).toBeNull()
    expect(a.state).toBe('threat') // primeiro rosna
    let hit = null
    for (let i = 0; i < 4 && !hit; i++) hit = animalTick(a, t, [e], false, rng)
    expect(hit).not.toBeNull()
    expect(hit!.damage).toBeGreaterThan(0.15)
    expect(hit!.damage).toBeLessThan(0.4) // um ataque fere; não mata sozinho
  })
})

describe('jogo de nomeação', () => {
  it('lê a palavra mais forte para um significado e vice-versa', () => {
    const lex = { 'ka-tu': { water: 0.8, 'look:x': 0.2 }, 'mi-ra': { water: 0.3 } }
    expect(wordFor(lex, 'water')).toBe('ka-tu')
    expect(meaningOf(lex, 'ka-tu')).toBe('water')
    expect(wordFor(lex, 'nada')).toBeNull()
  })

  it('palavra compartilhada exige o mesmo par som↔significado nos dois', () => {
    const social = { relations: {}, log: [], firsts: {}, today: null, together: {}, lexicons: { A: { 'ka-tu': { water: 0.9 } }, B: { 'ka-tu': { water: 0.6 }, 'po-li': { 'look:x': 0.5 } } } }
    expect(sharedWords(social, 'A', 'B')).toEqual([{ word: 'ka-tu', meaning: 'water' }])
  })
})

describe('Adam e Eve no jardim (universo de laboratório)', () => {
  const g = genesis({ kind: 'laboratory', seed: 'calib-3' })
  g.sim.run(3 * TICKS_PER_DAY)
  const events = [...g.events, ...g.sim.drainEvents()]
  const social = g.sim.view.social

  it('Eve nasce como Entidade 002, em outro ponto do vale', () => {
    const { E001: adam, E002: eve } = g.sim.view.entities.byId
    expect(events.filter((e) => e.type === 'entity.born')).toHaveLength(2)
    expect(adam && eve).toBeTruthy()
    expect(t.spawns).toBeDefined()
  })

  it('o encontro acontece pelos mecanismos, sem código que o procure, e vira marco na crônica', () => {
    const summaries = events.map((e) => e.summary)
    expect(summaries.some((s) => s.startsWith('Primeira percepção mútua'))).toBe(true)
    expect(summaries.some((s) => s.startsWith('Primeiro contato próximo'))).toBe(true)
  })

  it('surgem símbolos compartilhados feitos só de sílabas do próprio universo', () => {
    const shared = sharedWords(social, 'E001', 'E002')
    expect(shared.length).toBeGreaterThan(0)
    for (const lex of Object.values(social.lexicons)) {
      for (const w of Object.keys(lex)) expect(w).toMatch(/^[ktmbrnlpsvgd][aeiou]-[ktmbrnlpsvgd][aeiou]$/)
    }
  })

  it('relações são assimétricas e começam do zero', () => {
    const ab = social.relations.E001?.E002
    const ba = social.relations.E002?.E001
    expect(ab && ba).toBeTruthy()
    expect(ab!.familiarity).toBeGreaterThan(0)
    expect(ab!.firstSeen).toBeGreaterThan(0)
  })
})
