import type { Engine } from '../core/simulation.ts'
import { daylightEngine } from '../world/daylight.ts'

/**
 * Ordem dos motores em cada tick (ARCHITECTURE §3).
 * G0 tem só o ciclo de dia e noite; os demais entram nas próximas etapas:
 *   WORLD → ENTITY → COGNITIVE → (resolução de ações) → SOCIAL → EVOLUTION
 */
export function defaultEngines(): Engine<any>[] {
  return [daylightEngine]
}
