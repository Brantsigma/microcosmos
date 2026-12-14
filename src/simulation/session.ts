import { TICKS_PER_DAY } from '../core/clock.ts'
import { CHRONICLE_THRESHOLD, type SimEvent } from '../core/events.ts'
import { UniverseStore } from '../persistence/universe-store.ts'
import { genesis, resume, type GenesisOptions } from './genesis.ts'
import { planCatchUp, type CatchUpPlan } from './offline.ts'
import { Runner } from './runner.ts'

export interface OpenedUniverse {
  store: UniverseStore
  runner: Runner
  /** true se o universo acabou de nascer neste arquivo. */
  born: boolean
  genesisEvents: SimEvent[]
  catchUp: CatchUpPlan
}

/**
 * Abre o universo do arquivo, ou executa o Genesis se o arquivo estiver vazio.
 * Não roda a progressão offline: só calcula o plano, para a interface poder
 * mostrar o progresso (ou pedir confirmação).
 */
export function openUniverse(
  path: string,
  now: () => number = Date.now,
  genesisOptions: GenesisOptions = {},
  onEvents?: (events: SimEvent[]) => void
): OpenedUniverse {
  const store = new UniverseStore(path)
  if (!store.hasUniverse()) {
    const { sim, events } = genesis({ ...genesisOptions, nowReal: now() })
    store.createUniverse(sim.view.meta, now())
    store.appendEvents(events)
    store.saveSnapshot(sim.snapshot(), 'genesis', now())
    const runner = new Runner(sim, store, now, onEvents)
    return { store, runner, born: true, genesisEvents: events, catchUp: planCatchUp(now(), now(), 1) }
  }

  const info = store.universe()
  const snap = store.latestSnapshot()
  if (!snap) throw new Error('Universo sem snapshot: arquivo corrompido?')
  store.truncateEventsFrom(snap.seqCursor)
  const runner = new Runner(resume(snap), store, now, onEvents)
  return { store, runner, born: false, genesisEvents: [], catchUp: planCatchUp(info.lastSeenReal, now(), info.absenceSpeed) }
}

export interface CatchUpResult {
  fromTick: number
  toTick: number
  chronicle: SimEvent[]
}

/**
 * Progressão offline: roda os ticks que passaram com o programa fechado,
 * com as mesmas regras de sempre, em blocos para não travar.
 */
export async function runCatchUp(
  opened: OpenedUniverse,
  ticks: number,
  onProgress: (done: number, total: number) => void = () => {},
  chunk = TICKS_PER_DAY * 5
): Promise<CatchUpResult> {
  const { runner, store } = opened
  const fromTick = runner.sim.tick
  // Eventos do próprio tick de partida que já estavam no diário (o Genesis, por
  // exemplo) não aconteceram durante a ausência.
  const fromSeq = runner.sim.nextSeq
  let done = 0
  while (done < ticks) {
    const n = Math.min(chunk, ticks - done)
    runner.runTicks(n)
    runner.flush()
    done += n
    onProgress(done, ticks)
    await new Promise((r) => setImmediate(r))
  }
  runner.checkpoint('catch-up')
  const toTick = runner.sim.tick
  const chronicle = store.eventsBetweenTicks(fromTick, toTick, CHRONICLE_THRESHOLD).filter((e) => e.seq >= fromSeq)
  return { fromTick, toTick, chronicle }
}
