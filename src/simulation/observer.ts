import type { DeepReadonly, UniverseState } from '../core/state.ts'
import { lookKey } from '../cognition/beliefs.ts'
import { blockCenter } from '../cognition/decide.ts'
import type { CapacityName, DailyRecord, Emotions, GoalKind, Mind, MindStats } from '../cognition/types.ts'
import { dominantEmotion } from '../emotions/appraisal.ts'
import type { ActionKind, Entity, Traits } from '../entities/types.ts'
import { nauseaOf } from '../entities/body.ts'
import { SPECIES } from '../world/plants.ts'
import { SIZE } from '../world/terrain.ts'

/**
 * Visões do OBSERVATÓRIO. O criador vê tudo, mas com vocabulário de
 * observador: "exibe medo" descreve um estado funcional da simulação, não uma
 * afirmação sobre experiência consciente (VISION, comportamento × consciência).
 * Nada aqui volta para dentro do universo.
 */

export interface BeingView {
  id: string
  name: string
  kind: 'humanoid'
  x: number
  y: number
  facing: number
  action: ActionKind
  asleep: boolean
  alive: boolean
  goal: GoalKind | null
  /** Rótulo do que exibe ("calma", "medo"…). */
  mood: string
}

export interface BeliefView {
  key: string
  label: string
  /** 'aparência' = experiência com uma coisa específica; 'característica' = generalização. */
  scope: 'aparência' | 'característica' | 'água'
  n: number
  nutrition: number
  hydration: number
  sickness: number
  source: 'experience' | 'observation'
  /** Verdade do mundo, só para o criador comparar (null para características). */
  truth: { nutrition: number; hydration: number; toxicity: number } | null
}

export interface MindView {
  id: string
  name: string
  alive: boolean
  causeOfDeath?: string
  bornTick: number
  traits: Traits
  body: { hunger: number; thirst: number; energy: number; health: number; toxins: number; nausea: number; cold: number; wetness: number; pain: number }
  emotions: Emotions
  mood: { name: string; value: number }
  goal: { kind: GoalKind; label: string; utility: number; reasons: [string, number][]; since: number } | null
  action: ActionKind
  asleep: boolean
  beliefs: BeliefView[]
  episodes: { tick: number; note: string; valence: number; salience: number; count: number }[]
  capacities: { name: CapacityName; label: string; level: number }[]
  stats: MindStats
  knowledge: { cellsSeen: number; fraction: number; places: number; waterSpots: number; home: [number, number] | null }
  history: DailyRecord[]
  /** Mapa mental (bitmap de células vistas), para a sobreposição no jardim. */
  seen: number[]
}

export const GOAL_LABEL: Record<GoalKind, string> = {
  drink: 'beber',
  eat: 'comer',
  sleep: 'dormir',
  rest: 'descansar',
  explore: 'explorar',
  investigate: 'examinar algo novo',
  shelter: 'abrigar-se',
  'go-home': 'voltar ao lugar de sempre',
  approach: 'aproximar-se',
  avoid: 'afastar-se',
  idle: 'ficar parado'
}

export const ACTION_LABEL: Record<ActionKind, string> = {
  idle: 'parado',
  move: 'andando',
  eat: 'comendo',
  drink: 'bebendo',
  sleep: 'dormindo',
  rest: 'descansando',
  look: 'observando',
  gesture: 'gesticulando',
  vocalize: 'vocalizando'
}

export const CAPACITY_LABEL: Record<CapacityName, string> = {
  exploration: 'exploração',
  memory: 'memória',
  planning: 'planejamento',
  socialLearning: 'aprendizagem social',
  communication: 'comunicação'
}

const FEATURE_LABEL: Record<string, string> = {
  'color:red': 'cor vermelha',
  'color:yellow': 'cor amarela',
  'color:white': 'cor branca',
  'color:purple': 'cor violeta',
  'pattern:plain': 'superfície lisa',
  'pattern:spotted': 'superfície pintada',
  'shape:round': 'forma redonda',
  'shape:oval': 'forma oval',
  'shape:elongated': 'forma alongada',
  'shape:cap': 'forma de chapéu',
  'size:small': 'tamanho pequeno',
  'size:medium': 'tamanho médio',
  'size:large': 'tamanho grande',
  'form:bush': 'cresce em arbusto',
  'form:tree': 'cresce em árvore',
  'form:ground': 'cresce no chão'
}

