import type { DeepReadonly } from '../core/state.ts'
import type { Rng } from '../core/rng.ts'
import type { Entity, Intention, Percepts } from '../entities/types.ts'
import { Biome, idx, inBounds, isWater, SIZE, type Terrain } from '../world/terrain.ts'
import { predict, WATER_KEY, lookKey } from './beliefs.ts'
import { explorationSamples, placeTrust, planningBudget } from './capacities.ts'
import { planPath } from './pathfinding.ts'
import { isSeen, unseenAround } from './seen.ts'
import type { Goal, GoalKind, Mind } from './types.ts'
import type { Relation } from '../social/types.ts'
import { CALL_INTERVAL, socialCandidates } from './social-decide.ts'

/**
 * Decisão local por utilidade (ARCHITECTURE §5.1). Nenhum LLM.
 *
 * Cada objetivo candidato recebe uma pontuação a partir de:
 *   necessidade do corpo × expectativa (o que a MENTE acredita) × emoção × traços.
 * O habitante escolhe com base no que sabe, não no que é verdade. Ele pode
 * comer algo que acha bom e passar mal; pode ir a um lugar lembrado e não
 * encontrar mais frutos.
 */

export interface DecideContext {
  tick: number
  e: DeepReadonly<Entity>
  p: DeepReadonly<Percepts>
  t: Terrain
  rng: Rng
  /** Chamado quando o habitante deixa de comer algo por causa de uma crença ruim. */
  onRefuse?: (look: string, plantId: number) => void
  /** Como este habitante vê os outros (SOCIAL ENGINE). */
  relations?: DeepReadonly<Record<string, Relation>>
}

export interface Decision {
  goal: Goal
  intention: Intention
  planned: boolean
  planComplete: boolean
  planLength: number
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by)
const blockOf = (x: number, y: number) => Math.floor(y / 8) * 16 + Math.floor(x / 8)
const blockCenter = (b: number): [number, number] => [(b % 16) * 8 + 4, Math.floor(b / 16) * 8 + 4]

