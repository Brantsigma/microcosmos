import type { Engine } from '../core/simulation.ts'
import type { NewEvent } from '../core/events.ts'
import { plantById, SPECIES } from '../world/plants.ts'
import { getTerrain, idx, isWater, moveCost } from '../world/terrain.ts'
import { bodyTick, newBody } from './body.ts'
import { creatureLook, feltTemperature, perceive } from './perception.ts'
import { ANIMALS } from '../world/fauna.ts'
import type { Entity, Intention, Traits } from './types.ts'

export function newEntity(id: string, name: string, traits: Traits, x: number, y: number, tick: number, speed: number): Entity {
  return {
    id,
    name,
    kind: 'humanoid',
    bornTick: tick,
    alive: true,
    x,
    y,
    facing: 0,
    traits,
    body: newBody(speed),
    action: { action: 'idle' },
    busy: 0,
    asleep: false,
    outcomes: [],
    traveled: 0,
    stride: 0
  }
}

function kill(e: Entity, cause: string, tick: number, emit: (ev: NewEvent) => unknown): void {
  e.alive = false
  e.asleep = false
  e.diedTick = tick
  e.causeOfDeath = cause
  e.percepts = undefined
  emit({ type: 'entity.died', actor: `entity:${e.id}`, relevance: 1, summary: `${e.name} morreu (${cause})`, data: { cause, x: e.x, y: e.y } })
}

/**
 * ENTITY ENGINE · fase 1 (antes da mente): corpo, morte, despertar e percepção.
 */
export const entityBodyEngine: Engine<'entities'> = {
  name: 'entity.body',
  owner: 'ENTITY',
  owns: ['entities'],
  update({ tick, read, own, emit }) {
    const t = getTerrain(read.meta.seed)
    // Ataques de animais registrados pelo mundo no tick anterior.
    const wounded = new Set<string>()
    for (const a of read.world.attacks) {
      if (a.seq <= own.entities.attackCursor) continue
      own.entities.attackCursor = a.seq
      const e = own.entities.byId[a.target]
      if (!e || !e.alive) continue
      e.body.health = Math.max(0, e.body.health - a.damage)
      e.body.pain = Math.max(e.body.pain, 0.85)
      if (e.body.health <= 0) {
        kill(e, 'ferimentos', tick, emit)
        continue
      }
      if (e.asleep) {
        e.asleep = false
        e.outcomes.push({ kind: 'woke', tick })
      }
      e.busy = 0
      const animal = read.world.animals.find((x) => x.id === a.animalId)
      e.outcomes.push({ kind: 'attacked', tick, animalId: a.animalId, look: creatureLook(ANIMALS[a.species].features), damage: a.damage, x: animal?.x ?? e.x, y: animal?.y ?? e.y })
      wounded.add(e.id)
    }
    for (const e of Object.values(own.entities.byId)) {
      if (!e.alive) continue
      const felt = feltTemperature(e, read, t)
      const { source: bodySource } = bodyTick(e.body, {
        moving: e.action.action === 'move',
        asleep: e.asleep,
        feltTemperature: felt,
        raining: read.world.weather.raining ? read.world.weather.rainIntensity : 0,
        inWater: isWater(t.biome[idx(e.x, e.y)]!)
      })
      const source = wounded.has(e.id) ? 'ferimentos' : bodySource
      if (e.body.health <= 0) {
        kill(e, source ?? 'desconhecida', tick, emit)
        continue
      }
      if (!e.asleep && e.body.energy <= 0.02) {
        // Exaustão: o corpo apaga, queira a mente ou não.
        e.asleep = true
        emit({ type: 'entity.collapsed', actor: `entity:${e.id}`, relevance: 0.6, summary: `${e.name} perde os sentidos de exaustão`, data: { x: e.x, y: e.y } })
      } else if (e.asleep) {
        const light = read.world.environment.light
        const b = e.body
        // Ritmo do dia: no escuro o corpo continua dormindo mesmo descansado;
        // com luz, acorda quando já recuperou o bastante.
        const rested = light > 0.15 && (b.energy >= 0.99 || (b.energy > 0.75 && light > 0.35))
        const urgent = b.energy > 0.25 && (b.thirst > 0.9 || b.hunger > 0.95 || b.pain > 0.6 || b.cold > 0.85)
        if (rested || urgent) {
          e.asleep = false
          e.outcomes.push({ kind: 'woke', tick })
        }
      }
      e.percepts = perceive(e, read, t, tick)
    }
  }
}

/**
 * ENTITY ENGINE · fase 2 (depois da mente): executa a intenção. O mundo decide
 * o que acontece de fato. A mente fica sabendo pelo resultado (outcome).
 */
