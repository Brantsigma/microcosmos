import type { DeepReadonly, UniverseState } from '../core/state.ts'
import { lookKey } from '../cognition/beliefs.ts'
import { blockCenter } from '../cognition/decide.ts'
import type { CapacityName, DailyRecord, Emotions, GoalKind, Mind, MindStats } from '../cognition/types.ts'
import { dominantEmotion } from '../emotions/appraisal.ts'
import type { ActionKind, Entity, Traits } from '../entities/types.ts'
import { nauseaOf } from '../entities/body.ts'
import { SPECIES } from '../world/plants.ts'
import { SIZE } from '../world/terrain.ts'
import type { AnimalSpecies, AnimalState } from '../world/fauna.ts'
import { meaningLabel, meaningOf, sharedWords } from '../social/social-engine.ts'
import { labelOf } from '../cognition/cognitive-engine.ts'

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
  /** Último som emitido (para o balão no jardim). */
  said: { word: string; meaning: string; tick: number; understood: boolean } | null
  /** Ferido recentemente (dor alta), para a postura. */
  hurt: boolean
}

export interface AnimalView {
  id: number
  species: AnimalSpecies
  x: number
  y: number
  facing: number
  state: AnimalState
}

export interface SocialView {
  socialNeed: number
  creatures: { look: string; label: string; n: number; danger: number; source: string }[]
  others: { id: string; name: string; inferred: string; lastSeen: number; sightings: number; still: boolean }[]
  relations: { id: string; name: string; familiarity: number; trust: number; affection: number; encounters: number; exchanges: number; understood: number }[]
  /** Vocabulário: cada som e o que significa para este habitante. */
  lexicon: { word: string; meaning: string; label: string; strength: number; shared: boolean }[]
  /** Trocas recentes envolvendo este habitante. */
  recent: { tick: number; speaker: string; hearer: string; word: string; label: string; attended: boolean; success: boolean }[]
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
  social: SocialView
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
  communicate: 'comunicar-se',
  wander: 'passear',
  seek: 'procurar o outro',
  'warm-up': 'esquentar-se',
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

export function animalViews(state: DeepReadonly<UniverseState>): AnimalView[] {
  return state.world.animals.map((a) => ({ id: a.id, species: a.species, x: a.x, y: a.y, facing: a.facing, state: a.state }))
}

function namesOf(state: DeepReadonly<UniverseState>): Record<string, string> {
  const names: Record<string, string> = {}
  for (const e of Object.values(state.entities.byId)) names[e.id] = e.name
  return names
}

export function beingViews(state: DeepReadonly<UniverseState>): BeingView[] {
  const names = namesOf(state)
  return Object.values(state.entities.byId).map((e) => {
    const m = state.minds.byId[e.id]
    let said: BeingView['said'] = null
    for (let i = state.social.log.length - 1; i >= 0; i--) {
      const u = state.social.log[i]!
      if (state.tick - u.tick > 30) break
      if (u.speaker === e.id) {
        said =
          u.gesture === 'call'
            ? { word: u.word || 'ôô!', meaning: `chama ${meaningLabel(u.topic, names)}`, tick: u.tick, understood: u.success }
            : { word: u.word, meaning: meaningLabel(u.topic, names), tick: u.tick, understood: u.success }
        break
      }
    }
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
      mood: m ? dominantEmotion(m.emotions).name : 'calma',
      said,
      hurt: e.body.pain > 0.45
    }
  })
}

function socialView(state: DeepReadonly<UniverseState>, id: string, m: DeepReadonly<Mind>): SocialView {
  const names = namesOf(state)
  const soc = state.social
  const lex = soc.lexicons[id] ?? {}
  const shared = new Set<string>()
  for (const other of Object.keys(names)) if (other !== id) for (const w of sharedWords(soc, id, other)) shared.add(w.word)
  const lexicon = Object.keys(lex)
    .map((word) => {
      const meaning = meaningOf(lex, word) ?? ''
      return { word, meaning, label: meaningLabel(meaning, names), strength: lex[word]![meaning] ?? 0, shared: shared.has(word) }
    })
    .filter((w) => w.meaning)
    .sort((a, b) => Number(b.shared) - Number(a.shared) || b.strength - a.strength)
    .slice(0, 24)
  return {
    socialNeed: m.socialNeed,
    creatures: Object.entries(m.creatures).map(([look, c]) => ({ look, label: labelOf(look), n: c.n, danger: c.danger, source: c.source })),
    others: Object.values(m.others).map((o) => ({ id: o.id, name: names[o.id] ?? o.id, inferred: o.inferred, lastSeen: o.lastSeen, sightings: o.sightings, still: o.stillSince !== null })),
    relations: Object.entries(soc.relations[id] ?? {}).map(([oid, r]) => ({ id: oid, name: names[oid] ?? oid, familiarity: r.familiarity, trust: r.trust, affection: r.affection, encounters: r.encounters, exchanges: r.exchanges, understood: r.understood })),
    lexicon,
    recent: soc.log
      .filter((u) => u.speaker === id || u.hearer === id)
      .slice(-8)
      .reverse()
      .map((u) => ({ tick: u.tick, speaker: names[u.speaker] ?? u.speaker, hearer: names[u.hearer] ?? u.hearer, word: u.word, label: meaningLabel(u.topic, names), attended: u.attended, success: u.success }))
  }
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
    seen: [...m.seen],
    social: socialView(state, id, m)
  }
}