export function decide(m: Mind, ctx: DecideContext): Decision {
  const { e, p, t, tick, rng } = ctx
  const tr = e.traits
  const em = m.emotions
  const H = p.feel.hunger
  const T = p.feel.thirst
  const tired = p.feel.tiredness
  const cands: Goal[] = []
  const add = (kind: GoalKind, utility: number, reasons: [string, number][], target: Partial<Goal> = {}) => {
    if (utility > 0) cands.push({ kind, utility, reasons, since: tick, ...target })
  }

  // ── Beber ──
  const needT = T ** 1.4 * 1.8
  const waterBelief = m.beliefs[WATER_KEY]
  const knowsWater = !!waterBelief && waterBelief.hydration > 0.05
  let nearestWater: [number, number] | null = null
  let nearestWaterD = Infinity
  for (const [x, y] of [...p.water, ...m.waterSpots.map(([x, y]) => [x, y] as const)]) {
    const d = dist(e.x, e.y, x, y)
    if (d < nearestWaterD) {
      nearestWaterD = d
      nearestWater = [x, y]
    }
  }
  if (nearestWater) {
    const conf = knowsWater ? 1 : 0.3 + 0.4 * tr.curiosity
    add('drink', needT * conf - nearestWaterD * 0.003, [['sede', T], [knowsWater ? 'sabe que a água mata a sede' : 'água desconhecida', conf]], { x: nearestWater[0], y: nearestWater[1] })
  }

  // ── Comer ──
  const needH = H ** 1.3 * 1.6
  let bestFood: Goal | null = null
  const consider = (plantId: number, x: number, y: number, features: Parameters<typeof predict>[1], remembered: boolean) => {
    const pred = predict(m, features)
    const value = pred.nutrition / 0.1
    const risk = pred.sickness * (2 + 4 * em.fear)
    const novelty = pred.tried ? 0 : (0.1 + 0.3 * tr.curiosity) * (H > 0.4 ? 1 : 0.3)
    const d = dist(e.x, e.y, x, y)
    const u = needH * (value * (remembered ? 0.8 : 1) + novelty - risk) - d * 0.003
    if (pred.sickness > 0.3 && needH > 0.4 && value > 0.2 && u <= 0) ctx.onRefuse?.(lookKey(features), plantId)
    if (!bestFood || u > bestFood.utility) {
      bestFood = {
        kind: 'eat',
        utility: u,
        since: tick,
        x,
        y,
        plantId,
        reasons: [
          ['fome', H],
          [remembered ? 'lembrança de frutos ali' : 'frutos à vista', remembered ? 0.8 : 1],
          [pred.tried ? 'já provou' : 'nunca provou', pred.confidence],
          ['mal-estar esperado', pred.sickness]
        ]
      }
    }
  }
  const visible = new Set<number>()
  for (const pl of p.plants) {
    visible.add(pl.id)
    if (pl.fruits > 0) consider(pl.id, pl.x, pl.y, pl.features, false)
  }
  const trust = placeTrust(m)
  for (const place of Object.values(m.places)) {
    if (visible.has(place.plantId) || place.fruits <= 0 || tick - place.seenTick > trust) continue
    const [color, pattern, shape, size, form] = place.look.split('|')
    consider(place.plantId, place.x, place.y, { color, pattern, shape, size, form } as Parameters<typeof predict>[1], true)
  }
  if (bestFood) add('eat', (bestFood as Goal).utility, (bestFood as Goal).reasons, bestFood)

  // ── Dormir, descansar, abrigar-se ──
  const dark = p.dark
  // Com medo não se dorme (a menos que o corpo não aguente mais).
  // No escuro o sono vem fácil, mas só com algum cansaço (ninguém dorme ao abrir os olhos).
  // Com muito frio não se consegue dormir, a menos que o corpo não aguente mais.
  const sleepy = dark ? tired > 0.2 : tired > 0.75
  const tooCold = p.feel.cold > 0.8 && tired < 0.9
  const sleepU = (sleepy && !tooCold ? (dark ? 0.3 + tired * 0.9 : tired ** 2 * 1.3) : 0) * (1 - em.fear * 0.75 * (1 - tired ** 4))
  if (sleepU > 0) {
    const home = m.home
    if (dark && home !== null) {
      const [hx, hy] = blockCenter(home)
      const dh = dist(e.x, e.y, hx, hy)
      if (dh > 4 && dh < 50) add('go-home', sleepU + 0.05, [['escuro', 1], ['cansaço', tired], ['lugar preferido', home]], { x: hx, y: hy })
    }
    // Um lugar associado a dor não serve para dormir: procura outro já conhecido.
    const hereValue = m.placeValue[blockOf(e.x, e.y)] ?? 0
    if (hereValue < -1) {
      let best: [number, number] | null = null
      let bestV = 0.5
      for (const [b, v] of Object.entries(m.placeValue)) {
        const c = blockCenter(Number(b))
        if (v > bestV && dist(e.x, e.y, c[0], c[1]) < 50) {
          bestV = v
          best = c
        }
      }
      if (best) add('go-home', sleepU + 0.25, [['lugar associado a dor', -hereValue], ['cansaço', tired]], { x: best[0], y: best[1] })
    }
    add('sleep', hereValue < -1 ? sleepU * 0.5 : sleepU, [['escuro', dark ? 1 : 0], ['cansaço', tired]])
  }
  const forestW = m.nightWarmth[Biome.Forest]
  const openW = m.nightWarmth[Biome.Grass]
  const learnedShelter = forestW && openW && forestW.n > 20 && openW.n > 20 && forestW.temp - openW.temp > 1
  if (dark && learnedShelter && p.biome !== Biome.Forest && (p.feel.cold > 0.15 || p.feel.wet > 0.3)) {
    const f = nearestKnownBiome(m, t, e.x, e.y, Biome.Forest, 30)
    if (f) add('shelter', 0.3 + p.feel.cold + p.feel.wet * 0.3, [['frio', p.feel.cold], ['aprendeu que a floresta é mais quente à noite', 1]], { x: f[0], y: f[1] })
  }
  if (!dark && (tired > 0.7 || p.feel.pain > 0.35)) add('rest', Math.max((tired - 0.7) * 1.5, p.feel.pain * 0.9), [['cansaço', tired], ['dor', p.feel.pain]])
  // Acordado no escuro, sem sono: deitar e esperar a luz.
  if (dark && sleepU <= 0 && p.feel.cold < 0.6) add('rest', 0.08, [['escuro', 1]])
  // Frio à noite: mexer-se esquenta; perto de outro corpo, mais ainda.
  if (dark && p.feel.cold > 0.55) {
    const warmth = warmSpot(m, e, tick)
    if (warmth) add('warm-up', 0.25 + p.feel.cold * 0.6, [['frio', p.feel.cold], [warmth.near ? 'outro perto' : 'mexer-se aquece', 1]], { x: warmth.x, y: warmth.y, targetEntity: warmth.near })
  }

  // ── Explorar e investigar ──
  const needMax = Math.max(needH, needT)
  const seekWater = !nearestWater || (!knowsWater && T > 0.5)
  const seekFood = !bestFood && H > 0.45
  let exploreU =
    (0.25 * tr.curiosity + 0.2 * tr.exploration + 0.35 * em.interest - 0.5 * em.fear - 0.3 * em.distress) * (1 - needMax * 0.7) +
    (seekWater ? needT * 0.6 : 0) +
    (seekFood ? needH * 0.5 : 0)
  if (dark) exploreU *= 0.15
  if (exploreU > 0) {
    const target = chooseFrontier(m, e, t, rng, m.goal?.kind === 'explore' ? m.goal : null)
    if (target) {
      add('explore', exploreU, [['curiosidade', tr.curiosity], ['interesse', em.interest], ...(seekWater ? [['procura água', T] as [string, number]] : []), ...(seekFood ? [['procura comida', H] as [string, number]] : [])], { x: target[0], y: target[1] })
    }
  }
  if (!dark) {
    for (const pl of p.plants) {
      const look = lookKey(pl.features)
      if (m.inspected.includes(look)) continue
      const u = (0.35 * tr.observation + 0.25 * tr.curiosity) * (1 - needMax * 0.7) + em.interest * 0.2 - em.fear * 0.3
      add('investigate', u, [['aparência nova', 1], ['observação', tr.observation]], { x: pl.x, y: pl.y, plantId: pl.id })
      break
    }
  }

  socialCandidates(m, { tick, e, p, t, rng, relations: ctx.relations ?? {} }, add)

  // Passear: sem nada urgente, a inquietação leva a andar por lugares conhecidos,
  // rever onde havia frutos, subir a um ponto alto, voltar a um lugar bom.
  if (!dark && needMax < 0.45 && tired < 0.7) {
    const keep = m.goal?.kind === 'wander' && m.goal.x !== undefined && dist(e.x, e.y, m.goal.x, m.goal.y!) > 1 ? m.goal : null
    const target = keep ? { x: keep.x!, y: keep.y!, why: keep.reasons[1]?.[0] ?? 'andar' } : wanderTarget(m, e, t, rng, tick)
    if (target) {
      const u = 0.04 + 0.06 * tr.curiosity + 0.04 * em.interest + m.restless * 0.35
      add('wander', u, [['inquietação', m.restless], [target.why, 1], ['curiosidade', tr.curiosity]], { x: target.x, y: target.y })
    }
  }

  add('idle', 0.05, [['nada urgente', 1]])

  // Persistência: o objetivo atual ganha um bônus para evitar indecisão.
  const current = m.goal
  const same = (a: Goal, b: Goal) =>
    a.kind === b.kind && (a.targetEntity !== undefined || b.targetEntity !== undefined ? a.targetEntity === b.targetEntity : a.x === b.x && a.y === b.y)
  for (const c of cands) {
    c.utility += rng.normal(0, 0.02 * (1 + tr.curiosity))
    if (current && same(c, current) && c.kind !== 'communicate') c.utility += 0.12
  }
  cands.sort((a, b) => b.utility - a.utility)
  const goal = cands[0]!
  if (current && same(goal, current)) goal.since = current.since

  return toIntention(m, ctx, goal)
}

