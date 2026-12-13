import type { DeepReadonly } from '../core/state.ts'
import type { Rng } from '../core/rng.ts'
import type { Entity, Percepts } from '../entities/types.ts'
import type { Relation } from '../social/types.ts'
import { idx, inBounds, isWater, type Terrain } from '../world/terrain.ts'
import { isSeen } from './seen.ts'
import { lookKey } from './beliefs.ts'
import type { Goal, GoalKind, Mind } from './types.ts'

/**
 * Candidatos sociais e de perigo para a decisão (ARCHITECTURE §5.1).
 * Aproximar-se, fugir ou comunicar aparecem quando a percepção traz o outro.
 * Quando o outro não está à vista, só a memória guia a procura: onde ele foi
 * visto, onde costuma dormir, de onde veio um chamado.
 */

type Add = (kind: GoalKind, utility: number, reasons: [string, number][], target?: Partial<Goal>) => void

export interface SocialContext {
  tick: number
  e: DeepReadonly<Entity>
  p: DeepReadonly<Percepts>
  t: Terrain
  rng: Rng
  /** Como este habitante vê cada outro (SOCIAL ENGINE). */
  relations: DeepReadonly<Record<string, Relation>>
}

/** Intervalo mínimo entre gestos de comunicação (ticks). */
export const GESTURE_COOLDOWN = 25
/** Intervalo entre chamados durante uma procura (ticks). */
export const CALL_INTERVAL = 40
/** Por quanto tempo um lugar já procurado é evitado (ticks). */
const SEARCHED_FOR = 240

