/**
 * SOCIAL ENGINE (ARCHITECTURE §4.4): relações por par e comunicação.
 * Nada aqui é dado pronto: relações começam vazias e vocabulários começam
 * sem nenhuma palavra.
 */

/** Como A vê B (assimétrico: A→B pode ser diferente de B→A). */
export interface Relation {
  firstSeen: number
  lastNear: number
  /** 0–1: cresce com tempo passado perto. */
  familiarity: number
  /** 0–1: cresce quando a comunicação dá certo; cai com sustos e falhas. */
  trust: number
  /** −1 a 1: acompanha o que se sente estando perto. */
  affection: number
  /** Encontros distintos (separados por mais de 2 h longe). */
  encounters: number
  ticksNear: number
  /** Trocas iniciadas por A e quantas B entendeu. */
  exchanges: number
  understood: number
}

/** Uma troca do jogo de nomeação: gesto + som. */
export interface Utterance {
  tick: number
  speaker: string
  hearer: string
  /** Som emitido (sílabas do próprio universo). */
  word: string
  /** O que foi apontado (chave de significado: "look:…", "water", "creature:…", "self:E001"). */
  topic: string
  gesture: 'point' | 'self' | 'alarm' | 'call'
  /** O ouvinte prestou atenção? */
  attended: boolean
  /** O ouvinte já associava o som ao mesmo significado? */
  success: boolean
  invented: boolean
  /** De onde veio o som (chamados são ouvidos de longe, sem ver quem chama). */
  x?: number
  y?: number
}

/** Contagem do dia para o resumo na crônica (lado do observador). */
export interface DayTally {
  day: number
  /** Minutos em que os dois estavam acordados a até 8 células (64 m). */
  together: Record<string, number>
  exchanges: number
  understood: number
  calls: number
  /** Valores no começo do dia (para calcular quanto andou/comeu). */
  base: Record<string, { traveled: number; eats: number }>
}

export interface SocialSection {
  /** relations[A][B] */
  relations: Record<string, Record<string, Relation>>
  /** lexicons[A][som][significado] = força da associação (0–1). */
  lexicons: Record<string, Record<string, Record<string, number>>>
  /** Trocas recentes (o COGNITIVE ENGINE lê para medir comunicação). */
  log: Utterance[]
  /** Marcos já registrados na crônica. */
  firsts: Record<string, number>
  /** Contagem do dia em curso. */
  today: DayTally | null
  /** Último tick em que cada par se via (para reencontros). */
  together: Record<string, number>
}

export const emptySocial = (): SocialSection => ({ relations: {}, lexicons: {}, log: [], firsts: {}, today: null, together: {} })
