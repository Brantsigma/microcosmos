import { freshId, freshSeed } from '../core/entropy.ts'
import type { SimEvent } from '../core/events.ts'
import { Simulation } from '../core/simulation.ts'
import type { UniverseKind, UniverseState } from '../core/state.ts'
import { ENGINE_VERSION } from '../core/version.ts'
import { defaultEngines } from './engines.ts'
import { initialWorld } from '../world/world-engine.ts'
import { TERRAIN_VERSION } from '../world/terrain.ts'
import { introduceEntities } from './population.ts'
import { emptySocial } from '../social/types.ts'

export interface GenesisOptions {
  name?: string
  /** Só para universos de laboratório. Um universo canônico sempre nasce de entropia nova. */
  seed?: string
  kind?: UniverseKind
  nowReal?: number
  /** Gerador de terreno (padrão: o atual). Versões antigas só para comparação e testes. */
  terrainVersion?: number
}

export function initialState(opts: GenesisOptions = {}): UniverseState {
  const kind = opts.kind ?? 'canonical'
  if (kind === 'canonical' && opts.seed !== undefined) {
    throw new Error('Universo canônico não aceita semente fixa: use kind "laboratory" (VISION §5).')
  }
  const seed = opts.seed ?? freshSeed()
  const terrainVersion = opts.terrainVersion ?? TERRAIN_VERSION
  return {
    meta: {
      id: freshId('universe'),
      name: opts.name ?? 'Genesis',
      seed,
      engineVersion: ENGINE_VERSION,
      kind,
      createdAtReal: opts.nowReal ?? Date.now(),
      terrainVersion
    },
    tick: 0,
    seqCursor: 1,
    rng: {},
    world: initialWorld(seed, terrainVersion),
    entities: { byId: {}, harvests: [], nextHarvestSeq: 1, attackCursor: 0 },
    minds: { byId: {} },
    social: emptySocial()
  }
}

/** GENESIS PROTOCOL: cria o universo e registra seus primeiros eventos. */
export function genesis(opts: GenesisOptions = {}): { sim: Simulation; events: SimEvent[] } {
  const state = initialState(opts)
  const births = introduceEntities(state)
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
  for (const b of births) sim.emit({ ...b, causes: [protocol.seq] })
  return { sim, events: sim.drainEvents() }
}

/**
 * Atualiza um estado salvo por uma versão anterior do motor, sem perder a
 * história. Ex.: um universo nascido em G0 ganha o jardim ao abrir em G1.
 */
export function upgradeState(state: UniverseState): UniverseState {
  const s = structuredClone(state)
  s.meta.terrainVersion ??= 1
  const fresh = initialWorld(s.meta.seed, s.meta.terrainVersion)
  s.world.weather ??= fresh.weather
  s.world.plants ??= fresh.plants
  s.world.harvestCursor ??= 0
  s.entities.harvests ??= []
  s.entities.nextHarvestSeq ??= 1
  s.world.animals ??= fresh.animals
  s.world.attacks ??= []
  s.world.nextAttackSeq ??= 1
  s.entities.attackCursor ??= 0
  s.minds ??= { byId: {} }
  s.social ??= emptySocial()
  for (const m of Object.values(s.minds.byId)) {
    m.retrieval ??= null
    m.activePlan ??= null
    m.creatures ??= {}
    m.others ??= {}
    m.socialNeed ??= 0.5
    m.lastGesture ??= -1e9
    m.observedIntake ??= []
    m.restless ??= 0
    m.lastCall ??= -1e9
    // Valores de lugar inflados pelo antigo sono que piscava a cada minuto.
    for (const [b, v] of Object.entries(m.placeValue)) m.placeValue[Number(b)] = Math.max(-12, Math.min(12, v))
  }
  s.social.today ??= null
  s.social.together ??= {}
  return s
}

/**
 * Retoma um universo a partir de um snapshot. Se ele nasceu antes de os
 * habitantes existirem (G0/G1), os primeiros habitantes surgem agora, como
 * se o criador os introduzisse naquele momento.
 */
export function resume(state: UniverseState): Simulation {
  const s = upgradeState(state)
  const births = introduceEntities(s)
  const sim = new Simulation(s, defaultEngines())
  for (const b of births) sim.emit(b)
  return sim
}
