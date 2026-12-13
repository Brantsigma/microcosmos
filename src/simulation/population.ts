import type { NewEvent } from '../core/events.ts'
import type { UniverseState } from '../core/state.ts'
import { newMind } from '../cognition/cognitive-engine.ts'
import { newEntity } from '../entities/entity-engine.ts'
import type { Traits } from '../entities/types.ts'
import { getTerrain } from '../world/terrain.ts'

/**
 * Os primeiros habitantes (GENESIS §3). Traços são condições iniciais, não
 * destinos. Nomes são rótulos do criador.
 */
export interface FirstEntitySpec {
  id: string
  name: string
  number: string
  traits: Traits
  speed: number
  spawn: 0 | 1
}

export const ADAM: FirstEntitySpec = {
  id: 'E001',
  name: 'Adam',
  number: '001',
  traits: { curiosity: 0.55, exploration: 0.75, observation: 0.4, planning: 0.35, sociability: 0.7, learning: 0.6 },
  speed: 4,
  spawn: 0
}

export const EVE: FirstEntitySpec = {
  id: 'E002',
  name: 'Eve',
  number: '002',
  traits: { curiosity: 0.8, exploration: 0.45, observation: 0.8, planning: 0.75, sociability: 0.5, learning: 0.6 },
  speed: 3.6,
  spawn: 1
}

export const FIRST_ENTITIES: FirstEntitySpec[] = [ADAM, EVE]

/** Coloca os habitantes que ainda não existem. Retorna os eventos de nascimento. */
export function introduceEntities(state: UniverseState, specs: FirstEntitySpec[] = FIRST_ENTITIES): NewEvent[] {
  const t = getTerrain(state.meta.seed)
  const events: NewEvent[] = []
  for (const spec of specs) {
    if (state.entities.byId[spec.id]) continue
    const { x, y } = t.spawns[spec.spawn]
    state.entities.byId[spec.id] = newEntity(spec.id, spec.name, spec.traits, x, y, state.tick, spec.speed)
    state.minds.byId[spec.id] = newMind(spec.id, spec.traits)
    events.push({
      type: 'entity.born',
      actor: `entity:${spec.id}`,
      relevance: 1,
      summary: `Entidade ${spec.number} (${spec.name}) inicializada`,
      data: { id: spec.id, x, y, traits: spec.traits }
    })
  }
  return events
}
