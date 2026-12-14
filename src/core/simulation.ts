import { timeOf, type SimTime } from './clock.ts'
import { EventLog, type NewEvent, type SimEvent } from './events.ts'
import { RngStreams, type Rng } from './rng.ts'
import type { DeepReadonly, SectionName, UniverseState } from './state.ts'

export interface EngineContext<O extends SectionName> {
  tick: number
  time: SimTime
  /** Leitura de todo o universo. */
  read: DeepReadonly<UniverseState>
  /** Escrita só nas seções que o motor possui. */
  own: Pick<UniverseState, O>
  rng(domain: string): Rng
  emit(e: NewEvent): SimEvent
}

export interface Engine<O extends SectionName = SectionName> {
  name: string
  /**
   * Motor dono (WORLD, ENTITY, COGNITIVE…). Um motor pode ter várias fases no
   * tick (ex.: ENTITY antes e depois da decisão); fases do mesmo dono
   * compartilham suas seções. Padrão: o próprio nome.
   */
  owner?: string
  owns: readonly O[]
  /** Roda a cada N ticks (padrão 1). Motores lentos, como cultura, usam N grande. */
  everyTicks?: number
  update(ctx: EngineContext<O>): void
}

/**
 * Laço da simulação. Roda os motores numa ordem fixa a cada tick
 * (ARCHITECTURE §3, "Ordem de um tick"). Não sabe nada de janela, SQLite ou
 * tempo real: isso é papel do Runner e da persistência.
 */
export class Simulation {
  private readonly rng: RngStreams
  private readonly log: EventLog
  private readonly engines: Engine[]
  private readonly state: UniverseState

  constructor(state: UniverseState, engines: Engine<any>[]) {
    this.state = state
    const owners = new Map<SectionName, string>()
    for (const e of engines) {
      const owner = e.owner ?? e.name
      for (const s of e.owns) {
        const prev = owners.get(s)
        if (prev && prev !== owner) throw new Error(`seção "${s}" tem dois donos: ${prev} e ${owner}`)
        owners.set(s, owner)
      }
    }
    this.engines = engines
    this.rng = new RngStreams(state.meta.seed, state.rng)
    this.log = new EventLog(state.seqCursor)
  }

  get tick(): number {
    return this.state.tick
  }

  get time(): SimTime {
    return timeOf(this.state.tick)
  }

  get view(): DeepReadonly<UniverseState> {
    return this.state
  }

  /** Número que o próximo evento do diário vai receber. */
  get nextSeq(): number {
    return this.log.seqCursor
  }

  /** Emite um evento fora dos motores (Genesis, comandos do criador). */
  emit(e: NewEvent): SimEvent {
    return this.log.emit(this.state.tick, e)
  }

  step(): void {
    const tick = this.state.tick
    const time = timeOf(tick)
    for (const engine of this.engines) {
      const every = engine.everyTicks ?? 1
      if (tick % every !== 0) continue
      const own = {} as Pick<UniverseState, SectionName>
      for (const s of engine.owns) (own as Record<string, unknown>)[s] = this.state[s]
      engine.update({
        tick,
        time,
        read: this.state,
        own,
        rng: (domain) => this.rng.get(`${engine.name}:${domain}`),
        emit: (e) => this.log.emit(tick, e)
      })
    }
    this.state.tick = tick + 1
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step()
  }

  drainEvents(): SimEvent[] {
    return this.log.drain()
  }

  /** Cópia independente e serializável do estado completo. */
  snapshot(): UniverseState {
    return structuredClone({
      ...this.state,
      seqCursor: this.log.seqCursor,
      rng: this.rng.serialize()
    })
  }
}
