import type { Engine } from '../core/simulation.ts'

/** Nascer às 06:00, pôr às 18:00, com crepúsculo suave de uma hora. */
export function lightAt(dayFraction: number): number {
  const sunrise = 6 / 24
  const sunset = 18 / 24
  const twilight = 1 / 24
  const smooth = (x: number) => {
    const t = Math.min(1, Math.max(0, x))
    return t * t * (3 - 2 * t)
  }
  const rising = smooth((dayFraction - (sunrise - twilight / 2)) / twilight)
  const setting = 1 - smooth((dayFraction - (sunset - twilight / 2)) / twilight)
  const presence = Math.min(rising, setting)
  // Altura do sol ao longo do dia (máximo ao meio-dia).
  const arc = Math.sin(Math.PI * Math.min(1, Math.max(0, (dayFraction - sunrise) / (sunset - sunrise))))
  return presence * (0.35 + 0.65 * arc)
}

/**
 * WORLD ENGINE · ciclo de dia e noite (G0).
 * Clima, terreno e recursos chegam em G1.
 */
export const daylightEngine: Engine<'world'> = {
  name: 'world.daylight',
  owns: ['world'],
  update({ time, own, emit }) {
    const light = lightAt(time.dayFraction)
    const env = own.world.environment
    env.light = light
    env.isDaylight = light > 0.2

    if (time.hour === 6 && time.minute === 0) {
      emit({ type: 'world.dawn', actor: 'world', relevance: 0.2, summary: `Amanhecer do dia ${time.day}`, data: { day: time.day } })
    } else if (time.hour === 18 && time.minute === 0) {
      emit({ type: 'world.dusk', actor: 'world', relevance: 0.2, summary: `Anoitecer do dia ${time.day}`, data: { day: time.day } })
    }
  }
}