function toIntention(m: Mind, ctx: DecideContext, goal: Goal): Decision {
  const { e, t } = ctx
  const done = (intention: Intention): Decision => ({ goal, intention, planned: false, planComplete: true, planLength: 0 })
  if (goal.kind === 'sleep') return done({ action: 'sleep' })
  if (goal.kind === 'rest') return done({ action: 'rest' })
  if (goal.kind === 'idle') return done({ action: 'idle' })
  if (goal.x === undefined || goal.y === undefined) return done({ action: 'idle' })

  const d = Math.max(Math.abs(goal.x - e.x), Math.abs(goal.y - e.y))
  if (goal.kind === 'eat' && d <= 1) return done({ action: 'eat', plantId: goal.plantId })
  if (goal.kind === 'investigate' && goal.targetEntity && d <= 2) return done({ action: 'look', x: goal.x, y: goal.y, targetEntity: goal.targetEntity })
  if (goal.kind === 'investigate' && d <= 1) return done({ action: 'look', plantId: goal.plantId, x: goal.x, y: goal.y })
  if (goal.kind === 'drink' && (d <= 1 || isWater(t.biome[idx(e.x, e.y)]!))) return done({ action: 'drink', x: goal.x, y: goal.y })
  if ((goal.kind === 'go-home' || goal.kind === 'shelter') && d <= 1) return done({ action: 'sleep' })
  if (goal.kind === 'communicate') {
    const alarm = goal.topic?.startsWith('alarm:')
    return done({ action: alarm ? 'vocalize' : 'gesture', targetEntity: goal.targetEntity, signal: goal.topic, x: goal.x, y: goal.y })
  }
  if (goal.kind === 'approach' && d <= 2) return done({ action: 'look', x: goal.x, y: goal.y })
  if (goal.kind === 'warm-up' && goal.targetEntity && d <= 1) return done({ action: 'rest' })
  // Procurando: de tempos em tempos, para e chama (pelo nome, se já existe um).
  if (goal.kind === 'seek' && ctx.tick - m.lastCall >= CALL_INTERVAL) {
    return done({ action: 'vocalize', signal: `call:${goal.targetEntity}`, targetEntity: goal.targetEntity })
  }
  if (d === 0) return done({ action: 'idle' })

  // Reaproveita o plano atual se ainda leva ao mesmo alvo (o corpo guarda quanto já andou).
  const prev = e.action
  // Seguir alguém: o alvo anda, então um plano para perto de onde ele estava ainda serve.
  const slack = goal.kind === 'approach' || goal.kind === 'warm-up' ? 3 : 0
  if (prev.action === 'move' && prev.x !== undefined && prev.y !== undefined && Math.abs(prev.x - goal.x) <= slack && Math.abs(prev.y - goal.y) <= slack && prev.path && prev.path.length > 0) {
    const [nx, ny] = prev.path[0]!
    if (Math.max(Math.abs(nx - e.x), Math.abs(ny - e.y)) <= 1) return done({ ...prev, path: prev.path.map((s) => [...s] as [number, number]) })
  }
  const plan = planPath(t, m.seen, [e.x, e.y], [goal.x, goal.y], planningBudget(m))
  if (plan.path.length === 0) return { goal: { ...goal, kind: 'idle' }, intention: { action: 'idle' }, planned: true, planComplete: false, planLength: 0 }
  return { goal, intention: { action: 'move', x: goal.x, y: goal.y, path: plan.path }, planned: true, planComplete: plan.complete, planLength: plan.path.length }
}

