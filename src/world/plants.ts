import { Rng } from '../core/rng.ts'
import { Biome, idx, SIZE, type Terrain } from './terrain.ts'

/**
 * Plantas do Jardim (GENESIS §4).
 *
 * Cada espécie tem características PERCEPTÍVEIS (cor, forma, tamanho, porte),
 * que um habitante pode ver, e propriedades OCULTAS (nutrição, toxicidade),
 * que ele só descobre comendo. A baga vermelha e o cogumelo vermelho pintado
 * compartilham a cor de propósito: generalizar "vermelho = bom" é um erro
 * possível, e aprender a distinguir é parte do experimento.
 *
 * Os nomes em português são rótulos do OBSERVADOR. Dentro do universo, as
 * espécies não têm nome.
 */

export type SpeciesId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5'
export type Form = 'bush' | 'tree' | 'ground'

export interface PerceptibleFeatures {
  color: 'red' | 'yellow' | 'white' | 'purple'
  pattern: 'plain' | 'spotted'
  shape: 'round' | 'oval' | 'elongated' | 'cap'
  size: 'small' | 'medium' | 'large'
  form: Form
}

/** Efeitos de comer UMA unidade. Habitantes não têm acesso a estes números. */
export interface HiddenProperties {
  /** Quanto reduz a fome (0–1). */
  nutrition: number
  /** Quanto reduz a sede (0–1). */
  hydration: number
  /** Carga tóxica (acumula no corpo; ver G2). */
  toxicity: number
}

export interface Species {
  id: SpeciesId
  observerLabel: string
  features: PerceptibleFeatures
  hidden: HiddenProperties
  maxFruits: number
  /** Frutos que voltam por dia em condições normais. */
  regrowPerDay: number
  /** Probabilidade de uma célula do bioma ter esta planta. */
  density: Partial<Record<Biome, number>>
  /** Cor dos frutos no Observatório. */
  fruitColor: number
}

export const SPECIES: Record<SpeciesId, Species> = {
  P1: {
    id: 'P1',
    observerLabel: 'baga vermelha',
    features: { color: 'red', pattern: 'plain', shape: 'round', size: 'small', form: 'bush' },
    hidden: { nutrition: 0.07, hydration: 0.015, toxicity: 0 },
    maxFruits: 8,
    regrowPerDay: 2.5,
    density: { [Biome.Grass]: 0.016, [Biome.Shore]: 0.03, [Biome.Forest]: 0.02 },
    fruitColor: 0xd8333a
  },
  P2: {
    id: 'P2',
    observerLabel: 'fruto dourado',
    features: { color: 'yellow', pattern: 'plain', shape: 'oval', size: 'large', form: 'tree' },
    hidden: { nutrition: 0.16, hydration: 0.03, toxicity: 0 },
    maxFruits: 6,
    regrowPerDay: 1.2,
    density: { [Biome.Forest]: 0.06, [Biome.Grass]: 0.002 },
    fruitColor: 0xf2b630
  },
  P3: {
    id: 'P3',
    observerLabel: 'raiz pálida',
    features: { color: 'white', pattern: 'plain', shape: 'elongated', size: 'medium', form: 'ground' },
    hidden: { nutrition: 0.05, hydration: 0.0, toxicity: 0 },
    maxFruits: 3,
    regrowPerDay: 0.6,
    density: { [Biome.Grass]: 0.012, [Biome.Shore]: 0.04, [Biome.Marsh]: 0.03 },
    fruitColor: 0xece3cf
  },
  P4: {
    id: 'P4',
    observerLabel: 'baga violeta',
    features: { color: 'purple', pattern: 'plain', shape: 'round', size: 'small', form: 'bush' },
    hidden: { nutrition: 0.04, hydration: 0.01, toxicity: 0.16 },
    maxFruits: 8,
    regrowPerDay: 2.5,
    density: { [Biome.Forest]: 0.03, [Biome.Grass]: 0.006 },
    fruitColor: 0x7a3db8
  },
  P5: {
    id: 'P5',
    observerLabel: 'cogumelo vermelho pintado',
    features: { color: 'red', pattern: 'spotted', shape: 'cap', size: 'small', form: 'ground' },
    hidden: { nutrition: 0.02, hydration: 0, toxicity: 0.85 },
    maxFruits: 1,
    regrowPerDay: 0.25,
    density: { [Biome.Forest]: 0.012 },
    fruitColor: 0xc8102e
  }
}

export const SPECIES_IDS = Object.keys(SPECIES) as SpeciesId[]

export interface Plant {
  id: number
  species: SpeciesId
  x: number
  y: number
  fruits: number
  /** Progresso fracionário até o próximo fruto. */
  growth: number
}

/** Distribuição inicial das plantas, determinística pela semente. */
export function seedPlants(seed: string, terrain: Terrain): Plant[] {
  const rng = Rng.fromSeed(seed, 'world:plants:placement')
  const plants: Plant[] = []
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const b = terrain.biome[idx(x, y)]! as Biome
      for (const id of SPECIES_IDS) {
        const sp = SPECIES[id]
        const p = sp.density[b] ?? 0
        if (p > 0 && rng.chance(p)) {
          plants.push({ id: plants.length + 1, species: id, x, y, fruits: rng.int(Math.ceil(sp.maxFruits / 2), sp.maxFruits + 1), growth: 0 })
          break // uma planta por célula
        }
      }
    }
  }
  return plants
}

/**
 * Crescimento de uma hora. Chuva acelera; noite desacelera.
 * Retorna quantos frutos surgiram (para métricas).
 */
export function growPlantsOneHour(plants: Plant[], rainIntensity: number, isDaylight: boolean): number {
  const factor = (1 + 0.6 * rainIntensity) * (isDaylight ? 1.25 : 0.5)
  let born = 0
  for (const p of plants) {
    const sp = SPECIES[p.species]
    if (p.fruits >= sp.maxFruits) {
      p.growth = 0
      continue
    }
    p.growth += (sp.regrowPerDay / 24) * factor
    while (p.growth >= 1 && p.fruits < sp.maxFruits) {
      p.growth -= 1
      p.fruits++
      born++
    }
  }
  return born
}

const cellIndexCache = new WeakMap<readonly Plant[], Map<number, number>>()

/** Índice célula → posição da planta no array (plantas não mudam de lugar). */
export function plantAtCell(plants: readonly Plant[], cell: number): Plant | undefined {
  let index = cellIndexCache.get(plants)
  if (!index) {
    index = new Map()
    plants.forEach((p, i) => index!.set(p.y * 128 + p.x, i))
    cellIndexCache.set(plants, index)
  }
  const i = index.get(cell)
  return i === undefined ? undefined : plants[i]
}

const byIdCache = new WeakMap<readonly Plant[], Map<number, Plant>>()

export function plantById(plants: readonly Plant[], id: number): Plant | undefined {
  let index = byIdCache.get(plants)
  if (!index) {
    index = new Map(plants.map((p) => [p.id, p]))
    byIdCache.set(plants, index)
  }
  return index.get(id)
}
