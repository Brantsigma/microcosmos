import { clamp } from '../world/noise.ts'
import type { Emotions } from '../cognition/types.ts'

/**
 * Emoções por avaliação (ARCHITECTURE §5.3): cada acontecimento é avaliado
 * contra o que o habitante precisa e espera, e o resultado muda parâmetros
 * reais da decisão (ver decide.ts). Valores decaem para a linha de base.
 */

export const neutralEmotions = (): Emotions => ({ valence: 0, arousal: 0.2, fear: 0, interest: 0.3, joy: 0, distress: 0, surprise: 0 })

export interface AppraisalInput {
  /** Pressão das necessidades (0–1): fome, sede, frio, dor, cansaço. */
  needPressure: number
  pain: number
  nausea: number
  /** Algo novo apareceu (0–1). */
  novelty: number
  /** Necessidade satisfeita agora (0–1). */
  relief: number
  /** Resultado diferente do esperado (0–1). */
  predictionError: number
  /** Ameaça percebida (0–1). */
  threat: number
  dark: boolean
  /** Estabilidade emocional do traço (0–1): quanto mais alta, mais rápido volta ao normal. */
  stability: number
  /** Alguém próximo que não responde mais (0–1). */
  loss?: number
}

export function appraise(e: Emotions, a: AppraisalInput): void {
  const decay = 0.02 + 0.03 * a.stability
  const toward = (v: number, target: number, rate: number) => v + (target - v) * rate

  e.joy = clamp(toward(e.joy, 0, decay) + a.relief * 0.6, 0, 1)
  e.distress = clamp(toward(e.distress, a.needPressure * 0.6 + a.pain * 0.5 + a.nausea * 0.6 + (a.loss ?? 0) * 0.7, 0.05), 0, 1)
  e.fear = clamp(toward(e.fear, a.threat * 0.8 + (a.dark ? 0.05 : 0), decay) + a.threat * 0.1 + a.nausea * 0.02, 0, 1)
  e.surprise = clamp(toward(e.surprise, 0, 0.15) + a.predictionError * 0.7, 0, 1)
  e.interest = clamp(toward(e.interest, 0.3 * (1 - a.needPressure), decay) + a.novelty * 0.4 - e.fear * 0.02, 0, 1)
  e.valence = clamp(e.joy * 0.8 + e.interest * 0.2 - e.distress * 0.8 - e.fear * 0.6, -1, 1)
  e.arousal = clamp(toward(e.arousal, 0.2, 0.05) + (e.fear + e.surprise + a.pain) * 0.1, 0, 1)
}

/** Rótulo dominante, para o Observatório ("exibe medo"). */
export function dominantEmotion(e: Emotions): { name: string; value: number } {
  const entries: [string, number][] = [
    ['alegria', e.joy],
    ['medo', e.fear],
    ['interesse', e.interest],
    ['sofrimento', e.distress],
    ['surpresa', e.surprise]
  ]
  entries.sort((a, b) => b[1] - a[1])
  const [name, value] = entries[0]!
  return value < 0.15 ? { name: 'calma', value: 1 - e.arousal } : { name, value }
}
