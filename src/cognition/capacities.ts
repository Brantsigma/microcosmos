import type { Traits } from '../entities/types.ts'
import type { Capacity, CapacityName, Mind } from './types.ts'

/**
 * Cognitive Development (GENESIS §5.4 da ARCHITECTURE).
 * Cada capacidade é um PARÂMETRO de um mecanismo real e só melhora com uso
 * bem-sucedido. Nunca cresce só porque o tempo passou.
 */

export function initialCapacities(t: Traits): Record<CapacityName, Capacity> {
  const c = (level: number): Capacity => ({ level, uses: 0, successes: 0 })
  return {
    exploration: c(0.25 + 0.25 * t.exploration),
    memory: c(0.3 + 0.1 * t.observation),
    planning: c(0.15 + 0.25 * t.planning),
    socialLearning: c(0.15 + 0.3 * t.observation),
    communication: c(0.1 + 0.1 * t.sociability)
  }
}

/** Reforço: o nível sobe em direção a 1, proporcional ao sucesso e ao traço de aprendizagem. */
export function practice(mind: Mind, name: CapacityName, reward: number, learning: number): { before: number; after: number } {
  const cap = mind.capacities[name]
  const before = cap.level
  cap.uses++
  if (reward > 0) {
    cap.successes++
    cap.level = Math.min(1, cap.level + 0.012 * (0.5 + learning) * reward * (1 - cap.level))
  }
  return { before, after: cap.level }
}

/** Efeitos mecânicos de cada capacidade. */
export const memoryCapacity = (m: Mind): number => Math.round(40 + 260 * m.capacities.memory.level)
export const planningBudget = (m: Mind): number => Math.round(150 + 5000 * m.capacities.planning.level ** 1.5)
export const explorationSamples = (m: Mind): number => Math.round(6 + 40 * m.capacities.exploration.level)
/** Quanto tempo (ticks) uma lembrança de lugar é considerada confiável. */
export const placeTrust = (m: Mind): number => Math.round(600 + 4000 * m.capacities.memory.level)