/** Escolhe para onde explorar: onde há mais desconhecido, ponderado pela distância. */
function chooseFrontier(m: Mind, e: DeepReadonly<Entity>, t: Terrain, rng: Rng, current: Goal | null): [number, number] | null {
  if (current && current.x !== undefined && current.y !== undefined) {
    const stillUnknown = unseenAround(m.seen, current.x, current.y, 4) > 3
    if (stillUnknown && dist(e.x, e.y, current.x, current.y) > 2) return [current.x, current.y]
  }
  const reach = 10 + 30 * e.traits.exploration
  let best: [number, number] | null = null
  let bestScore = -Infinity
  const samples = explorationSamples(m)
  for (let i = 0; i < samples; i++) {
    const ang = rng.range(0, Math.PI * 2)
    const r = rng.range(4, reach)
    const x = Math.round(e.x + Math.cos(ang) * r)
    const y = Math.round(e.y + Math.sin(ang) * r)
    if (!inBounds(x, y)) continue
    const c = idx(x, y)
    if (isSeen(m.seen, c) && t.biome[c] === Biome.DeepWater) continue
    const gain = unseenAround(m.seen, x, y, 6)
    const score = gain / (1 + r * 0.04 * (1 - e.traits.exploration)) + rng.next() * 0.5
    if (score > bestScore) {
      bestScore = score
      best = [x, y]
    }
  }
  return bestScore > 0.6 ? best : null
}

