import type { Engine } from '../core/simulation.ts'
import { worldEngine } from '../world/world-engine.ts'
import { entityActionEngine, entityBodyEngine } from '../entities/entity-engine.ts'
import { cognitiveEngine } from '../cognition/cognitive-engine.ts'

/**
 * Ordem dos motores em cada tick (ARCHITECTURE §3).
 * WORLD → ENTITY (corpo, percepção) → COGNITIVE (mente, decisão) → ENTITY (ações)
 * SOCIAL e EVOLUTION entram depois; em G4, a parte social vive na mente.
 */
export function defaultEngines(): Engine<any>[] {
  return [worldEngine, entityBodyEngine, cognitiveEngine, entityActionEngine]
}
