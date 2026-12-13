import type { Engine } from '../core/simulation.ts'
import { worldEngine } from '../world/world-engine.ts'

/**
 * Ordem dos motores em cada tick (ARCHITECTURE §3).
 * G1: mundo (clima, luz, plantas). Os demais entram nas próximas etapas:
 *   WORLD → ENTITY → COGNITIVE → (resolução de ações) → SOCIAL → EVOLUTION
 */
export function defaultEngines(): Engine<any>[] {
  return [worldEngine]
}
