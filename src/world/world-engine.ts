import type { Engine } from '../core/simulation.ts'
import type { WorldSection } from '../core/state.ts'
import { lightAt } from './daylight.ts'
import { growPlantsOneHour, plantById, seedPlants } from './plants.ts'
import { getTerrain, TERRAIN_VERSION } from './terrain.ts'
import { seedAnimals } from './fauna.ts'
import { initialWeather, newDay, temperatureAt, weatherHour } from './weather.ts'

/** Estado inicial do mundo para uma semente. */
export function initialWorld(seed: string, terrainVersion: number = TERRAIN_VERSION): WorldSection {
  const t = getTerrain(seed, terrainVersion)
  return {
    environment: { light: 0, isDaylight: false },
    weather: initialWeather(),
    plants: seedPlants(seed, t),
    harvestCursor: 0,
    animals: seedAnimals(seed, t),
    attacks: [],
    nextAttackSeq: 1
  }
}

/**
 * WORLD ENGINE.
 * Ordem interna: clima (de hora em hora) → luz → plantas (de hora em hora).
 */
export const worldEngine: Engine<'world'> = {
  name: 'world',
  owns: ['world'],
  update({ tick, time, read, own, emit, rng }) {
    const world = own.world
    const w = world.weather

    // Frutos colhidos pelos habitantes no tick anterior.
    for (const h of read.entities.harvests) {
      if (h.seq <= world.harvestCursor) continue
      const plant = plantById(world.plants, h.plantId)
      if (plant) plant.fruits = Math.max(0, plant.fruits - 1)
      world.harvestCursor = h.seq
    }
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
