import type { Engine } from '../core/simulation.ts'
import type { DeepReadonly } from '../core/state.ts'
import { Rng } from '../core/rng.ts'
import type { Entity } from '../entities/types.ts'
import { Biome, idx, inBounds, moveCost, type Terrain } from './terrain.ts'
import { getTerrain } from './terrain.ts'

/**
 * Fauna do jardim (GENESIS §4): duas espécies com comportamento simples por
 * regras. Elas são parte do MUNDO, não habitantes: não aprendem nem lembram.
 *
 * - A1, pequeno herbívoro: inofensivo, foge de quem se aproxima.
 * - A2, animal grande: vive na floresta; avisa (rosna) quando alguém chega
 *   perto demais e ataca se a pessoa não se afastar. Um ataque fere; ataques
 *   repetidos podem matar. Ensina cautela por experiência, não por roteiro.
 */

export type AnimalSpecies = 'A1' | 'A2'
export type AnimalState = 'wander' | 'graze' | 'flee' | 'threat' | 'attack' | 'rest'

/** Aparência perceptível (os habitantes reconhecem por isto, não pela espécie). */
export interface AnimalFeatures {
  size: 'small' | 'large'
  color: 'gray' | 'brown'
  body: 'quadruped'
}

export interface AnimalSpec {
  id: AnimalSpecies
  observerLabel: string
  features: AnimalFeatures
  count: number
  /** Células por tick andando / correndo. */
  walk: number
  run: number
  /** Raio (células) da área onde vive. */
  range: number
  habitat: number[]
}

export const ANIMALS: Record<AnimalSpecies, AnimalSpec> = {
  A1: {
    id: 'A1',
    observerLabel: 'pequeno herbívoro',
    features: { size: 'small', color: 'gray', body: 'quadruped' },
    count: 10,
    walk: 0.6,
    run: 5,
    range: 14,
    habitat: [Biome.Grass, Biome.Shore]
  },
  A2: {
    id: 'A2',
    observerLabel: 'animal grande',
    features: { size: 'large', color: 'brown', body: 'quadruped' },
    count: 2,
    walk: 0.8,
    run: 4.5,
    range: 12,
    habitat: [Biome.Forest]
  }
}

export interface Animal {
  id: number
  species: AnimalSpecies
  x: number
  y: number
  homeX: number
  homeY: number
  facing: number
  state: AnimalState
  /** Para onde está indo quando vagueia. */
  goalX: number
  goalY: number
  /** Habitante que provocou a reação atual. */
  target: string | null
  /** Ticks no estado atual (ameaça) ou até poder atacar de novo. */
  timer: number
  cooldown: number
  /** Movimento acumulado (fração de célula). */
  stride: number
}

/** Ataque registrado pelo mundo; o ENTITY ENGINE aplica o ferimento. */
export interface Attack {
  seq: number
  tick: number
  animalId: number
  species: AnimalSpecies
  target: string
  damage: number
}

const THREAT_RADIUS = 3.5
const ATTACK_RADIUS = 2.2
const FLEE_RADIUS = 4.5

/** Coloca os animais longe dos pontos onde os habitantes surgem. */
export function seedAnimals(seed: string, t: Terrain): Animal[] {
  const rng = Rng.fromSeed(seed, 'world:fauna:seed')
  const animals: Animal[] = []
  let id = 1
  for (const spec of Object.values(ANIMALS)) {
    const minSpawnDist = spec.id === 'A2' ? 28 : 8
    for (let n = 0; n < spec.count; n++) {
      for (let tries = 0; tries < 4000; tries++) {
        const x = rng.int(4, t.size - 5)
        const y = rng.int(4, t.size - 5)
        if (!spec.habitat.includes(t.biome[idx(x, y)]!)) continue
        if (t.spawns.some((s) => Math.hypot(s.x - x, s.y - y) < minSpawnDist)) continue
        if (spec.id === 'A2' && animals.some((a) => a.species === 'A2' && Math.hypot(a.x - x, a.y - y) < 30)) continue
        animals.push({ id: id++, species: spec.id, x, y, homeX: x, homeY: y, facing: rng.range(0, 6.28), state: 'wander', goalX: x, goalY: y, target: null, timer: 0, cooldown: 0, stride: 0 })
        break
      }
    }
  }
  return animals
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by)

/** Dá passos em direção a (tx, ty), evitando água funda. */
function stepToward(a: Animal, t: Terrain, tx: number, ty: number, speed: number): void {
  a.stride += speed
  while (a.stride >= 1) {
    const dx = Math.sign(Math.round(tx) - a.x)
    const dy = Math.sign(Math.round(ty) - a.y)
    if (dx === 0 && dy === 0) {
      a.stride = 0
      return
    }
    // Tenta o passo direto e, se bloqueado, os dois vizinhos.
    const options: [number, number][] = [[dx, dy], [dx, 0], [0, dy]]
    let moved = false
    for (const [ox, oy] of options) {
      if (ox === 0 && oy === 0) continue
      const nx = a.x + ox
      const ny = a.y + oy
      if (!inBounds(nx, ny)) continue
      const c = moveCost(t, nx, ny)
      if (!Number.isFinite(c) || c >= 4) continue // animais não atravessam água
      a.facing = Math.atan2(oy, ox)
      a.x = nx
      a.y = ny
      a.stride -= 1
      moved = true
      break
    }
    if (!moved) {
      a.stride = 0
      return
    }
  }
}

