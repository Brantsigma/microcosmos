import type { Intention } from '../entities/types.ts'

/**
 * Mente de um habitante (COGNITIVE ENGINE). Tudo aqui foi adquirido dentro
 * do universo: percepção, experiência ou (em G4) outro habitante. Nada vem de
 * fora (VISION, princípio da fronteira epistêmica).
 */

/** O que se espera de consumir algo com uma característica. */
export interface Belief {
  /** Quantas experiências sustentam esta crença. */
  n: number
  /** Redução média da fome observada. */
  nutrition: number
  /** Redução média da sede observada. */
  hydration: number
  /** Mal-estar atribuído (0–1). */
  sickness: number
  lastTick: number
  /** De onde veio (G4: observação de outro habitante). */
  source: 'experience' | 'observation'
}

export interface PlaceMemory {
  plantId: number
  x: number
  y: number
  /** Chave de aparência ("red|plain|round|small|bush"). */
  look: string
  fruits: number
  seenTick: number
  visits: number
}

export interface Episode {
  tick: number
  kind: string
  x: number
  y: number
  /** −1 a 1 */
  valence: number
  /** 0 a 1 */
  arousal: number
  salience: number
  /** Texto para o Observatório (lado do observador). */
  note: string
  /** Quantas ocorrências parecidas foram consolidadas nesta. */
  count: number
  /** Passou para a memória de longo prazo (decai muito mais devagar). */
  consolidated?: boolean
}

export interface Emotions {
  /** −1 a 1 */
  valence: number
  arousal: number
  fear: number
  interest: number
  joy: number
  distress: number
  surprise: number
}

export type GoalKind = 'drink' | 'eat' | 'sleep' | 'rest' | 'explore' | 'investigate' | 'shelter' | 'go-home' | 'approach' | 'avoid' | 'communicate' | 'wander' | 'seek' | 'warm-up' | 'idle'

/** O que se aprendeu sobre um tipo de criatura (pela aparência). */
export interface CreatureBelief {
  n: number
  /** 0–1: quanto associa a dor/perigo. */
  danger: number
  lastTick: number
  source: 'experience' | 'observation'
  /** Onde foi vista pela última vez (para evitar a área mesmo sem vê-la). */
  lastX?: number
  lastY?: number
}

/** Modelo simples de outro habitante (teoria da mente mínima). */
export interface OtherModel {
  id: string
  firstSeen: number
  lastSeen: number
  x: number
  y: number
  /** Última ação observada. */
  action: string
  /** O que parece querer, inferido da ação ("parece com fome"). */
  inferred: string
  sightings: number
  /** Viu o outro parado, sem responder, sem respirar? */
  stillSince: number | null
  /** Onde já viu o outro dormir (lugar provável para reencontrá-lo). */
  sleepX?: number
  sleepY?: number
  /** Último chamado ouvido do outro: de onde veio o som. */
  heardTick?: number
  heardX?: number
  heardY?: number
  /** O chamado usava o nome deste habitante? */
  heardName?: boolean
  /** Procurou no último lugar conhecido e não achou (evita insistir no mesmo ponto). */
  searchedTick?: number
  searchedX?: number
  searchedY?: number
}

export interface Goal {
  kind: GoalKind
  x?: number
  y?: number
  plantId?: number
  targetEntity?: string
  /** Para comunicar: o que apontar ("look:…", "water", "creature:…", "self:…", "alarm:…"). */
  topic?: string
  since: number
  utility: number
  /** Fatores que mais pesaram (para o rastro de decisão). */
  reasons: [string, number][]
}

export interface Capacity {
  level: number
  uses: number
  successes: number
}

export type CapacityName = 'exploration' | 'memory' | 'planning' | 'socialLearning' | 'communication'

export interface MindStats {
  cellsSeen: number
  eats: number
  toxicEats: number
  drinks: number
  sickEpisodes: number
  plans: number
  plansArrived: number
  blocked: number
  retrievals: number
  retrievalHits: number
  discoveries: number
  nightsAtHome: number
}

export interface DailyRecord {
  day: number
  health: number
  cellsSeen: number
  eats: number
  toxicEats: number
  drinks: number
  beliefs: number
  episodes: number
  capacities: Record<CapacityName, number>
  /** Distribuição das ações no dia (ticks por objetivo). */
  goals: Partial<Record<GoalKind, number>>
}

export interface Mind {
  id: string
  /** Mapa mental: células já vistas (bitmap em palavras de 32 bits). */
  seen: number[]
  places: Record<number, PlaceMemory>
  /** Células de água conhecidas, com o tick em que foram vistas. */
  waterSpots: [number, number, number][]
  beliefs: Record<string, Belief>
  /** Aparências já observadas de perto (investigadas). */
  inspected: string[]
  /** O que comeu nas últimas horas (para atribuir mal-estar). */
  recentIntake: { tick: number; keys: string[] }[]
  episodes: Episode[]
  emotions: Emotions
  goal: Goal | null
  intention: Intention
  capacities: Record<CapacityName, Capacity>
  /** Valor afetivo aprendido de regiões do mapa (blocos 8×8 células). */
  placeValue: Record<number, number>
  /** Bloco que passou a funcionar como "lar", se houver. */
  home: number | null
  /** Temperatura sentida à noite por bioma (para aprender abrigo). */
  nightWarmth: Record<number, { n: number; temp: number }>
  /** Primeiras vezes já registradas na crônica. */
  firsts: Record<string, number>
  stats: MindStats
  history: DailyRecord[]
  goalTicks: Partial<Record<GoalKind, number>>
  lastNausea: number
  /** Recompensas de exploração acumuladas no objetivo atual. */
  exploreGain: number
  /** Lembrança em teste: foi buscar frutos num lugar lembrado. */
  retrieval: { plantId: number; tick: number; water?: [number, number] } | null
  /** Plano em execução (para medir o planejamento quando chega). */
  activePlan: { x: number; y: number; length: number; complete: boolean } | null
  /** Criaturas conhecidas pela aparência ("creature:large|brown|quadruped"). */
  creatures: Record<string, CreatureBelief>
  /** Outros habitantes percebidos. */
  others: Record<string, OtherModel>
  /** Vontade de estar com outro: cresce sozinho, cai com a convivência (0–1). */
  socialNeed: number
  /** Último tick em que fez um gesto de comunicação. */
  lastGesture: number
  /** Coisas que viu o outro comer recentemente (para aprender observando). */
  observedIntake: { tick: number; who: string; look: string }[]
  /** Inquietação (0–1): cresce parado e sem novidade, cai ao andar ou com algo novo. */
  restless: number
  /** Último chamado emitido (tick). */
  lastCall: number
}