const SPECIES_BY_LOOK = new Map(Object.values(SPECIES).map((s) => [lookKey(s.features), s]))

function beliefView(key: string, b: DeepReadonly<Mind['beliefs'][string]>): BeliefView {
  const base = { key, n: b.n, nutrition: b.nutrition, hydration: b.hydration, sickness: b.sickness, source: b.source }
  if (key === 'water') return { ...base, label: 'água', scope: 'água', truth: null }
  if (key.startsWith('look:')) {
    const sp = SPECIES_BY_LOOK.get(key.slice(5))
    return {
      ...base,
      label: sp ? sp.observerLabel : key.slice(5),
      scope: 'aparência',
      truth: sp ? { nutrition: sp.hidden.nutrition, hydration: sp.hidden.hydration, toxicity: sp.hidden.toxicity } : null
    }
  }
  return { ...base, label: FEATURE_LABEL[key] ?? key, scope: 'característica', truth: null }
}

export function beingViews(state: DeepReadonly<UniverseState>): BeingView[] {
  return Object.values(state.entities.byId).map((e) => {
    const m = state.minds.byId[e.id]
    return {
      id: e.id,
      name: e.name,
      kind: e.kind,
      x: e.x,
      y: e.y,
      facing: e.facing,
      action: e.action.action,
      asleep: e.asleep,
      alive: e.alive,
      goal: m?.goal?.kind ?? null,
      mood: m ? dominantEmotion(m.emotions).name : 'calma'
    }
  })
}

export function mindView(state: DeepReadonly<UniverseState>, id: string): MindView | null {
  const e = state.entities.byId[id] as DeepReadonly<Entity> | undefined
  const m = state.minds.byId[id] as DeepReadonly<Mind> | undefined
  if (!e || !m) return null
  const beliefs = Object.entries(m.beliefs)
    .map(([k, b]) => beliefView(k, b))
    .sort((a, b) => (a.scope === b.scope ? b.n - a.n : a.scope < b.scope ? -1 : 1))
  const episodes = [...m.episodes]
    .sort((a, b) => b.tick - a.tick)
    .slice(0, 12)
    .map((ep) => ({ tick: ep.tick, note: ep.note, valence: ep.valence, salience: ep.salience, count: ep.count }))
  const capacities = (Object.keys(m.capacities) as CapacityName[]).map((name) => ({ name, label: CAPACITY_LABEL[name], level: m.capacities[name].level }))
  return {
    id,
    name: e.name,
    alive: e.alive,
    causeOfDeath: e.causeOfDeath,
    bornTick: e.bornTick,
    traits: { ...e.traits },
    body: {
      hunger: e.body.hunger,
      thirst: e.body.thirst,
      energy: e.body.energy,
      health: e.body.health,
      toxins: e.body.toxins,
      nausea: nauseaOf(e.body as Entity["body"]),
      cold: e.body.cold,
      wetness: e.body.wetness,
      pain: e.body.pain
    },
    emotions: { ...m.emotions },
    mood: dominantEmotion(m.emotions),
    goal: m.goal ? { kind: m.goal.kind, label: GOAL_LABEL[m.goal.kind], utility: m.goal.utility, reasons: m.goal.reasons.map(([r, v]) => [r, v] as [string, number]), since: m.goal.since } : null,
    action: e.action.action,
    asleep: e.asleep,
    beliefs,
    episodes,
    capacities,
    stats: { ...m.stats },
    knowledge: {
      cellsSeen: m.stats.cellsSeen,
      fraction: m.stats.cellsSeen / (SIZE * SIZE),
      places: Object.keys(m.places).length,
      waterSpots: m.waterSpots.length,
      home: m.home === null ? null : blockCenter(m.home)
    },
    history: m.history.slice(-30).map((h) => ({ ...h, capacities: { ...h.capacities }, goals: { ...h.goals } })),
    seen: [...m.seen]
  }
}