export function socialCandidates(m: Mind, ctx: SocialContext, add: Add): void {
  const { e, p, t, tick } = ctx
  const tr = e.traits
  const em = m.emotions
  const urgency = Math.max(p.feel.hunger, p.feel.thirst, 1 - (1 - p.feel.tiredness) * 1.4, p.feel.pain)

  // ── Perigo: afastar-se de criaturas associadas a dor ──
  let worstDanger = 0
  let dangerSource: DeepReadonly<Percepts['agents'][number]> | null = null
  for (const a of p.agents) {
    if (a.kind !== 'animal') continue
    const belief = m.creatures[a.look]
    const growlingAtMe = a.signal === 'growl' && a.targetEntity === e.id
    const danger = Math.max(belief?.danger ?? 0, growlingAtMe ? 0.25 + em.fear * 0.5 : 0)
    if (danger < 0.12) continue
    const radius = 3 + 9 * danger
    if (a.distance > radius) continue
    const u = danger * (1.1 + em.fear) * (1 - a.distance / (radius + 1)) + (growlingAtMe ? 0.6 : 0)
    if (u > worstDanger) {
      worstDanger = u
      dangerSource = a
    }
  }
  // Perigo lembrado: a criatura sumiu de vista há pouco, mas estava ali perto.
  if (!dangerSource) {
    for (const [look, c] of Object.entries(m.creatures)) {
      if (c.danger < 0.3 || c.lastX === undefined || c.lastY === undefined || tick - c.lastTick > 180) continue
      const d = Math.hypot(c.lastX - e.x, c.lastY - e.y)
      const radius = 3 + 9 * c.danger
      if (d > radius) continue
      const u = c.danger * (0.8 + em.fear) * (1 - d / (radius + 1))
      if (u > worstDanger) {
        worstDanger = u
        dangerSource = { id: `memory:${look}`, x: c.lastX, y: c.lastY, distance: d, kind: 'animal', look, action: 'idle', alive: true, asleep: false, looksSick: false, looksHurt: false }
      }
    }
  }
  if (dangerSource) {
    const away = fleePoint(t, e.x, e.y, dangerSource.x, dangerSource.y, 9, e.facing)
    if (away) {
      add('avoid', worstDanger, [['perigo lembrado', m.creatures[dangerSource.look]?.danger ?? 0], ['medo', em.fear], ...(dangerSource.signal === 'growl' ? [['rosnado', 1] as [string, number]] : [])], {
        x: away[0],
        y: away[1],
        targetEntity: dangerSource.id
      })
    }
  }

  // ── Curiosidade por animais: chegar perto para observar ──
  if (!dangerSource && !p.dark) {
    let best: DeepReadonly<Percepts['agents'][number]> | null = null
    let bestU = 0
    for (const a of p.agents) {
      if (a.kind !== 'animal' || a.distance < 2.5) continue
      const c = m.creatures[a.look]
      const novelty = Math.max(0, 1 - (c?.n ?? 0) / 600)
      const u = (0.3 * tr.curiosity + 0.25 * tr.observation) * novelty * (1 - urgency * 0.8) * (1 - 2 * (c?.danger ?? 0)) - em.fear * 0.4
      if (u > bestU) {
        bestU = u
        best = a
      }
    }
    if (best) add('investigate', bestU, [['curiosidade', tr.curiosity], ['criatura pouco conhecida', 1]], { x: best.x, y: best.y, targetEntity: best.id })
  }

  // ── Procurar quem não está à vista (memória, não percepção) ──
  if (!p.dark) {
    for (const o of Object.values(m.others)) {
      if (o.stillSince !== null || p.agents.some((a) => a.id === o.id)) continue
      const rel = ctx.relations[o.id]
      const familiar = rel?.familiarity ?? 0
      const affection = rel?.affection ?? 0
      const heard = o.heardTick !== undefined && tick - o.heardTick <= 30
      const target = seekTarget(m, o, ctx, heard)
      if (!target) continue
      const pull = 0.5 + Math.max(0, affection) * 0.5 + familiar * 0.3
      let u = m.socialNeed ** 1.5 * (0.25 + 0.55 * tr.sociability) * pull + m.restless * 0.15 * m.socialNeed
      if (heard) u += 0.2 + (o.heardName ? 0.25 : 0)
      u *= (1 - em.fear * 0.8) * (1 - urgency * 0.7)
      add('seek', u, [['vontade de companhia', m.socialNeed], [target.why, 1], ['vínculo', familiar]], { x: target.x, y: target.y, targetEntity: o.id })
    }
  }

  // ── Outros habitantes ──
  for (const o of p.agents) {
    if (o.kind !== 'humanoid') continue
    const rel = ctx.relations[o.id]
    const model = m.others[o.id]
    const familiar = rel ? rel.familiarity : 0
    const affection = rel ? rel.affection : 0
    const novelty = model ? Math.max(0, 1 - model.sightings / 400) : 1

    if (!o.alive) {
      // Um corpo que não se move: só a curiosidade e o vínculo levam até ele.
      if (o.distance > 2) {
        const u = (0.15 * tr.curiosity + 0.4 * familiar) * (1 - urgency * 0.8)
        add('approach', u, [['não se move', 1], ['vínculo', familiar]], { x: o.x, y: o.y, targetEntity: o.id })
      }
      continue
    }

    // Aproximar-se: vontade de companhia, curiosidade pelo desconhecido, afeto.
    // Com afeto, acompanhar o outro vale por si (andar junto), não só por solidão.
    if (o.distance > 2.5) {
      const pull = model && model.sightings > 30 ? 0.45 + affection * 0.5 + familiar * 0.2 : 0.35 + tr.curiosity * 0.5 * novelty
      const bond = o.asleep ? 0 : Math.max(0, affection) * familiar * 0.35 * Math.min(1, o.distance / 8)
      const u = (m.socialNeed * (0.25 + 0.55 * tr.sociability) * pull + bond) * (1 - em.fear * 0.8) * (1 - urgency * 0.7)
      add('approach', u, [['vontade de companhia', m.socialNeed], ['sociabilidade', tr.sociability], [model ? 'conhecido' : 'desconhecido', model ? familiar : 1]], {
        x: o.x,
        y: o.y,
        targetEntity: o.id
      })
    }

    // Alarme: viu perigo e o outro está à vista.
    if (dangerSource && em.fear > 0.45 && tick - m.lastGesture > GESTURE_COOLDOWN / 2) {
      add('communicate', 0.5 + em.fear * 0.6, [['medo', em.fear], ['outro à vista', 1]], {
        x: dangerSource.x,
        y: dangerSource.y,
        targetEntity: o.id,
        topic: `alarm:${dangerSource.look}`
      })
    }

    // Comunicar: apontar algo que os dois podem ver e emitir um som.
    if (o.distance <= 4 && !o.asleep && tick - m.lastGesture > GESTURE_COOLDOWN) {
      const topic = chooseTopic(m, ctx, o.id)
      if (topic) {
        const comm = m.capacities.communication.level
        const u = m.socialNeed * (0.3 + 0.45 * tr.sociability) * (0.6 + 0.6 * comm) * (1 - urgency * 0.8) + em.interest * 0.08 + Math.max(0, affection) * 0.1
        add('communicate', u, [['vontade de companhia', m.socialNeed], ['comunicação', comm], ['outro perto', 1]], {
          x: topic.x,
          y: topic.y,
          targetEntity: o.id,
          topic: topic.key
        })
      }
    }
  }
}