function pickWanderGoal(a: Animal, t: Terrain, rng: Rng): void {
  const spec = ANIMALS[a.species]
  for (let i = 0; i < 12; i++) {
    const x = Math.round(a.homeX + rng.range(-spec.range, spec.range))
    const y = Math.round(a.homeY + rng.range(-spec.range, spec.range))
    if (!inBounds(x, y)) continue
    if (!spec.habitat.includes(t.biome[idx(x, y)]!)) continue
    a.goalX = x
    a.goalY = y
    return
  }
  a.goalX = a.homeX
  a.goalY = a.homeY
}

function nearestHumanoid(a: Animal, entities: readonly DeepReadonly<Entity>[]): [DeepReadonly<Entity> | null, number] {
  let best: DeepReadonly<Entity> | null = null
  let bestD = Infinity
  for (const e of entities) {
    if (!e.alive) continue
    const d = dist(a.x, a.y, e.x, e.y)
    if (d < bestD) {
      bestD = d
      best = e
    }
  }
  return [best, bestD]
}

/**
 * Comportamento por regras, um tick. Devolve um ataque se houver.
 * `night`: animais descansam perto de casa à noite.
 */
export function animalTick(a: Animal, t: Terrain, entities: readonly DeepReadonly<Entity>[], night: boolean, rng: Rng): { damage: number; target: string } | null {
  const spec = ANIMALS[a.species]
  if (a.cooldown > 0) a.cooldown--
  const [near, d] = nearestHumanoid(a, entities)

  if (a.species === 'A1') {
    if (near && d < FLEE_RADIUS && !near.asleep) {
      a.state = 'flee'
      a.target = near.id
      const ax = a.x + (a.x - near.x) * 3
      const ay = a.y + (a.y - near.y) * 3
      stepToward(a, t, ax, ay, spec.run)
      return null
    }
  } else {
    // Animal grande.
    const provoked = near && d < THREAT_RADIUS && (a.state !== 'rest' || d < 1.6)
    if (a.state === 'threat' && near && near.id === a.target) {
      a.timer++
      if (d < ATTACK_RADIUS && a.timer >= 2 && a.cooldown === 0) {
        // Não se afastou: ataca (avança até ficar ao lado).
        stepToward(a, t, near.x + Math.sign(a.x - near.x), near.y + Math.sign(a.y - near.y), spec.run)
        a.state = 'attack'
        a.cooldown = 45
        a.timer = 0
        a.facing = Math.atan2(near.y - a.y, near.x - a.x)
        const damage = 0.22 + rng.next() * 0.14
        return { damage, target: near.id }
      }
      if (d > THREAT_RADIUS + 1.5 || a.timer > 6) {
        a.state = 'wander'
        a.target = null
        pickWanderGoal(a, t, rng)
      } else {
        a.facing = Math.atan2(near.y - a.y, near.x - a.x)
      }
      return null
    }
    if (a.state === 'attack') {
      // Depois do ataque, recua para o centro do território.
      a.state = 'wander'
      a.target = null
      a.goalX = a.homeX
      a.goalY = a.homeY
    } else if (provoked && near && a.cooldown === 0) {
      a.state = 'threat'
      a.target = near.id
      a.timer = 0
      a.facing = Math.atan2(near.y - a.y, near.x - a.x)
      return null
    }
  }

  if (night) {
    if (dist(a.x, a.y, a.homeX, a.homeY) > 2) stepToward(a, t, a.homeX, a.homeY, spec.walk)
    else a.state = 'rest'
    return null
  }
  if (a.state === 'rest' || a.state === 'flee') a.state = 'wander'
  if (a.state === 'graze') {
    if (rng.chance(0.08)) a.state = 'wander'
    return null
  }
  if (dist(a.x, a.y, a.goalX, a.goalY) < 1) {
    if (rng.chance(0.5)) a.state = 'graze'
    pickWanderGoal(a, t, rng)
    return null
  }
  stepToward(a, t, a.goalX, a.goalY, spec.walk)
  return null
}

/**
 * Fase da fauna no WORLD ENGINE (mesmo dono: escreve em `world`).
 * Lê as posições dos habitantes do tick anterior.
 */
export const faunaEngine: Engine<'world'> = {
  name: 'fauna',
  owner: 'world',
  owns: ['world'],
  update({ tick, read, own, emit, rng }) {
    const world = own.world
    const t = getTerrain(read.meta.seed)
    // Ataques que o ENTITY ENGINE já aplicou podem sair do registro.
    world.attacks = world.attacks.filter((a) => a.seq > read.entities.attackCursor)
    const entities = Object.values(read.entities.byId)
    const night = !world.environment.isDaylight
    const r = rng('fauna')
    for (const a of world.animals) {
      const prev = a.state
      const hit = animalTick(a, t, entities, night, r)
      const who = a.target ? read.entities.byId[a.target]?.name : undefined
      if (a.state === 'threat' && prev !== 'threat' && who) {
        emit({ type: 'fauna.threat', actor: `animal:${a.id}`, relevance: 0.45, summary: `Um animal grande rosna para ${who}`, data: { animal: a.id, target: a.target } })
      }
      if (hit) {
        const seq = world.nextAttackSeq++
        world.attacks.push({ seq, tick, animalId: a.id, species: a.species, target: hit.target, damage: hit.damage })
        emit({ type: 'fauna.attack', actor: `animal:${a.id}`, relevance: 0.85, summary: `Um animal grande ataca ${who ?? hit.target}`, data: { animal: a.id, target: hit.target, damage: hit.damage } })
      }
    }
  }
}
