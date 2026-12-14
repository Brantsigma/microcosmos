import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { genesis } from '../src/simulation/genesis.ts'
import { SPECIES, seedPlants } from '../src/world/plants.ts'
import { Biome, generateTerrain, idx, inBounds, isWater, moveCost, SIZE, type Cell, type Terrain } from '../src/world/terrain.ts'

const SEEDS = ['alfa', 'beta', 'gama', 'delta', 'epsilon', 'zeta']

/** Alcançável andando, com ou sem atravessar água rasa? */
function reachable(t: Terrain, from: Cell, to: Cell, allowWater: boolean): boolean {
  const seen = new Uint8Array(SIZE * SIZE)
  const stack = [from]
  seen[idx(from.x, from.y)] = 1
  while (stack.length) {
    const c = stack.pop()!
    if (c.x === to.x && c.y === to.y) return true
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = c.x + dx
      const ny = c.y + dy
      if (!inBounds(nx, ny) || seen[idx(nx, ny)]) continue
      if (!Number.isFinite(moveCost(t, nx, ny))) continue
      if (!allowWater && isWater(t.biome[idx(nx, ny)]!)) continue
      seen[idx(nx, ny)] = 1
      stack.push({ x: nx, y: ny })
    }
  }
  return false
}

describe('terreno do jardim', () => {
  it('mesma semente → mesmo jardim; sementes diferentes → jardins diferentes', () => {
    const a = generateTerrain('alfa')
    const b = generateTerrain('alfa')
    const c = generateTerrain('beta')
    expect(Array.from(a.height)).toEqual(Array.from(b.height))
    expect(Array.from(a.biome)).not.toEqual(Array.from(c.biome))
  })

  it.each(SEEDS)('semente %s: tem rio, lago, floresta, campo e montanha', (seed) => {
    const t = generateTerrain(seed)
    const count = (b: number) => t.biome.filter((x) => x === b).length
    expect(count(Biome.ShallowWater)).toBeGreaterThan(300)
    expect(count(Biome.DeepWater)).toBeGreaterThan(15) // centro do lago
    expect(count(Biome.Forest)).toBeGreaterThan(600)
    expect(count(Biome.Grass)).toBeGreaterThan(5000)
    expect(count(Biome.Rock)).toBeGreaterThan(300)
  })

  it.each(SEEDS)('semente %s: Adam e Eve surgem em lados opostos do rio, longe um do outro', (seed) => {
    const t = generateTerrain(seed)
    const [a, e] = t.spawns
    expect(t.biome[idx(a.x, a.y)]).toBe(Biome.Grass)
    expect(t.biome[idx(e.x, e.y)]).toBe(Biome.Grass)
    expect(t.riverSide[idx(a.x, a.y)]).not.toBe(t.riverSide[idx(e.x, e.y)])
    expect(Math.hypot(a.x - e.x, a.y - e.y)).toBeGreaterThanOrEqual(30)
    // O encontro é possível, mas exige atravessar água: nada é garantido.
    expect(reachable(t, a, e, true)).toBe(true)
    expect(reachable(t, a, e, false)).toBe(false)
  })
})

describe('plantas', () => {
  it.each(SEEDS)('semente %s: todas as espécies existem e o veneno é raro', (seed) => {
    const plants = seedPlants(seed, generateTerrain(seed))
    const by = (id: string) => plants.filter((p) => p.species === id).length
    expect(plants.length).toBeGreaterThan(250)
    expect(plants.length).toBeLessThan(1200)
    for (const id of ['P1', 'P2', 'P3', 'P4', 'P5']) expect(by(id)).toBeGreaterThan(0)
    expect(by('P5')).toBeLessThan(by('P1'))
    // uma planta por célula
    expect(new Set(plants.map((p) => `${p.x},${p.y}`)).size).toBe(plants.length)
  })

  it('a baga vermelha e o cogumelo venenoso compartilham a cor (armadilha para generalização)', () => {
    expect(SPECIES.P1.features.color).toBe(SPECIES.P5.features.color)
    expect(SPECIES.P1.hidden.toxicity).toBe(0)
    expect(SPECIES.P5.hidden.toxicity).toBeGreaterThan(0.5)
  })

  it('frutos voltam a crescer com o tempo', () => {
    const { sim } = genesis({ kind: 'laboratory', seed: 'crescimento' })
    const state = sim.snapshot()
    const total = (plants: typeof state.world.plants) => plants.reduce((s, p) => s + p.fruits, 0)
    // Simula colheita de tudo, depois deixa crescer por 3 dias.
    const harvested = sim.view.world.plants as unknown as { fruits: number }[]
    for (const p of harvested) p.fruits = 0
    sim.run(3 * TICKS_PER_DAY)
    expect(total(sim.snapshot().world.plants)).toBeGreaterThan(0.3 * total(state.world.plants))
  })
})

describe('clima', () => {
  it('chove às vezes, e a temperatura fica num intervalo plausível', () => {
    const { sim } = genesis({ kind: 'laboratory', seed: 'clima' })
    let rainyHours = 0
    let minT = Infinity
    let maxT = -Infinity
    for (let h = 0; h < 24 * 30; h++) {
      sim.run(60)
      const w = sim.view.world.weather
      if (w.raining) rainyHours++
      minT = Math.min(minT, w.temperature)
      maxT = Math.max(maxT, w.temperature)
    }
    const fraction = rainyHours / (24 * 30)
    expect(fraction).toBeGreaterThan(0.03)
    expect(fraction).toBeLessThan(0.4)
    expect(minT).toBeGreaterThan(-2)
    expect(maxT).toBeLessThan(36)
    expect(maxT - minT).toBeGreaterThan(6)
  }, 60_000)
})