export const entityActionEngine: Engine<'entities'> = {
  name: 'entity.actions',
  owner: 'ENTITY',
  owns: ['entities'],
  update({ tick, read, own }) {
    const t = getTerrain(read.meta.seed)
    const ents = own.entities
    ents.harvests = ents.harvests.filter((h) => h.seq > read.world.harvestCursor)
    for (const e of Object.values(ents.byId)) {
      e.outcomes = []
      if (!e.alive) continue
      if (e.busy > 0) {
        e.busy--
        continue
      }
      const mind = read.minds.byId[e.id]
      const intent = (mind ? structuredClone(mind.intention) : { action: 'idle' }) as Intention
      e.action = intent
      switch (intent.action) {
        case 'sleep':
          e.asleep = true
          break
        case 'move': {
          let budget = (e.stride ?? 0) + e.body.speed * (0.5 + 0.5 * e.body.energy) * (e.body.health < 0.4 ? 0.6 : 1)
          const path = intent.path ?? []
          while (path.length) {
            const [nx, ny] = path[0]!
            const cost = moveCost(t, nx, ny) * (nx !== e.x && ny !== e.y ? Math.SQRT2 : 1)
            if (!Number.isFinite(cost)) {
              e.outcomes.push({ kind: 'blocked', tick, x: nx, y: ny })
              path.length = 0
              break
            }
            if (cost > budget) break
            budget -= cost
            e.facing = Math.atan2(ny - e.y, nx - e.x)
            e.traveled += Math.hypot(nx - e.x, ny - e.y)
            e.x = nx
            e.y = ny
            path.shift()
          }
          e.stride = path.length ? Math.min(budget, 6) : 0
          if (path.length === 0 && intent.x === e.x && intent.y === e.y) e.outcomes.push({ kind: 'arrived', tick, x: e.x, y: e.y })
          e.action.path = path
          break
        }
        case 'eat': {
          const plant = intent.plantId !== undefined ? plantById(read.world.plants, intent.plantId) : undefined
          if (!plant || Math.max(Math.abs(plant.x - e.x), Math.abs(plant.y - e.y)) > 1) break
          const pending = ents.harvests.filter((h) => h.plantId === plant.id).length
          if (plant.fruits - pending <= 0) {
            e.outcomes.push({ kind: 'ate-nothing', tick, plantId: plant.id })
            break
          }
          ents.harvests.push({ seq: ents.nextHarvestSeq++, plantId: plant.id, by: e.id, tick })
          const sp = SPECIES[plant.species]
          const b = e.body
          const before = { hunger: b.hunger, thirst: b.thirst }
          b.hunger = Math.max(0, b.hunger - sp.hidden.nutrition)
          b.thirst = Math.max(0, b.thirst - sp.hidden.hydration)
          b.toxins += sp.hidden.toxicity
          e.facing = Math.atan2(plant.y - e.y, plant.x - e.x)
          e.busy = 2
          e.outcomes.push({
            kind: 'ate',
            tick,
            plantId: plant.id,
            species: plant.species,
            features: sp.features,
            hungerBefore: before.hunger,
            hungerAfter: b.hunger,
            thirstBefore: before.thirst,
            thirstAfter: b.thirst,
            satiety: sp.hidden.nutrition,
            quench: sp.hidden.hydration
          })
          break
        }
        case 'drink': {
          const near = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(
            ([dx, dy]) => isWater(t.biome[idx(Math.min(127, Math.max(0, e.x + dx!)), Math.min(127, Math.max(0, e.y + dy!)))]!)
          )
          if (!near) {
            e.outcomes.push({ kind: 'drink-failed', tick, x: e.x, y: e.y })
            break
          }
          const before = e.body.thirst
          e.body.thirst = Math.max(0, e.body.thirst - 0.45)
          e.busy = 1
          e.outcomes.push({ kind: 'drank', tick, x: intent.x ?? e.x, y: intent.y ?? e.y, thirstBefore: before, thirstAfter: e.body.thirst })
          break
        }
        case 'rest':
          e.body.energy = Math.min(1, e.body.energy + 1 / (14 * 60))
          break
        case 'look':
          e.busy = 1
          if (intent.x !== undefined && intent.y !== undefined) e.facing = Math.atan2(intent.y - e.y, intent.x - e.x)
          break
        case 'gesture':
        case 'vocalize': {
          // Gesto e som são visíveis a quem estiver perto; o SOCIAL ENGINE
          // decide o que o outro entende.
          const other = intent.targetEntity ? ents.byId[intent.targetEntity] : undefined
          if (intent.x !== undefined && intent.y !== undefined && (intent.x !== e.x || intent.y !== e.y)) e.facing = Math.atan2(intent.y - e.y, intent.x - e.x)
          else if (other) e.facing = Math.atan2(other.y - e.y, other.x - e.x)
          break
        }
        default:
          break
      }
    }
  }
}
