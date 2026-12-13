import type { DeepReadonly } from '../core/state.ts'
import type { Entity, Outcome, Percepts } from '../entities/types.ts'
import type { SocialSection } from '../social/types.ts'
import type { CapacityName, Mind } from './types.ts'

/**
 * Parte social e de perigo da cognição: o que se aprende sobre criaturas e
 * sobre o outro, inclusive OBSERVANDO o outro (aprendizagem social).
 * Tudo entra pela percepção; nada é dado pronto.
 */

export interface SocialMindContext {
  tick: number
  e: DeepReadonly<Entity>
  p: DeepReadonly<Percepts>
  social: DeepReadonly<SocialSection>
  names: Record<string, string>
  first: (key: string, summary: string, relevance: number, data?: Record<string, unknown>) => boolean
  improve: (cap: CapacityName, reward: number) => void
  remember: (kind: string, valence: number, arousal: number, note: string, novelty: number, x?: number, y?: number) => void
  valueAt: (x: number, y: number, v: number) => void
  labelOf: (key: string) => string
}

export interface SocialAppraisal {
  novelty: number
  threat: number
  surprise: number
  /** Sofrimento por ver alguém próximo imóvel. */
  distress: number
}

const INFER: Record<string, string> = {
  eat: 'parece com fome',
  drink: 'parece com sede',
  sleep: 'está dormindo',
  rest: 'parece sem energia',
  move: 'está indo a algum lugar',
  look: 'está observando algo',
  gesture: 'está apontando',
  vocalize: 'está emitindo sons',
  idle: 'parado'
}

function weightOf(m: Mind, ctx: SocialMindContext, who: string): number {
  const trust = ctx.social.relations[ctx.e.id]?.[who]?.trust ?? 0.3
  return (0.3 + 0.7 * m.capacities.socialLearning.level) * (0.5 + 0.5 * trust)
}

/** Ver o outro comer: aquilo provavelmente é comida. */
function learnFoodByObservation(m: Mind, look: string, tick: number, w: number): boolean {
  const key = `look:${look}`
  const b = m.beliefs[key]
  if (b && b.source === 'experience') return false
  const nb = (m.beliefs[key] ??= { n: 0, nutrition: 0, hydration: 0, sickness: 0, lastTick: tick, source: 'observation' })
  const rate = Math.min(1, w * 0.5)
  nb.nutrition += (0.05 - nb.nutrition) * rate
  nb.n = Math.max(nb.n, 1)
  nb.lastTick = tick
  return !b
}

/** Ver o outro passar mal logo depois de comer algo. */
function learnSicknessByObservation(m: Mind, look: string, tick: number, w: number): void {
  const key = `look:${look}`
  const b = (m.beliefs[key] ??= { n: 1, nutrition: 0.02, hydration: 0, sickness: 0, lastTick: tick, source: 'observation' })
  const target = Math.min(1, 0.75 * w + 0.15)
  if (target > b.sickness) b.sickness += (target - b.sickness) * 0.8
  b.lastTick = tick
}

function learnDanger(m: Mind, look: string, tick: number, target: number, rate: number, source: 'experience' | 'observation'): void {
  const c = (m.creatures[look] ??= { n: 0, danger: 0, lastTick: tick, source })
  if (target > c.danger) c.danger += (target - c.danger) * rate
  c.n++
  c.lastTick = tick
  if (source === 'experience') c.source = 'experience'
}

