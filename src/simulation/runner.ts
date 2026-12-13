import { TICKS_PER_DAY, TICKS_PER_REAL_SECOND_AT_1X } from '../core/clock.ts'
import type { SimEvent } from '../core/events.ts'
import type { Simulation } from '../core/simulation.ts'
import type { SnapshotReason, UniverseStore } from '../persistence/universe-store.ts'

export const SPEEDS = [0, 1, 10, 100] as const

/** Limite de ticks por chamada de advance(), para nunca travar a interface. */
const MAX_TICKS_PER_ADVANCE = 5000

/**
 * Liga a simulação ao tempo real e ao disco.
 * - converte tempo real × velocidade em ticks (passo fixo)
 * - grava o diário, um snapshot por dia simulado e a última hora real vista
 */
export class Runner {
  private accumulator = 0
  private _speed = 1
  private lastTouch = 0

  readonly sim: Simulation
  private readonly store: UniverseStore
  private readonly now: () => number
  private readonly onEvents: (events: SimEvent[]) => void

  constructor(
    sim: Simulation,
    store: UniverseStore,
    now: () => number = Date.now,
    onEvents: (events: SimEvent[]) => void = () => {}
  ) {
    this.sim = sim
    this.store = store
    this.now = now
    this.onEvents = onEvents
  }

  get speed(): number {
    return this._speed
  }

  setSpeed(speed: number): void {
    if (!(speed >= 0) || speed > 1000) throw new RangeError(`velocidade inválida: ${speed}`)
    this._speed = speed
    if (speed === 0) this.accumulator = 0
  }

  /** Avança conforme o tempo real decorrido. Retorna quantos ticks rodaram. */
  advance(realDeltaMs: number): number {
    this.accumulator += (realDeltaMs / 1000) * this._speed * TICKS_PER_REAL_SECOND_AT_1X
    const due = Math.min(Math.floor(this.accumulator), MAX_TICKS_PER_ADVANCE)
    this.accumulator = Math.min(this.accumulator - due, MAX_TICKS_PER_ADVANCE)
    this.runTicks(due)
    const now = this.now()
    if (now - this.lastTouch > 2000) {
      this.flush()
      this.lastTouch = now
    }
    return due
  }

  /** Roda ticks exatos (usado também pela progressão offline). */
  runTicks(n: number): void {
    for (let i = 0; i < n; i++) {
      this.sim.step()
      if (this.sim.tick % TICKS_PER_DAY === 0) {
        this.flush()
        this.store.saveSnapshot(this.sim.snapshot(), 'daily', this.now())
      }
    }
  }

  /** Grava eventos pendentes e marca a hora real como "visto agora". */
  flush(): void {
    const events = this.sim.drainEvents()
    if (events.length) {
      this.store.appendEvents(events)
      this.onEvents(events)
    }
    this.store.touch(this.now())
  }

  /** Grava tudo e salva um snapshot completo. */
  checkpoint(reason: SnapshotReason): void {
    this.flush()
    this.store.saveSnapshot(this.sim.snapshot(), reason, this.now())
  }

  close(): void {
    this.checkpoint('close')
  }
}
