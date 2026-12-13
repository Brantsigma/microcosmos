import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { initialState, upgradeState } from '../src/simulation/genesis.ts'
import { EXT, MARGIN, ei, fieldOf } from '../src/observatory/garden/space.ts'
import { Biome, getTerrain, idx, SIZE, TERRAIN_VERSION, terrainOf } from '../src/world/terrain.ts'

/**
 * O jardim ganhou um gerador novo (v2: vales, meandros, lago, alagados,
 * cachoeira, trilhas). Universos que já existem precisam continuar com o
 * terreno com que nasceram, bit a bit.
 */

function hashTerrain(seed: string, version: number): string {
  const t = getTerrain(seed, version)
  const h = createHash('sha256')
  h.update(Buffer.from(t.height.buffer))
  h.update(Buffer.from(t.biome.buffer))
  h.update(Buffer.from(t.moisture.buffer))
  h.update(JSON.stringify(t.spawns))
  return h.digest('hex').slice(0, 16)
}

describe('versões do terreno', () => {
  it('v1 é idêntico ao terreno do motor 0.4/0.5 (universos antigos não mudam)', () => {
    // Valores calculados com o código do commit 68712c0, antes do gerador v2.
    expect(hashTerrain('alfa', 1)).toBe('3c305d51b6c1df18')
    expect(hashTerrain('beta', 1)).toBe('7c20195e0cb21e7e')
    expect(hashTerrain('2ef672a1-teste', 1)).toBe('7c4500b3b5d3d4ae')
  })

  it('universo salvo sem versão de terreno abre como v1; universo novo nasce com a versão atual', () => {
    const old = initialState({ kind: 'laboratory', seed: 'alfa', terrainVersion: 1 })
    delete (old.meta as { terrainVersion?: number }).terrainVersion
    const up = upgradeState(old)
    expect(up.meta.terrainVersion).toBe(1)
    expect(terrainOf(up.meta).version).toBe(1)
    const fresh = initialState({ kind: 'laboratory', seed: 'alfa' })
    expect(fresh.meta.terrainVersion).toBe(TERRAIN_VERSION)
    expect(TERRAIN_VERSION).toBe(2)
  })

  it.each(['alfa', 'beta', 'gama', 'delta'])('v2 (%s): lugares marcantes, trilhas, alagado e cachoeira', (seed) => {
    const t = getTerrain(seed, 2)
    const kinds = new Set(t.landmarks.map((l) => l.kind))
    for (const k of ['waterfall', 'lake', 'lookout', 'ancient-tree', 'clearing', 'boulders'] as const) expect(kinds.has(k)).toBe(true)
    expect(t.trails.length).toBeGreaterThan(3)
    expect(t.trail.filter((v) => v > 0).length).toBeGreaterThan(150)
    expect(t.biome.filter((b) => b === Biome.Marsh).length).toBeGreaterThan(200)
    // Água tem nível próprio (o rio desce), e existe um degrau de cachoeira.
    let drop = 0
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE - 1; x++) {
        const a = t.waterLevel[idx(x, y)]!
        const b = t.waterLevel[idx(x + 1, y)]!
        if (a > 0 && b > 0) drop = Math.max(drop, Math.abs(a - b))
      }
    }
    expect(drop).toBeGreaterThan(0.05)
    // Toda célula de água tem superfície acima do leito.
    for (let i = 0; i < SIZE * SIZE; i++) {
      const b = t.biome[i]
      if (b !== Biome.ShallowWater && b !== Biome.DeepWater) continue
      expect(t.waterLevel[i]!).toBeGreaterThan(0)
      expect(t.waterLevel[i]!).toBeGreaterThanOrEqual(t.height[i]! - 1e-6)
    }
  })

  it('campo do diorama: o jardim inteiro fica dentro do recorte e as trilhas viram linhas contínuas', () => {
    const t = getTerrain('alfa', 2)
    const f = fieldOf(t)
    let inside = 0
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const k = ei(x + MARGIN, y + MARGIN)
        expect(f.island[k]!).toBeGreaterThan(0.5)
        inside += f.inside[k]!
      }
    }
    expect(inside).toBe(SIZE * SIZE)
    expect(f.height.length).toBe(EXT * EXT)
    // Toda célula de trilha (fora d'água) fica perto do traçado suavizado.
    let near = 0
    let total = 0
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (!t.trail[i]) continue
      total++
      const k = ei((i % SIZE) + MARGIN, Math.floor(i / SIZE) + MARGIN)
      if (f.trail[k]! > 0.4) near++
    }
    expect(near / total).toBeGreaterThan(0.9)
  })
})