export function socialPerception(m: Mind, ctx: SocialMindContext): SocialAppraisal {
  const { tick, e, p, first, improve, remember } = ctx
  const out: SocialAppraisal = { novelty: 0, threat: 0, surprise: 0, distress: 0 }
  const name = e.name

  // Companhia: a vontade cai com convivência e cresce na solidão.
  const company = p.agents.some((a) => a.kind === 'humanoid' && a.alive && !a.asleep && a.distance <= 6)
  m.socialNeed = company ? Math.max(0, m.socialNeed - 0.0025) : Math.min(1, m.socialNeed + 1 / 2160)

  for (const a of p.agents) {
    if (a.kind === 'animal') {
      const known = m.creatures[a.look]
      if (!known) {
        m.creatures[a.look] = { n: 0, danger: 0, lastTick: tick, source: 'experience' }
        if (first(`sight:${a.look}`, `${name} vê pela primeira vez: ${ctx.labelOf(a.look)}`, 0.5, { look: a.look })) {
          out.novelty += 0.6
          remember('creature', 0.1, 0.5, `viu ${ctx.labelOf(a.look)}`, 0.8, a.x, a.y)
        }
      } else {
        known.lastTick = tick
        known.n++
        known.lastX = a.x
        known.lastY = a.y
        // Onde se vê algo perigoso fica marcado como lugar ruim.
        if (known.danger > 0.3) ctx.valueAt(a.x, a.y, -0.02 * known.danger)
        // Ver de novo algo que já feriu: a lembrança do perigo volta como medo.
        out.threat += known.danger * Math.max(0, 1 - a.distance / 15)
      }
      // Sobressalto inato: um animal grande rosnando bem perto.
      if (a.signal === 'growl' && a.targetEntity === e.id) {
        out.surprise += 0.5
        out.threat += 0.5
        // Um som forte e súbito, de perto, já é aversivo: associa um pouco de perigo.
        learnDanger(m, a.look, tick, 0.35, 0.25, 'experience')
      }
      // Ver o outro ser atacado.
      if (a.action === 'attack' && a.targetEntity && a.targetEntity !== e.id) {
        const w = weightOf(m, ctx, a.targetEntity)
        learnDanger(m, a.look, tick, 0.4 + 0.4 * w, 0.7, 'observation')
        out.threat += 0.4
        if (first(`saw-attack:${a.look}`, `${name} vê um ataque de ${ctx.labelOf(a.look)} contra ${ctx.names[a.targetEntity] ?? 'outro'}`, 0.85)) {
          improve('socialLearning', 0.6)
          remember('saw-attack', -0.6, 0.8, `viu um ataque de ${ctx.labelOf(a.look)}`, 0.8, a.x, a.y)
        }
      }
      continue
    }

    // Outro habitante.
    const isNew = !m.others[a.id]
    const o = (m.others[a.id] ??= { id: a.id, firstSeen: tick, lastSeen: tick, x: a.x, y: a.y, action: a.action, inferred: '', sightings: 0, stillSince: null })
    o.lastSeen = tick
    o.x = a.x
    o.y = a.y
    o.sightings++
    o.action = a.action
    o.inferred = !a.alive ? 'não se move' : a.asleep ? 'está dormindo' : a.looksSick ? 'parece passar mal' : a.looksHurt ? 'tem um ferimento visível' : (INFER[a.action] ?? '')
    const otherName = ctx.names[a.id] ?? a.id
    if (isNew) {
      out.novelty += 0.9
      out.surprise += 0.6
      first(`sight:agent:${a.id}`, `${name} vê ${otherName} pela primeira vez, a ${Math.round(a.distance * 8)} m`, 1, { other: a.id, distance: a.distance })
      remember('other', 0.3, 0.8, `viu ${otherName} pela primeira vez`, 1, a.x, a.y)
    }

    if (!a.alive) {
      o.stillSince ??= tick
      const familiar = ctx.social.relations[e.id]?.[a.id]?.familiarity ?? 0
      out.distress += 0.2 + familiar * 0.6
      if (a.distance <= 3 && first(`still:${a.id}`, `${name} encontra ${otherName} imóvel`, 1, { other: a.id })) {
        remember('still', -0.8, 0.7, `${otherName} não se move mais`, 1, a.x, a.y)
      }
      continue
    }
    o.stillSince = null
    if (a.asleep) {
      o.sleepX = a.x
      o.sleepY = a.y
    }
    o.heardTick = undefined

    // Aprender observando: o que o outro come.
    if (a.action === 'eat' && a.plantId !== undefined) {
      const pl = p.plants.find((x) => x.id === a.plantId)
      if (pl) {
        const look = `${pl.features.color}|${pl.features.pattern}|${pl.features.shape}|${pl.features.size}|${pl.features.form}`
        m.observedIntake.push({ tick, who: a.id, look })
        if (learnFoodByObservation(m, look, tick, weightOf(m, ctx, a.id))) {
          first(`obs-eat:${look}`, `${name} vê ${otherName} comer ${ctx.labelOf(`look:${look}`)} e passa a considerar aquilo comida`, 0.7, { look })
        }
      }
    }
    // O outro passou mal: culpa o que viu ele comer.
    if (a.looksSick) {
      const recent = m.observedIntake.filter((x) => x.who === a.id && tick - x.tick <= 240)
      for (const r of recent) learnSicknessByObservation(m, r.look, tick, weightOf(m, ctx, a.id))
      if (recent.length && first(`obs-sick:${a.id}:${recent.at(-1)!.look}`, `${name} vê ${otherName} passar mal depois de comer ${ctx.labelOf(`look:${recent.at(-1)!.look}`)}`, 0.8)) {
        improve('socialLearning', 0.8)
        remember('saw-sick', -0.4, 0.5, `viu ${otherName} passar mal`, 0.7, a.x, a.y)
      }
    }
    // Alarme do outro: contágio de medo e, se a criatura está à vista, cautela.
    if (a.signal?.startsWith('alarm:')) {
      const look = a.signal.slice(6)
      const trust = ctx.social.relations[e.id]?.[a.id]?.trust ?? 0.3
      out.threat += 0.3 * (0.5 + trust)
      if (p.agents.some((x) => x.kind === 'animal' && x.look === look)) learnDanger(m, look, tick, 0.35 * weightOf(m, ctx, a.id) + 0.1, 0.5, 'observation')
    }
  }
  m.observedIntake = m.observedIntake.filter((x) => tick - x.tick <= 240)

  // Comunicação: trocas do tick anterior registradas pelo SOCIAL ENGINE.
  for (const u of ctx.social.log) {
    if (u.tick !== tick - 1) continue
    if (u.gesture === 'call') {
      // Um chamado ouvido de longe: dá a direção de quem chama.
      if (u.hearer !== e.id || u.x === undefined || u.y === undefined) continue
      const o = m.others[u.speaker]
      if (!o || p.agents.some((a) => a.id === u.speaker)) continue
      o.heardTick = tick
      o.heardX = u.x
      o.heardY = u.y
      o.heardName = u.success
      out.novelty += 0.2
      const who = ctx.names[u.speaker] ?? 'outro'
      first(`heard-call:${u.speaker}`, `${name} ouve ${who} chamar ao longe`, 0.65, { word: u.word })
      if (u.success) {
        improve('communication', 0.8)
        if (first(`own-name`, `${name} reconhece o próprio nome quando ${who} chama “${u.word}” (legenda do observador)`, 1, { word: u.word })) {
          remember('own-name', 0.6, 0.7, `ouviu ${who} chamar seu nome`, 1, u.x, u.y)
        }
      }
      continue
    }
    if (u.speaker === e.id) {
      if (u.success) improve('communication', 1)
    } else if (u.hearer === e.id && u.attended) {
      improve('communication', u.success ? 0.7 : 0.15)
    }
  }
  return out
}

/** Ferido por um animal: aprendizagem de uma tentativa, como na aversão a comida. */
export function learnFromAttack(m: Mind, o: Extract<Outcome, { kind: 'attacked' }>, ctx: SocialMindContext): void {
  learnDanger(m, o.look, ctx.tick, 0.95, 0.9, 'experience')
  // A área inteira em volta do ataque passa a ser associada a dor.
  for (let dy = -8; dy <= 8; dy += 8) for (let dx = -8; dx <= 8; dx += 8) ctx.valueAt(o.x + dx, o.y + dy, dx === 0 && dy === 0 ? -4 : -2)
  const c = m.creatures[o.look]
  if (c) {
    c.lastX = o.x
    c.lastY = o.y
  }
  ctx.remember('attacked', -1, 1, `foi ferido por ${ctx.labelOf(o.look)}`, 1, o.x, o.y)
  ctx.first(`attacked:${o.look}`, `${ctx.e.name} sofre um ferimento: ataque de ${ctx.labelOf(o.look)}`, 1, { look: o.look, damage: o.damage })
}
