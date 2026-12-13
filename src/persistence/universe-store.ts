import { DatabaseSync } from 'node:sqlite'
import type { SimEvent } from '../core/events.ts'
import type { UniverseMeta, UniverseState } from '../core/state.ts'
import { MIGRATIONS } from './migrations.ts'

export type SnapshotReason = 'genesis' | 'daily' | 'close' | 'catch-up' | 'manual'

export interface StoredUniverse {
  meta: UniverseMeta
  lastSeenReal: number
  absenceSpeed: number
}

interface EventRow {
  seq: number
  tick: number
  type: string
  actor: string
  relevance: number
  summary: string
  data: string
  causes: string
}

/**
 * Um arquivo .mcosmos = um universo.
 * Diário append-only + snapshots completos. Ao reabrir, carrega o último
 * snapshot e continua de onde parou.
 */
export class UniverseStore {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;')
    this.migrate()
  }

  private migrate(): void {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    for (const m of MIGRATIONS) {
      if (m.version <= row.user_version) continue
      this.transaction(() => {
        this.db.exec(m.sql)
        this.db.exec(`PRAGMA user_version = ${m.version}`)
      })
    }
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN')
    try {
      const out = fn()
      this.db.exec('COMMIT')
      return out
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  hasUniverse(): boolean {
    return this.db.prepare('SELECT 1 FROM universe LIMIT 1').get() !== undefined
  }

  createUniverse(meta: UniverseMeta, nowReal: number, absenceSpeed = 1): void {
    if (this.hasUniverse()) throw new Error('Este arquivo já contém um universo.')
    this.db
      .prepare(
        `INSERT INTO universe (id, name, seed, engine_version, kind, created_at_real, last_seen_real, absence_speed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(meta.id, meta.name, meta.seed, meta.engineVersion, meta.kind, meta.createdAtReal, nowReal, absenceSpeed)
  }

  universe(): StoredUniverse {
    const r = this.db.prepare('SELECT * FROM universe LIMIT 1').get() as Record<string, string | number> | undefined
    if (!r) throw new Error('Arquivo sem universo.')
    return {
      meta: {
        id: String(r.id),
        name: String(r.name),
        seed: String(r.seed),
        engineVersion: String(r.engine_version),
        kind: r.kind as UniverseMeta['kind'],
        createdAtReal: Number(r.created_at_real)
      },
      lastSeenReal: Number(r.last_seen_real),
      absenceSpeed: Number(r.absence_speed)
    }
  }

  touch(nowReal: number): void {
    this.db.prepare('UPDATE universe SET last_seen_real = ?').run(nowReal)
  }

  setAbsenceSpeed(speed: number): void {
    if (!(speed >= 0)) throw new RangeError(`velocidade de ausência inválida: ${speed}`)
    this.db.prepare('UPDATE universe SET absence_speed = ?').run(speed)
  }

  appendEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return
    const stmt = this.db.prepare(
      'INSERT INTO events (seq, tick, type, actor, relevance, summary, data, causes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    this.transaction(() => {
      for (const e of events) {
        stmt.run(e.seq, e.tick, e.type, e.actor, e.relevance, e.summary, JSON.stringify(e.data), JSON.stringify(e.causes))
      }
    })
  }

  /** Eventos mais recentes acima de uma relevância, do mais novo para o mais antigo. */
  recentEvents(limit: number, minRelevance = 0): SimEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE relevance >= ? ORDER BY seq DESC LIMIT ?')
      .all(minRelevance, limit) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  eventsBetweenTicks(fromTick: number, toTickExclusive: number, minRelevance = 0): SimEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM events WHERE tick >= ? AND tick < ? AND relevance >= ? ORDER BY seq')
      .all(fromTick, toTickExclusive, minRelevance) as unknown as EventRow[]
    return rows.map(toEvent)
  }

  /**
   * Apaga eventos a partir de um seq. Usado ao retomar de um snapshot depois de
   * um fechamento inesperado: os eventos posteriores ao snapshot pertencem a um
   * futuro que será recalculado.
   */
  truncateEventsFrom(seq: number): number {
    return Number(this.db.prepare('DELETE FROM events WHERE seq >= ?').run(seq).changes)
  }

  eventCount(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n)
  }

  saveSnapshot(state: UniverseState, reason: SnapshotReason, nowReal: number): void {
    this.db
      .prepare('INSERT INTO snapshots (tick, created_real, reason, state) VALUES (?, ?, ?, ?)')
      .run(state.tick, nowReal, reason, JSON.stringify(state))
  }

  latestSnapshot(): UniverseState | undefined {
    const r = this.db.prepare('SELECT state FROM snapshots ORDER BY tick DESC, id DESC LIMIT 1').get() as
      | { state: string }
      | undefined
    return r ? (JSON.parse(r.state) as UniverseState) : undefined
  }

  close(): void {
    this.db.close()
  }
}

function toEvent(r: EventRow): SimEvent {
  return {
    seq: r.seq,
    tick: r.tick,
    type: r.type,
    actor: r.actor as SimEvent['actor'],
    relevance: r.relevance,
    summary: r.summary,
    data: JSON.parse(r.data),
    causes: JSON.parse(r.causes)
  }
}
