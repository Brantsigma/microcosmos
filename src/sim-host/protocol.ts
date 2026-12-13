import type { SimTime } from '../core/clock.ts'
import type { SimEvent } from '../core/events.ts'
import type { UniverseKind } from '../core/state.ts'
import type { CatchUpPlan } from '../simulation/offline.ts'

/**
 * Mensagens entre o processo de simulação e o Observatório.
 * O Observatório só lê e envia comandos; nunca toca no estado diretamente.
 */

export type ToHost =
  | { type: 'open'; path: string }
  | { type: 'setSpeed'; speed: number }
  | { type: 'confirmCatchUp'; accept: boolean }
  | { type: 'close' }

export interface UniverseInfo {
  name: string
  seed: string
  kind: UniverseKind
  engineVersion: string
}

export interface Status {
  tick: number
  time: SimTime
  label: string
  speed: number
  light: number
  isDaylight: boolean
}

export type FromHost =
  | { type: 'opened'; born: boolean; info: UniverseInfo; catchUp: CatchUpPlan; chronicle: SimEvent[] }
  | { type: 'catchUpConfirm'; plan: CatchUpPlan }
  | { type: 'catchUpProgress'; done: number; total: number }
  | { type: 'catchUpDone'; fromLabel: string; toLabel: string; ticks: number; chronicle: SimEvent[] }
  | { type: 'status'; status: Status }
  | { type: 'events'; events: SimEvent[] }
  | { type: 'closed' }
  | { type: 'error'; message: string }
