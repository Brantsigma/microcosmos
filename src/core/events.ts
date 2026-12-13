/**
 * Eventos do universo.
 *
 * Todo efeito relevante vira um evento com tick, autor, causas e relevância.
 * É daqui que saem o diário (SQLite), a crônica e a rastreabilidade
 * ("por que isso aconteceu?").
 */

export type Actor = 'world' | 'creator' | 'genesis' | 'social' | `entity:${string}` | `animal:${number}`

export interface SimEvent<T = Record<string, unknown>> {
  /** Número sequencial no universo; atribuído ao emitir. */
  seq: number
  tick: number
  type: string
  actor: Actor
  /** 0 = rotina, 1 = marco histórico. A crônica mostra o que passa do limiar. */
  relevance: number
  /** Texto curto para a crônica (lado do observador). */
  summary: string
  data: T
  /** seq dos eventos que causaram este. */
  causes: number[]
}

export type NewEvent<T = Record<string, unknown>> = Omit<SimEvent<T>, 'seq' | 'tick' | 'causes' | 'data'> & {
  data?: T
  causes?: number[]
}

export const CHRONICLE_THRESHOLD = 0.5

export class EventLog {
  private pending: SimEvent[] = []
  private nextSeq: number

  constructor(nextSeq = 1) {
    this.nextSeq = nextSeq
  }

  emit(tick: number, e: NewEvent): SimEvent {
    if (e.relevance < 0 || e.relevance > 1) throw new RangeError(`relevância fora de [0,1]: ${e.relevance}`)
    const ev: SimEvent = {
      seq: this.nextSeq++,
      tick,
      type: e.type,
      actor: e.actor,
      relevance: e.relevance,
      summary: e.summary,
      data: e.data ?? {},
      causes: e.causes ?? []
    }
    this.pending.push(ev)
    return ev
  }

  /** Entrega e limpa os eventos ainda não persistidos. */
  drain(): SimEvent[] {
    const out = this.pending
    this.pending = []
    return out
  }

  get pendingCount(): number {
    return this.pending.length
  }

  get seqCursor(): number {
    return this.nextSeq
  }
}
