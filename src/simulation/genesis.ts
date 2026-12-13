import { freshId, freshSeed } from '../core/entropy.ts'
import type { SimEvent } from '../core/events.ts'
import { Simulation } from '../core/simulation.ts'
import type { UniverseKind, UniverseState } from '../core/state.ts'
import { ENGINE_VERSION } from '../core/version.ts'
import { defaultEngines } from './engines.ts'
import { initialWorld } from '../world/world-engine.ts'

export interface GenesisOptions {
  name?: string
  /** Só para universos de laboratório. Um universo canônico sempre nasce de entropia nova. */
  seed?: string
  kind?: UniverseKind
  nowReal?: number
}

export function initialState(opts: GenesisOptions = {}): UniverseState {
  const kind = opts.kind ?? 'canonical'
  if (kind === 'canonical' && opts.seed !== undefined) {
    throw new Error('Universo canônico não aceita semente fixa: use kind "laboratory" (VISION §5).')
  }
  const seed = opts.seed ?? freshSeed()
  return {
    meta: {
      id: freshId('universe'),
      name: opts.name ?? 'Genesis',
      seed,
      engineVersion: ENGINE_VERSION,
      kind,
      createdAtReal: opts.nowReal ?? Date.now()
    },
    tick: 0,
    seqCursor: 1,
    rng: {},
    world: initialWorld(seed),
    entities: { byId: {} }
  }
}

/** GENESIS PROTOCOL: cria o universo e registra seus primeiros eventos. */
export function genesis(opts: GenesisOptions = {}): { sim: Simulation; events: SimEvent[] } {
  const state = initialState(opts)
  const sim = new Simulation(state, defaultEngines())
  const protocol = sim.emit({
    type: 'genesis.protocol',
    actor: 'genesis',
    relevance: 1,
    summary: 'GENESIS PROTOCOL iniciado',
    data: { engineVersion: ENGINE_VERSION, kind: state.meta.kind }
  })
  sim.emit({
    type: 'genesis.environment',
    actor: 'genesis',
    relevance: 1,
    summary: 'Ambiente artificial inicializado',
    causes: [protocol.seq]
  })
  sim.emit({
    type: 'genesis.conditions',
    actor: 'genesis',
    relevance: 1,
    summary: `Condições iniciais geradas · semente ${state.meta.seed.slice(0, 8)}…`,
    data: { seed: state.meta.seed },
    causes: [protocol.seq]
  })
  return { sim, events: sim.drainEvents() }
}

/**
 * Atualiza um estado salvo por uma versão anterior do motor, sem perder a
 * história. Ex.: um universo nascido em G0 ganha o jardim ao abrir em G1.
 */
export function upgradeState(state: UniverseState): UniverseState {
  const s = structuredClone(state)
  const fresh = initialWorld(s.meta.seed)
  s.world.weather ??= fresh.weather
  s.world.plants ??= fresh.plants
  return s
}

/** Retoma um universo a partir de um snapshot. */
export function resume(state: UniverseState): Simulation {
  return new Simulation(upgradeState(state), defaultEngines())
}
