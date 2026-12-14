import type { PerceptibleFeatures } from '../world/plants.ts'
import type { Belief, Mind } from './types.ts'

/**
 * Crenças sobre o que se come e se bebe, indexadas por CARACTERÍSTICAS
 * percebidas, não por espécie (o habitante não sabe o que é "espécie").
 *
 * - A aparência completa ("red|plain|round|small|bush") é a crença mais específica.
 * - Cada característica isolada ("color:red") permite generalizar para coisas
 *   nunca provadas. Isso pode dar certo ou errado: o cogumelo vermelho pintado
 *   herda a boa fama do vermelho até alguém passar mal.
 */

export const WATER_KEY = 'water'

export function lookKey(f: PerceptibleFeatures): string {
  return `${f.color}|${f.pattern}|${f.shape}|${f.size}|${f.form}`
}

export function featureKeys(f: PerceptibleFeatures): string[] {
  return [`color:${f.color}`, `pattern:${f.pattern}`, `shape:${f.shape}`, `size:${f.size}`, `form:${f.form}`]
}

export interface Prediction {
  nutrition: number
  hydration: number
  sickness: number
  /** 0 = nada sabe; 1 = muita experiência direta. */
  confidence: number
  /** Já provou exatamente esta aparência? */
  tried: boolean
}

const PRIOR = { nutrition: 0.03, hydration: 0, sickness: 0.05 }

/** O que o habitante espera de comer algo com essa aparência. */
export function predict(mind: Mind, f: PerceptibleFeatures): Prediction {
  const exact = mind.beliefs[`look:${lookKey(f)}`]
  if (exact && exact.n >= 1) {
    const c = Math.min(1, exact.n / 4)
    return { nutrition: exact.nutrition, hydration: exact.hydration, sickness: exact.sickness, confidence: 0.4 + 0.6 * c, tried: true }
  }
  // Generalização: média das características conhecidas, ponderada pela experiência.
  let w = 0
  let nut = 0
  let hyd = 0
  let sick = 0
  for (const k of featureKeys(f)) {
    const b = mind.beliefs[k]
    if (!b || b.n === 0) continue
    const wk = Math.min(3, b.n)
    w += wk
    nut += b.nutrition * wk
    hyd += b.hydration * wk
    // Mal-estar pesa mais: uma característica associada a doença contamina a previsão.
    sick = Math.max(sick, b.sickness)
  }
  if (w === 0) return { ...PRIOR, confidence: 0, tried: false }
  return { nutrition: nut / w, hydration: hyd / w, sickness: sick * 0.8, confidence: Math.min(0.35, w / 15), tried: false }
}

function update(mind: Mind, key: string, tick: number, obs: Partial<Pick<Belief, 'nutrition' | 'hydration' | 'sickness'>>, lr: number, source: Belief['source']): void {
  const b = (mind.beliefs[key] ??= { n: 0, nutrition: 0, hydration: 0, sickness: 0, lastTick: tick, source })
  const rate = b.n === 0 ? 1 : Math.max(lr, 1 / (b.n + 1))
  if (obs.nutrition !== undefined) b.nutrition += (obs.nutrition - b.nutrition) * rate
  if (obs.hydration !== undefined) b.hydration += (obs.hydration - b.hydration) * rate
  if (obs.sickness !== undefined) b.sickness += (obs.sickness - b.sickness) * rate
  b.n++
  b.lastTick = tick
  if (source === 'experience') b.source = 'experience'
}

/** Aprende com uma refeição: quanto saciou e quanto hidratou. */
export function learnFromEating(mind: Mind, f: PerceptibleFeatures, tick: number, nutrition: number, hydration: number, lr: number, source: Belief['source'] = 'experience'): void {
  const keys = [`look:${lookKey(f)}`, ...featureKeys(f)]
  for (const k of keys) {
    const b = mind.beliefs[k]
    // Comer sem passar mal é evidência fraca de que é seguro.
    update(mind, k, tick, { nutrition, hydration, sickness: (b?.sickness ?? 0) * 0.9 }, k.startsWith('look:') ? lr : lr * 0.5, source)
  }
  mind.recentIntake.push({ tick, keys })
}

/**
 * Aversão aprendida (efeito Garcia): quando surge mal-estar, a culpa vai para
 * o que foi comido nas últimas horas, mais para o mais recente. Uma única
 * experiência ruim já basta para criar uma crença forte.
 */
export function blameSickness(mind: Mind, tick: number, severity: number): string[] {
  const blamed: string[] = []
  for (const intake of mind.recentIntake) {
    const age = tick - intake.tick
    if (age > 240) continue
    const weight = Math.exp(-age / 90)
    for (const k of intake.keys) {
      const b = mind.beliefs[k]
      if (!b) continue
      const specific = k.startsWith('look:')
      const target = Math.min(1, severity * weight * (specific ? 1.4 : 0.6))
      if (target > b.sickness) b.sickness += (target - b.sickness) * (specific ? 0.9 : 0.5)
      if (specific) blamed.push(k)
    }
  }
  return [...new Set(blamed)]
}

export function learnWater(mind: Mind, tick: number, hydration: number, lr: number): void {
  update(mind, WATER_KEY, tick, { hydration, nutrition: 0, sickness: 0 }, lr, 'experience')
}

export function forgetOldIntake(mind: Mind, tick: number): void {
  mind.recentIntake = mind.recentIntake.filter((i) => tick - i.tick <= 240)
}