/**
 * Para onde passear: amostra lugares conhecidos a 6–30 células e prefere os
 * que a mente tem motivo para rever (frutos vistos há tempo, lugares bons,
 * pontos altos de onde se vê longe). Nada aqui usa o que a mente não sabe.
 */
function wanderTarget(m: Mind, e: DeepReadonly<Entity>, t: Terrain, rng: Rng, tick: number): { x: number; y: number; why: string } | null {
  let best: { x: number; y: number; why: string } | null = null
  let bestScore = -Infinity
  const places = Object.values(m.places)
  for (let i = 0; i < 10; i++) {
    let x: number
    let y: number
    let why = 'andar por aí'
    let score = rng.next()
    if (i < 3 && places.length) {
      const pl = places[rng.int(0, places.length)]!
      x = pl.x + rng.int(-1, 2)
      y = pl.y + rng.int(-1, 2)
      const stale = (tick - pl.seenTick) / 1440
      score += Math.min(1.5, stale) + (pl.fruits > 0 ? 0.3 : 0)
      why = 'rever onde havia frutos'
    } else {
      const ang = rng.range(0, Math.PI * 2)
      const r = rng.range(6, 30)
      x = Math.round(e.x + Math.cos(ang) * r)
      y = Math.round(e.y + Math.sin(ang) * r)
    }
    if (!inBounds(x, y)) continue
    const c = idx(x, y)
    if (!isSeen(m.seen, c) || isWater(t.biome[c]!)) continue
    const d = dist(e.x, e.y, x, y)
    if (d < 5) continue
    const value = m.placeValue[blockOf(x, y)] ?? 0
    if (value < -1) continue
    const high = t.height[c]! - t.height[idx(e.x, e.y)]!
    if (why === 'andar por aí' && high > 0.08) why = 'subir para ver longe'
    else if (why === 'andar por aí' && value > 2) why = 'voltar a um lugar bom'
    score += Math.max(0, high) * 4 + Math.min(1, Math.max(0, value) / 6) - d / 60
    if (score > bestScore) {
      bestScore = score
      best = { x, y, why }
    }
  }
  return best
}

/** Para onde ir para esquentar: o outro, se estava perto há pouco; senão, mexer-se em volta. */
function warmSpot(m: Mind, e: DeepReadonly<Entity>, tick: number): { x: number; y: number; near?: string } | null {
  for (const o of Object.values(m.others)) {
    if (o.stillSince !== null || tick - o.lastSeen > 6 * 60) continue
    const d = dist(e.x, e.y, o.x, o.y)
    if (d <= 25 && d > 1) return { x: o.x, y: o.y, near: o.id }
  }
  const k = Math.floor(tick / 20) % 4
  const dx = [2, 0, -2, 0][k]!
  const dy = [0, 2, 0, -2][k]!
  const x = e.x + dx
  const y = e.y + dy
  return inBounds(x, y) ? { x, y } : null
}

function nearestKnownBiome(m: Mind, t: Terrain, x0: number, y0: number, biome: number, r: number): [number, number] | null {
  let best: [number, number] | null = null
  let bestD = Infinity
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const x = x0 + dx
      const y = y0 + dy
      if (!inBounds(x, y)) continue
      const c = y * SIZE + x
      if (!isSeen(m.seen, c) || t.biome[c] !== biome) continue
      const d = dx * dx + dy * dy
      if (d < bestD) {
        bestD = d
        best = [x, y]
      }
    }
  }
  return best
}

export { blockOf, blockCenter }
