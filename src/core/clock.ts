/**
 * Relógio do universo.
 *
 * Passo fixo: 1 tick = 1 minuto simulado, sempre. A velocidade (1x, 100x…)
 * muda apenas quantos ticks rodam por segundo real; o resultado de um tick
 * nunca depende disso. É o que torna a progressão offline idêntica à execução
 * com a janela aberta (ARCHITECTURE §3, REVIEW §1.6).
 */

export const MINUTES_PER_TICK = 1
export const TICKS_PER_HOUR = 60 / MINUTES_PER_TICK
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR

/** A 1x, um tick por segundo real: um dia simulado = 24 minutos reais. */
export const TICKS_PER_REAL_SECOND_AT_1X = 1

/** O universo nasce ao amanhecer do Dia 001 (06:00). */
export const GENESIS_MINUTE_OF_DAY = 6 * 60

export interface SimTime {
  tick: number
  /** Dia simulado, começando em 1. */
  day: number
  hour: number
  minute: number
  /** Fração do dia, 0 = meia-noite, 0.5 = meio-dia. */
  dayFraction: number
}

export function timeOf(tick: number): SimTime {
  if (!Number.isInteger(tick) || tick < 0) throw new RangeError(`tick inválido: ${tick}`)
  const totalMinutes = tick * MINUTES_PER_TICK + GENESIS_MINUTE_OF_DAY
  const minuteOfDay = totalMinutes % (24 * 60)
  return {
    tick,
    day: Math.floor(totalMinutes / (24 * 60)) + 1,
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
    dayFraction: minuteOfDay / (24 * 60)
  }
}

const pad = (n: number, w: number) => String(n).padStart(w, '0')

/** "DAY 001 · 06:00" */
export function formatSimTime(t: SimTime): string {
  return `DAY ${pad(t.day, 3)} · ${pad(t.hour, 2)}:${pad(t.minute, 2)}`
}

/** Duração simulada legível: "11 minutos", "3 h 20 min", "4 dias e 6 h". */
export function formatDuration(ticks: number): string {
  const minutes = Math.round(ticks * MINUTES_PER_TICK)
  const days = Math.floor(minutes / (24 * 60))
  const hours = Math.floor((minutes % (24 * 60)) / 60)
  const mins = minutes % 60
  if (days > 0) return hours > 0 ? `${days} ${days === 1 ? 'dia' : 'dias'} e ${hours} h` : `${days} ${days === 1 ? 'dia' : 'dias'}`
  if (hours > 0) return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`
  return `${mins} ${mins === 1 ? 'minuto' : 'minutos'}`
}
