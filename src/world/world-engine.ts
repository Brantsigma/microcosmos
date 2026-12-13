import type { Engine } from '../core/simulation.ts'
import type { WorldSection } from '../core/state.ts'
import { lightAt } from './daylight.ts'
import { growPlantsOneHour, seedPlants } from './plants.ts'
import { getTerrain } from './terrain.ts'
import { initialWeather, newDay, temperatureAt, weatherHour } from './weather.ts'

/** Estado inicial do mundo para uma semente. */
export function initialWorld(seed: string): WorldSection {
  return {
    environment: { light: 0, isDaylight: false },
    weather: initialWeather(),
    plants: seedPlants(seed, getTerrain(seed))
  }
}

/**
 * WORLD ENGINE.
 * Ordem interna: clima (de hora em hora) → luz → plantas (de hora em hora).
 */
export const worldEngine: Engine<'world'> = {
  name: 'world',
  owns: ['world'],
  update({ tick, time, own, emit, rng }) {
    const world = own.world
    const w = world.weather
    const hourly = time.minute === 0

    if (time.hour === 0 && time.minute === 0 && tick > 0) newDay(w, rng('weather'))
    if (hourly) {
      const change = weatherHour(w, rng('weather'))
      if (change === 'rain-start') {
        emit({ type: 'world.rain_start', actor: 'world', relevance: 0.3, summary: 'Começou a chover', data: { intensity: w.rainIntensity } })
      } else if (change === 'rain-stop') {
        emit({ type: 'world.rain_stop', actor: 'world', relevance: 0.2, summary: 'Parou de chover' })
      }
    }
    w.temperature = temperatureAt(w, time.dayFraction)

    const light = lightAt(time.dayFraction) * (1 - 0.45 * w.cloudiness)
    world.environment.light = light
    world.environment.isDaylight = light > 0.15

    if (time.hour === 6 && time.minute === 0) {
      emit({ type: 'world.dawn', actor: 'world', relevance: 0.2, summary: `Amanhecer do dia ${time.day}`, data: { day: time.day } })
    } else if (time.hour === 18 && time.minute === 0) {
      emit({ type: 'world.dusk', actor: 'world', relevance: 0.2, summary: `Anoitecer do dia ${time.day}`, data: { day: time.day } })
    }

    if (hourly) growPlantsOneHour(world.plants, w.rainIntensity, world.environment.isDaylight)
  }
}
