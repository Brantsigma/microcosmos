import type { Engine } from '../core/simulation.ts'
import { worldEngine } from '../world/world-engine.ts'
import { faunaEngine } from '../world/fauna.ts'
import { entityActionEngine, entityBodyEngine } from '../entities/entity-engine.ts'
import { cognitiveEngine } from '../cognition/cognitive-engine.ts'
import { socialEngine } from '../social/social-engine.ts'

/**
 * Ordem dos motores em cada tick (ARCHITECTURE §3).
 * WORLD (clima, luz, plantas → fauna) → ENTITY (ataques, corpo, percepção)
 * → COGNITIVE (mente, decisão) → ENTITY (ações) → SOCIAL (relações, gestos).
 * EVOLUTION fica para depois do Experiment 001.
 */
export function defaultEngines(): Engine<any>[] {
  return [worldEngine, faunaEngine, entityBodyEngine, cognitiveEngine, entityActionEngine, socialEngine]
}