/** Onde procurar o outro: de onde veio o chamado, onde foi visto, onde dorme; senão, em volta. */
function seekTarget(m: Mind, o: Mind['others'][string], ctx: SocialContext, heard: boolean): { x: number; y: number; why: string } | null {
  const { e, t, tick } = ctx
  if (heard && o.heardX !== undefined && o.heardY !== undefined) return { x: o.heardX, y: o.heardY, why: o.heardName ? 'ouviu o próprio nome' : 'ouviu um chamado' }
  const searched = (x: number, y: number) =>
    o.searchedTick !== undefined && tick - o.searchedTick < SEARCHED_FOR && Math.hypot(x - (o.searchedX ?? -99), y - (o.searchedY ?? -99)) < 6
  const options: { x: number; y: number; why: string }[] = []
  if (tick - o.lastSeen < 3 * 1440) options.push({ x: o.x, y: o.y, why: 'onde viu por último' })
  if (o.sleepX !== undefined && o.sleepY !== undefined) options.push({ x: o.sleepX, y: o.sleepY, why: 'onde o viu dormir' })
  for (const c of options) if (!searched(c.x, c.y) && Math.hypot(c.x - e.x, c.y - e.y) > 2) return c
  // Já olhou nos lugares conhecidos: rodeia a última posição, cada vez num ponto diferente.
  const base = options[0] ?? { x: o.x, y: o.y }
  for (let k = 0; k < 6; k++) {
    const ang = (Math.floor(tick / 90) + k) * 2.4
    const x = Math.round(base.x + Math.cos(ang) * 14)
    const y = Math.round(base.y + Math.sin(ang) * 14)
    if (!inBounds(x, y) || !isSeen(m.seen, idx(x, y)) || isWater(t.biome[idx(x, y)]!) || searched(x, y)) continue
    return { x, y, why: 'procura em volta' }
  }
  return null
}

/** Escolhe o que apontar: algo à vista que a mente conhece. */
function chooseTopic(m: Mind, ctx: SocialContext, otherId: string): { key: string; x: number; y: number } | null {
  const { e, p, rng } = ctx
  const options: { key: string; x: number; y: number; w: number }[] = []
  let nearestPlant: (typeof p.plants)[number] | null = null
  for (const pl of p.plants) {
    if (pl.distance > 6) continue
    const k = `look:${lookKey(pl.features)}`
    if (!m.beliefs[k]) continue
    if (!nearestPlant || pl.distance < nearestPlant.distance) nearestPlant = pl
  }
  if (nearestPlant) options.push({ key: `look:${lookKey(nearestPlant.features)}`, x: nearestPlant.x, y: nearestPlant.y, w: 1 })
  if (p.water.length && m.beliefs.water) {
    const [x, y] = p.water[0]!
    options.push({ key: 'water', x, y, w: 0.7 })
  }
  for (const a of p.agents) {
    if (a.kind === 'animal' && m.creatures[a.look]) {
      options.push({ key: a.look, x: a.x, y: a.y, w: 0.4 + (m.creatures[a.look]!.danger ?? 0) })
      break
    }
  }
  options.push({ key: `self:${e.id}`, x: e.x, y: e.y, w: 0.35 })
  // O outro também pode ser apontado (dar nome a quem está à frente).
  const other = p.agents.find((a) => a.id === otherId)
  if (other) options.push({ key: `self:${otherId}`, x: other.x, y: other.y, w: 0.25 })
  const total = options.reduce((s, o) => s + o.w, 0)
  let r = rng.next() * total
  for (const o of options) {
    r -= o.w
    if (r <= 0) return o
  }
  return options[0] ?? null
}

/** Um ponto alcançável longe da ameaça. */
function fleePoint(t: Terrain, x: number, y: number, fx: number, fy: number, dist: number, facing: number): [number, number] | null {
  let dx = x - fx
  let dy = y - fy
  const len = Math.hypot(dx, dy)
  if (len < 0.5) {
    // Ameaça em cima: foge para trás de onde está olhando.
    dx = -Math.cos(facing)
    dy = -Math.sin(facing)
  } else {
    dx /= len
    dy /= len
  }
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const vx = dx * c - dy * s
    const vy = dx * s + dy * c
    const tx = Math.round(x + vx * dist)
    const ty = Math.round(y + vy * dist)
    if (inBounds(tx, ty) && !isWater(t.biome[idx(tx, ty)]!)) return [tx, ty]
  }
  return null
}
