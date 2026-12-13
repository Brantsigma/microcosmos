import type { SimTime } from '../core/clock.ts'
import type { SimEvent } from '../core/events.ts'
import type { UniverseKind } from '../core/state.ts'
import type { CatchUpPlan } from '../simulation/offline.ts'
import type { SpeciesId } from '../world/plants.ts'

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

export interface PlantView {
  id: number
  species: SpeciesId
  x: number
  y: number
  fruits: number
}

export interface WeatherView {
  raining: boolean
  rainIntensity: number
  cloudiness: number
  temperature: number
}

export interface Status {
  tick: number
  time: SimTime
  label: string
  speed: number
  light: number
  isDaylight: boolean
  weather: WeatherView
}

export type FromHost =
  | { type: 'opened'; born: boolean; info: UniverseInfo; catchUp: CatchUpPlan; chronicle: SimEvent[]; plants: PlantView[] }
  /** Frutos de cada planta, na mesma ordem de `plants`. */
  | { type: 'fruits'; fruits: number[] }
  | { type: 'catchUpConfirm'; plan: CatchUpPlan }
  | { type: 'catchUpProgress'; done: number; total: number }
  | { type: 'catchUpDone'; fromLabel: string; toLabel: string; ticks: number; chronicle: SimEvent[] }
  | { type: 'status'; status: Status }
  | { type: 'events'; events: SimEvent[] }
  | { type: 'closed' }
  | { type: 'error'; message: string }
