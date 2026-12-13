import { TICKS_PER_REAL_SECOND_AT_1X } from '../core/clock.ts'

/** Ausências maiores que isto pedem confirmação (relógio do sistema alterado?). */
export const SUSPICIOUS_ABSENCE_MS = 30 * 24 * 60 * 60 * 1000

export interface CatchUpPlan {
  elapsedRealMs: number
  ticks: number
  /** O relógio voltou para trás: nada a calcular. */
  clockWentBack: boolean
  /** Salto grande demais: pedir confirmação antes de calcular. */
  needsConfirmation: boolean
}

/**
 * Quanto tempo simulado passou com o programa fechado (ARCHITECTURE §12).
 * absenceSpeed = 1 → 1 tick por segundo real → 60 dias simulados por dia real.
 */
export function planCatchUp(lastSeenReal: number, nowReal: number, absenceSpeed: number): CatchUpPlan {
  const elapsed = nowReal - lastSeenReal
  if (elapsed <= 0) return { elapsedRealMs: Math.max(0, elapsed), ticks: 0, clockWentBack: elapsed < 0, needsConfirmation: false }
  const ticks = Math.floor((elapsed / 1000) * absenceSpeed * TICKS_PER_REAL_SECOND_AT_1X)
  return { elapsedRealMs: elapsed, ticks, clockWentBack: false, needsConfirmation: elapsed > SUSPICIOUS_ABSENCE_MS }
}
