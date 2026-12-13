import { TICKS_PER_DAY } from '../core/clock.ts'
import { clamp } from '../world/noise.ts'
import type { Body } from './types.ts'

/**
 * Fisiologia (ENTITY ENGINE). Taxas por tick (1 minuto simulado).
 * Calibradas para um jardim "real o bastante" (GENESIS §4):
 *  - sem água, a sede chega ao limite em ~1 dia e mata em ~2–3 dias;
 *  - sem comida, a fome chega ao limite em ~2 dias e mata em ~6 dias;
 *  - uma porção de cogumelo venenoso deixa doente; duas podem matar;
 *  - frio molhado à noite machuca; abrigo e sono protegem.
 */

const D = TICKS_PER_DAY

export const COMFORT_TEMP = 14

export function newBody(speed: number): Body {
  return { hunger: 0.35, thirst: 0.3, energy: 0.9, health: 1, toxins: 0, wetness: 0, cold: 0, pain: 0, speed }
}

export interface BodyContext {
  moving: boolean
  asleep: boolean
  /** Temperatura sentida na pele (°C), já com vento, chuva e abrigo. */
  feltTemperature: number
  raining: number
  inWater: boolean
}

export type DamageSource = 'fome' | 'sede' | 'envenenamento' | 'frio' | 'exaustão' | 'ferimentos'

/** Avança o corpo um tick. Retorna o maior dano do tick (para registrar a causa da morte). */
export function bodyTick(b: Body, c: BodyContext): { damage: number; source: DamageSource | null } {
  const activity = c.asleep ? 0.7 : c.moving ? 1.35 : 1
  b.hunger = clamp(b.hunger + (activity * 1) / (2 * D), 0, 1)
  const heat = c.feltTemperature > 25 ? 1.3 : 1
  b.thirst = clamp(b.thirst + (activity * heat) / D, 0, 1)

  if (c.asleep) b.energy = clamp(b.energy + 1 / (6.5 * 60), 0, 1)
  else b.energy = clamp(b.energy - 1 / (17 * 60) - (c.moving ? 0.00035 : 0), 0, 1)

  b.toxins = Math.max(0, b.toxins - (0.15 + 0.5 * b.toxins) / D)

  // Umidade: chuva e água molham; o corpo seca aos poucos.
  if (c.inWater) b.wetness = 1
  else b.wetness = clamp(b.wetness + c.raining * 0.04 - 0.012, 0, 1)

  // Frio: abaixo do conforto, acumula; acima, dissipa.
  if (c.feltTemperature < COMFORT_TEMP) b.cold = clamp(b.cold + ((COMFORT_TEMP - c.feltTemperature) / COMFORT_TEMP) * (0.5 / 60), 0, 1)
  else b.cold = clamp(b.cold - 0.6 / 60, 0, 1)

  const nausea = nauseaOf(b)
  b.pain = clamp(b.pain * 0.995 + nausea * 0.004, 0, 1)

  const damages: [number, DamageSource][] = [
    [b.hunger > 0.85 ? ((b.hunger - 0.85) / 0.15) * (0.25 / D) : 0, 'fome'],
    [b.thirst > 0.85 ? ((b.thirst - 0.85) / 0.15) * (0.6 / D) : 0, 'sede'],
    [b.toxins > 0.7 ? ((b.toxins - 0.7) * 1.5) / D : 0, 'envenenamento'],
    [b.cold > 0.8 ? ((b.cold - 0.8) * 1.2) / D : 0, 'frio'],
    [b.energy <= 0.001 ? 0.1 / D : 0, 'exaustão']
  ]
  let total = 0
  let worst: [number, DamageSource | null] = [0, null]
  for (const d of damages) {
    total += d[0]
    if (d[0] > worst[0]) worst = d
  }
  const recovering = b.hunger < 0.6 && b.thirst < 0.6 && b.toxins < 0.3 && b.cold < 0.5
  const regen = recovering ? (0.2 / D) * (c.asleep ? 1.5 : 1) : 0
  b.health = clamp(b.health - total + regen, 0, 1)
  return { damage: total, source: worst[1] }
}

export const nauseaOf = (b: Body): number => clamp((b.toxins - 0.25) / 0.6, 0, 1)
