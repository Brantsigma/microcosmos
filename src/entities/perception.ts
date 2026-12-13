import type { DeepReadonly, UniverseState } from '../core/state.ts'
import { plantAtCell, SPECIES } from '../world/plants.ts'
import { altitudeTempOffset, Biome, idx, inBounds, isWater, SIZE, type Terrain } from '../world/terrain.ts'
import { nauseaOf } from './body.ts'
import { ANIMALS, type AnimalFeatures } from '../world/fauna.ts'
import type { Entity, PerceivedAgent, PerceivedPlant, Percepts } from './types.ts'

/** Raio de visão em células: luz, floresta e altitude contam. */
export function visionRadius(e: DeepReadonly<Entity>, light: number, t: Terrain): number {
  if (e.asleep) return 0
  const cell = idx(e.x, e.y)
  let r = 3 + 11 * Math.min(1, light / 0.6)
  if (t.biome[cell] === Biome.Forest) r = Math.min(r, 6)
  r += Math.max(0, (t.height[cell]! - 0.35) * 14)
  return Math.round(Math.min(r, 20))
}

/**
 * Distância (células) em que se distingue uma planta e seus frutos: ver o
 * relevo a 150 m não é o mesmo que reconhecer uma baga. Depende do tamanho,
 * da luz e do traço de observação.
 */
const DETAIL_BY_SIZE = { small: 4, medium: 5, large: 8 } as const
export function detailRadius(size: keyof typeof DETAIL_BY_SIZE, light: number, observation: number): number {
  return DETAIL_BY_SIZE[size] * (0.45 + 0.55 * Math.min(1, light / 0.6)) * (0.8 + 0.5 * observation)
}

/** Temperatura sentida: clima local, altitude, umidade, abrigo das árvores e esforço. */
export function feltTemperature(e: DeepReadonly<Entity>, state: DeepReadonly<UniverseState>, t: Terrain): number {
  const w = state.world.weather
  let temp = w.temperature + altitudeTempOffset(t, e.x, e.y) - e.body.wetness * 5
  const biome = t.biome[idx(e.x, e.y)]
  if (biome === Biome.Forest) temp += state.world.environment.isDaylight ? -1 : 2 // sombra de dia, abrigo à noite
  if (e.action.action === 'move') temp += 3
  // Calor do corpo de outro habitante encostado (dormir junto aquece).
  for (const o of Object.values(state.entities.byId)) {
    if (o.id !== e.id && o.alive && Math.max(Math.abs(o.x - e.x), Math.abs(o.y - e.y)) <= 1) {
      temp += 3
      break
    }
  }
  return temp
}

/** O que o habitante percebe agora. A mente só sabe o que passa por aqui. */
export function perceive(e: DeepReadonly<Entity>, state: DeepReadonly<UniverseState>, t: Terrain, tick: number): Percepts {
  const light = state.world.environment.light
  const r = visionRadius(e, light, t)
  const plants: PerceivedPlant[] = []
  const water: [number, number, number][] = []
  const r2 = r * r
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d2 = dx * dx + dy * dy
      if (d2 > r2) continue
      const x = e.x + dx
      const y = e.y + dy
      if (!inBounds(x, y)) continue
      const cell = y * SIZE + x
      if (isWater(t.biome[cell]!)) {
        water.push([x, y, d2])
        continue
      }
      const p = plantAtCell(state.world.plants as never, cell)
      if (!p) continue
      const f = SPECIES[p.species].features
      const d = Math.sqrt(d2)
      if (d > detailRadius(f.size, light, e.traits.observation)) continue
      plants.push({ id: p.id, x, y, species: p.species, features: f, fruits: p.fruits, distance: d })
    }
  }
  water.sort((a, b) => a[2] - b[2])

  const agents: PerceivedAgent[] = []
  if (!e.asleep) {
    for (const other of Object.values(state.entities.byId)) {
      if (other.id === e.id) continue
      const d = Math.hypot(other.x - e.x, other.y - e.y)
      if (d > Math.max(r, 2)) continue
      agents.push({
        id: other.id,
        x: other.x,
        y: other.y,
        distance: d,
        kind: 'humanoid',
        look: 'humanoid',
        action: other.alive ? other.action.action : 'idle',
        plantId: other.action.plantId,
        signal: other.alive ? other.action.signal : undefined,
        targetEntity: other.action.targetEntity,
        alive: other.alive,
        asleep: other.asleep,
        // Sinais visíveis de perto: andar encurvado, ferida.
        looksSick: other.alive && d <= 8 && nauseaOf(other.body as never) > 0.3,
        looksHurt: other.alive && d <= 8 && other.body.pain > 0.45
      })
    }
    for (const a of state.world.animals) {
      const d = Math.hypot(a.x - e.x, a.y - e.y)
      // Animais pequenos só são notados de mais perto.
      const range = a.species === 'A1' ? Math.min(r, 10) : r
      if (d > range) continue
      agents.push({
        id: `animal:${a.id}`,
        x: a.x,
        y: a.y,
        distance: d,
        kind: 'animal',
        look: creatureLook(ANIMALS[a.species].features),
        action: a.state === 'rest' ? 'sleep' : a.state,
        signal: a.state === 'threat' ? 'growl' : undefined,
        targetEntity: a.target ?? undefined,
        alive: true,
        asleep: a.state === 'rest',
        looksSick: false,
        looksHurt: false
      })
    }
  }

  const felt = feltTemperature(e, state, t)
  return {
    tick,
    radius: r,
    plants,
    water: water.slice(0, 6).map(([x, y]) => [x, y]),
    newlySeen: [],
    agents,
    feel: {
      hunger: e.body.hunger,
      thirst: e.body.thirst,
      tiredness: 1 - e.body.energy,
      pain: e.body.pain,
      nausea: nauseaOf(e.body as never),
      cold: e.body.cold,
      wet: e.body.wetness
    },
    dark: light < 0.15,
    raining: state.world.weather.raining,
    feltTemperature: felt,
    biome: t.biome[idx(e.x, e.y)]!
  }
}

export const creatureLook = (f: AnimalFeatures): string => `creature:${f.size}|${f.color}|${f.body}`
