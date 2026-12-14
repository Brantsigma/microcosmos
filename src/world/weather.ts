import type { Rng } from '../core/rng.ts'
import { clamp } from './noise.ts'

/** Estado do clima. Dono: WORLD ENGINE. */
export interface Weather {
  raining: boolean
  /** 0–1 */
  rainIntensity: number
  /** 0–1 */
  cloudiness: number
  /** Temperatura média do dia (°C), varia lentamente entre dias. */
  dayBaseTemp: number
  /** Temperatura atual ao nível do vale (°C). */
  temperature: number
}

export const initialWeather = (): Weather => ({
  raining: false,
  rainIntensity: 0,
  cloudiness: 0.2,
  dayBaseTemp: 18,
  temperature: 14
})

/** Novo dia: a temperatura média deriva, puxada para o clima do jardim (18 °C). */
export function newDay(w: Weather, rng: Rng): void {
  w.dayBaseTemp = clamp(w.dayBaseTemp + rng.normal(0, 1.6) + (18 - w.dayBaseTemp) * 0.2, 9, 27)
}

export type WeatherChange = 'rain-start' | 'rain-stop' | null

/** Uma hora de clima (cadeia de Markov simples para chuva e nuvens). */
export function weatherHour(w: Weather, rng: Rng): WeatherChange {
  w.cloudiness = clamp(w.cloudiness + rng.normal(0, 0.12) + (w.raining ? 0.04 : -0.02), 0, 1)
  let change: WeatherChange = null
  if (!w.raining && rng.chance(0.01 + 0.09 * w.cloudiness * w.cloudiness)) {
    w.raining = true
    w.rainIntensity = clamp(rng.range(0.2, 0.9) * (0.5 + w.cloudiness), 0.1, 1)
    w.cloudiness = Math.max(w.cloudiness, 0.6)
    change = 'rain-start'
  } else if (w.raining && rng.chance(0.18)) {
    w.raining = false
    w.rainIntensity = 0
    change = 'rain-stop'
  } else if (w.raining) {
    w.rainIntensity = clamp(w.rainIntensity + rng.normal(0, 0.1), 0.1, 1)
  }
  return change
}

/** Temperatura no momento: ciclo diário (pico às 15h), nuvens e chuva esfriam. */
export function temperatureAt(w: Weather, dayFraction: number): number {
  const daily = 6 * Math.sin(2 * Math.PI * (dayFraction - 0.375))
  return w.dayBaseTemp + daily - 2.5 * w.cloudiness - 2 * w.rainIntensity
}
