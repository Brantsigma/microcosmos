import { TICKS_PER_DAY } from '../core/clock.ts'
import type { Engine } from '../core/simulation.ts'
import type { DeepReadonly } from '../core/state.ts'
import { appraise, neutralEmotions } from '../emotions/appraisal.ts'
import type { Entity, Traits } from '../entities/types.ts'
import { consolidate, decayEpisodes, remember } from '../memory/episodic.ts'
import { SPECIES } from '../world/plants.ts'
import { Biome, getTerrain } from '../world/terrain.ts'
import { blameSickness, forgetOldIntake, learnFromEating, learnWater, lookKey, predict } from './beliefs.ts'
import { initialCapacities, memoryCapacity, practice } from './capacities.ts'
import { blockOf, decide } from './decide.ts'
import { emptySeen, markCircle } from './seen.ts'
import type { CapacityName, Mind } from './types.ts'
import { learnFromAttack, socialPerception, type SocialMindContext } from './social-mind.ts'
import { ANIMALS } from '../world/fauna.ts'
import { creatureLook } from '../entities/perception.ts'

/** Rótulo do observador para uma aparência (só para a crônica; a mente não usa). */
const LABEL_BY_LOOK = new Map<string, string>([
  ...Object.values(SPECIES).map((s) => [lookKey(s.features), s.observerLabel] as [string, string]),
  ...Object.values(ANIMALS).map((a) => [creatureLook(a.features), a.observerLabel] as [string, string])
])
/** Toxicidade real por aparência (só para a legenda do observador na crônica). */
const TOXICITY_BY_LOOK = new Map<string, number>(Object.values(SPECIES).map((s) => [lookKey(s.features), s.hidden.toxicity]))
/** "a", "a e b", "a, b e c" */
const listPt = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`)
export const labelOf = (look: string): string => LABEL_BY_LOOK.get(look.replace(/^look:/, '')) ?? (look === 'water' ? 'água' : look)

export function newMind(id: string, traits: Traits): Mind {
  return {
    id,
    seen: emptySeen(),
    places: {},
    waterSpots: [],
    beliefs: {},
    inspected: [],
    recentIntake: [],
    episodes: [],
    emotions: neutralEmotions(),
    goal: null,
    intention: { action: 'idle' },
    capacities: initialCapacities(traits),
    placeValue: {},
    home: null,
    nightWarmth: {},
    firsts: {},
    stats: { cellsSeen: 0, eats: 0, toxicEats: 0, drinks: 0, sickEpisodes: 0, plans: 0, plansArrived: 0, blocked: 0, retrievals: 0, retrievalHits: 0, discoveries: 0, nightsAtHome: 0 },
    history: [],
    goalTicks: {},
    lastNausea: 0,
    exploreGain: 0,
    retrieval: null,
    activePlan: null,
    creatures: {},
    others: {},
    socialNeed: 0.5,
    lastGesture: -1e9,
    observedIntake: [],
    restless: 0,
    lastCall: -1e9
  }
}

const CAPACITY_LABEL: Record<CapacityName, string> = {
  exploration: 'exploração',
  memory: 'memória',
  planning: 'planejamento',
  socialLearning: 'aprendizagem social',
  communication: 'comunicação'
}

/**
 * COGNITIVE ENGINE: percepção → avaliação emocional → memória → crenças →
 * decisão. Roda entre a fase de corpo/percepção e a fase de ações do ENTITY.
 */
export const cognitiveEngine: Engine<'minds'> = {
  name: 'cognition',
  owner: 'COGNITIVE',
  owns: ['minds'],
  update({ tick, time, read, own, emit, rng }) {
    const t = getTerrain(read.meta.seed)
    const names: Record<string, string> = {}
    for (const x of Object.values(read.entities.byId)) names[x.id] = x.name
    for (const e of Object.values(read.entities.byId)) {
      const m = own.minds.byId[e.id]
      if (!m || !e.alive || !e.percepts) continue
      const p = e.percepts
      const name = e.name
      const lr = 0.25 + 0.5 * e.traits.learning
      const memCap = memoryCapacity(m)
      const first = (key: string, summary: string, relevance: number, data: Record<string, unknown> = {}) => {
        if (m.firsts[key] !== undefined) return false
        m.firsts[key] = tick
        emit({ type: 'mind.first', actor: `entity:${e.id}`, relevance, summary, data: { key, ...data } })
        return true
      }
      const improve = (cap: CapacityName, reward: number) => {
        const { before, after } = practice(m, cap, reward, e.traits.learning)
        for (const mark of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
          if (before < mark && after >= mark) {
            emit({ type: 'mind.capacity', actor: `entity:${e.id}`, relevance: 0.6, summary: `${name}: ${CAPACITY_LABEL[cap]} chegou a ${mark.toFixed(1)}`, data: { capacity: cap, level: after } })
          }
        }
      }
      const valueAt = (x: number, y: number, v: number) => {
        if (x < 0 || y < 0 || x >= 128 || y >= 128) return
        const b = blockOf(x, y)
        m.placeValue[b] = Math.max(-12, Math.min(12, (m.placeValue[b] ?? 0) + v))
      }
      const sctx: SocialMindContext = {
        tick,
        e: e as DeepReadonly<Entity>,
        p,
        social: read.social,
        names,
        first,
        improve,
        remember: (kind, valence, arousal, note, nov, x = e.x, y = e.y) => {
          remember(m, { tick, kind, x, y, valence, arousal, note, novelty: nov }, memCap)
        },
        valueAt,
        labelOf
      }

      // 1. Mapa mental.
      const fresh = p.radius > 0 ? markCircle(m.seen, e.x, e.y, p.radius) : 0
      m.stats.cellsSeen += fresh
      m.exploreGain += fresh
      let novelty = Math.min(0.3, fresh / 200)

      // 2. Lugares, plantas e água.
      if (m.retrieval?.water) {
        // Foi buscar água num lugar lembrado, fora de vista: chegou a vê-la?
        const [wx, wy] = m.retrieval.water
        if (p.water.some(([x, y]) => Math.abs(x - wx) <= 3 && Math.abs(y - wy) <= 3)) {
          m.stats.retrievals++
          m.stats.retrievalHits++
          improve('memory', 0.5)
          m.retrieval = null
        } else if (tick - m.retrieval.tick > 240) m.retrieval = null
      } else if (m.retrieval) {
        // A lembrança estava certa? (foi buscar frutos num lugar lembrado)
        const seenNow = p.plants.find((pl) => pl.id === m.retrieval!.plantId)
        if (seenNow) {
          m.stats.retrievals++
          if (seenNow.fruits > 0) m.stats.retrievalHits++
          improve('memory', seenNow.fruits > 0 ? 0.8 : 0)
          m.retrieval = null
        } else if (tick - m.retrieval.tick > 240) m.retrieval = null
      }
      for (const pl of p.plants) {
        const look = lookKey(pl.features)
        const place = (m.places[pl.id] ??= { plantId: pl.id, x: pl.x, y: pl.y, look, fruits: pl.fruits, seenTick: tick, visits: 0 })
        place.fruits = pl.fruits
        place.seenTick = tick
        if (first(`sight:${look}`, `${name} vê pela primeira vez: ${labelOf(look)}`, 0.45, { look })) {
          novelty += 0.5
          m.stats.discoveries++
          improve('exploration', 0.5)
        }
      }
      for (const [x, y] of p.water) {
        if (!m.waterSpots.some(([wx, wy]) => Math.abs(wx - x) < 4 && Math.abs(wy - y) < 4)) {
          m.waterSpots.push([x, y, tick])
          if (m.waterSpots.length > 16) m.waterSpots.shift()
        }
      }
      if (p.water.length && first('sight:water', `${name} vê água pela primeira vez`, 0.55)) {
        novelty += 0.5
        improve('exploration', 0.5)
      }

      // Um plano deu certo quando o corpo chega perto do alvo planejado
      // (para comer ou beber basta ficar ao lado, não em cima).
      if (m.activePlan && Math.max(Math.abs(e.x - m.activePlan.x), Math.abs(e.y - m.activePlan.y)) <= 1) {
        m.stats.plansArrived++
        if (m.activePlan.length >= 6) improve('planning', Math.min(1, m.activePlan.length / 30))
        m.activePlan = null
      }

      // 3. Resultados das ações do tick anterior.
      let relief = 0
      let predictionError = 0
      for (const o of e.outcomes) {
        if (o.kind === 'attacked') {
          learnFromAttack(m, o, sctx)
          predictionError += 1
        } else if (o.kind === 'ate') {
          const look = lookKey(o.features)
          const pred = predict(m, o.features)
          const learnedByWatching = m.beliefs[`look:${look}`]?.source === 'observation'
          const nutrition = o.satiety
          const hydration = o.quench
          learnFromEating(m, o.features, tick, nutrition, hydration, lr)
          m.stats.eats++
          if (SPECIES[o.species].hidden.toxicity > 0) m.stats.toxicEats++ // métrica do observador
          relief += (o.hungerBefore - o.hungerAfter) * 4 * o.hungerBefore
          predictionError += Math.min(1, Math.abs(pred.nutrition - nutrition) * 6)
          valueAt(e.x, e.y, nutrition * 3)
          if (first(`ate:${look}`, `${name} prova pela primeira vez: ${labelOf(look)}`, 0.75, { look, nutrition })) {
            remember(m, { tick, kind: 'first-taste', x: e.x, y: e.y, valence: nutrition > 0.03 ? 0.5 : 0, arousal: 0.5, note: `provou ${labelOf(look)}`, novelty: 1 }, memCap)
          }
          m.places[o.plantId] && (m.places[o.plantId]!.visits++)
          const suspicion = m.beliefs[`look:${look}`]?.sickness ?? 0
          if (m.firsts[`suspect:look:${look}`] !== undefined && suspicion < 0.15) {
            first(`trust:${look}`, `${name} volta a comer ${labelOf(look)} sem medo`, 0.6, { look })
          }
          if (learnedByWatching && nutrition > 0.02 && SPECIES[o.species].hidden.toxicity < 0.1) {
            // Comeu algo que só conhecia por ter visto o outro comer, e deu certo.
            improve('socialLearning', 1)
            const teacher = Object.keys(m.others).map((id) => names[id]).filter(Boolean).join(' e ') || 'outro'
            first('imitation', `Primeira imitação bem-sucedida: ${name} come ${labelOf(look)} depois de ver ${teacher} comer`, 1, { look })
          }
        } else if (o.kind === 'ate-nothing') {
          const place = m.places[o.plantId]
          if (place) place.fruits = 0
          predictionError += 0.3
        } else if (o.kind === 'drank') {
          const hydration = o.thirstBefore - o.thirstAfter
          learnWater(m, tick, hydration, lr)
          m.stats.drinks++
          relief += hydration * 3 * o.thirstBefore
          valueAt(o.x, o.y, hydration * 2)
          if (first('drink', `${name} descobre que a água mata a sede`, 0.9)) {
            remember(m, { tick, kind: 'discovery', x: o.x, y: o.y, valence: 0.8, arousal: 0.6, note: 'a água mata a sede', novelty: 1 }, memCap)
            predictionError += 0.6
          }
        } else if (o.kind === 'blocked') {
          m.stats.blocked++
          improve('planning', 0)
        } else if (o.kind === 'woke') {
          // Só uma noite (ou um cochilo) de verdade conta para o lugar.
          const slept = m.goal?.kind === 'sleep' ? tick - m.goal.since : 0
          if (slept >= 60) {
            const atHome = m.home !== null && blockOf(e.x, e.y) === m.home
            if (atHome) m.stats.nightsAtHome++
            valueAt(e.x, e.y, e.body.cold < 0.3 ? 0.4 : -0.3)
          }
          if (p.dark && e.body.cold > 0.8) {
            first('cold-wake', `${name} acorda de frio no meio da noite`, 0.6)
            remember(m, { tick, kind: 'cold-night', x: e.x, y: e.y, valence: -0.5, arousal: 0.5, note: 'acordou de frio', novelty: 0.5 }, memCap)
          }
        }
      }

      // 3b. Os outros e as criaturas.
      const sa = socialPerception(m, sctx)
      novelty += sa.novelty
      predictionError += sa.surprise

      // 4. Mal-estar: aversão aprendida.
      const nausea = p.feel.nausea
      if (nausea - m.lastNausea > 0.03) {
        const blamed = blameSickness(m, tick, Math.min(1, nausea * 1.2 + 0.2))
        if (blamed.length) {
          m.stats.sickEpisodes++
          valueAt(e.x, e.y, -1.5)
          const what = listPt(blamed.map(labelOf))
          remember(m, { tick, kind: 'sickness', x: e.x, y: e.y, valence: -0.9, arousal: 0.8, note: `passou mal depois de comer ${what}`, novelty: 0.8 }, memCap)
          // A crônica registra todo mal-estar; a primeira suspeita de cada coisa pesa mais.
          for (const k of blamed) if ((m.beliefs[k]?.sickness ?? 0) > 0.3) m.firsts[`suspect:${k}`] ??= tick
          const newSuspect = blamed.filter((k) => m.firsts[`sick:${k}`] === undefined)
          for (const k of newSuspect) m.firsts[`sick:${k}`] = tick
          const toxic = blamed.filter((k) => (TOXICITY_BY_LOOK.get(k.replace(/^look:/, '')) ?? 0) > 0)
          const caption =
            toxic.length === blamed.length ? '' : toxic.length ? ` (legenda do observador: só ${listPt(toxic.map(labelOf))} faz mal)` : ' (legenda do observador: nada disso é tóxico)'
          emit({
            type: 'mind.sickness',
            actor: `entity:${e.id}`,
            relevance: newSuspect.length ? 0.9 : 0.55,
            summary: `${name} passa mal ${newSuspect.length ? 'depois de comer' : 'de novo, depois de comer'} ${what}${caption}`,
            data: { blamed, toxic }
          })
        }
      }
      m.lastNausea = nausea
      forgetOldIntake(m, tick)

      // 5. Calor noturno por bioma (para aprender abrigo).
      if (p.dark && (e.asleep || e.action.action === 'rest') && (p.biome === Biome.Forest || p.biome === Biome.Grass)) {
        const w = (m.nightWarmth[p.biome] ??= { n: 0, temp: p.feltTemperature })
        w.n++
        w.temp += (p.feltTemperature - w.temp) / Math.min(w.n, 200)
      }

      // 6. Emoções.
      const needPressure = Math.max(p.feel.hunger ** 2, p.feel.thirst ** 2, p.feel.cold, p.feel.tiredness ** 3)
      appraise(m.emotions, {
        needPressure,
        pain: p.feel.pain,
        nausea,
        novelty: Math.min(1, novelty),
        relief: Math.min(1, relief),
        predictionError: Math.min(1, predictionError),
        threat: Math.min(1, Math.max(nausea * 0.5, e.body.health < 0.4 ? 0.6 : 0) + sa.threat),
        loss: Math.min(1, sa.distress),
        dark: p.dark,
        stability: 0.5
      })
      // 6b. Inquietação: ninguém fica parado por muito tempo sem motivo.
      if (e.asleep) m.restless = Math.max(0, m.restless - 1 / 600)
      else {
        const act = e.action.action
        if (act === 'move') m.restless = Math.max(0, m.restless - 1 / 60)
        else if (!p.dark && act !== 'eat' && act !== 'drink' && act !== 'gesture' && act !== 'vocalize') {
          const resting = act === 'rest' ? 0.3 : 1
          m.restless = Math.min(1, m.restless + ((0.4 + 0.6 * e.traits.curiosity) / 200) * resting * (1 - needPressure * 0.5))
        }
        m.restless = Math.max(0, m.restless - Math.min(0.3, novelty * 0.3))
      }

      if (e.body.health < 0.3) first('near-death', `${name} está com a saúde muito baixa (${(e.body.health * 100).toFixed(0)}%)`, 0.9)

      // 7. Memória: decaimento e consolidação no sono.
      if (time.minute === 0) {
        decayEpisodes(m)
        if (e.asleep) {
          const merged = consolidate(m, tick)
          if (merged > 0) improve('memory', Math.min(1, merged / 10))
        }
      }

      // 8. Lar: um lugar que ficou associado a boas experiências (e que pode deixar de ser).
      if (m.home !== null && (m.placeValue[m.home] ?? 0) < -0.5) {
        m.home = null
        emit({ type: 'mind.home_lost', actor: `entity:${e.id}`, relevance: 0.8, summary: `${name} deixa de dormir no lugar de sempre`, data: {} })
      }
      if (e.asleep && m.home === null) {
        let best = -1
        let bestV = 2.5
        for (const [b, v] of Object.entries(m.placeValue)) {
          if (v > bestV) {
            bestV = v
            best = Number(b)
          }
        }
        if (best >= 0 && blockOf(e.x, e.y) === best) {
          m.home = best
          if (!first('home', `${name} passa a dormir sempre no mesmo lugar`, 0.8, { block: best })) {
            emit({ type: 'mind.home', actor: `entity:${e.id}`, relevance: 0.6, summary: `${name} escolhe um novo lugar para dormir`, data: { block: best } })
          }
        }
      }

      // 9. Registro diário.
      if (tick > 0 && tick % TICKS_PER_DAY === 18 * 60) {
        m.history.push({
          day: time.day - 1,
          health: e.body.health,
          cellsSeen: m.stats.cellsSeen,
          eats: m.stats.eats,
          toxicEats: m.stats.toxicEats,
          drinks: m.stats.drinks,
          beliefs: Object.keys(m.beliefs).length,
          episodes: m.episodes.length,
          capacities: {
            exploration: m.capacities.exploration.level,
            memory: m.capacities.memory.level,
            planning: m.capacities.planning.level,
            socialLearning: m.capacities.socialLearning.level,
            communication: m.capacities.communication.level
          },
          goals: { ...m.goalTicks }
        })
        if (m.history.length > 400) m.history.shift()
        m.goalTicks = {}
      }

      // 10. Decisão.
      if (e.asleep) {
        m.goal = { kind: 'sleep', since: m.goal?.kind === 'sleep' ? m.goal.since : tick, utility: 1, reasons: [['dormindo', 1]] }
        m.intention = { action: 'sleep' }
      } else if (e.busy <= 0) {
        first('awake', `${name} abre os olhos pela primeira vez`, 0.7)
        const previous = m.goal
        // Procurou onde esperava encontrar o outro e não encontrou.
        if (previous?.kind === 'seek' && previous.targetEntity && previous.x !== undefined && previous.y !== undefined) {
          const o = m.others[previous.targetEntity]
          if (o && Math.max(Math.abs(e.x - previous.x), Math.abs(e.y - previous.y)) <= 2 && !p.agents.some((a) => a.id === o.id)) {
            o.searchedTick = tick
            o.searchedX = previous.x
            o.searchedY = previous.y
            if (o.heardTick !== undefined && Math.abs(previous.x - (o.heardX ?? -99)) <= 2 && Math.abs(previous.y - (o.heardY ?? -99)) <= 2) o.heardTick = undefined
          }
        }
        const d = decide(m, {
          tick,
          e: e as DeepReadonly<Entity>,
          p,
          t,
          rng: rng(`${e.id}:decision`),
          relations: read.social.relations[e.id] ?? {},
          onRefuse: (look) => {
            if (first(`refuse:${look}`, `${name} evita ${labelOf(look)}, mesmo com fome`, 0.8, { look })) {
              remember(m, { tick, kind: 'avoidance', x: e.x, y: e.y, valence: -0.3, arousal: 0.4, note: `evitou ${labelOf(look)}`, novelty: 0.6 }, memCap)
            }
          }
        })
        if (previous?.kind === 'explore' && (d.goal.kind !== 'explore' || d.goal.x !== previous.x || d.goal.y !== previous.y)) {
          improve('exploration', Math.min(1, m.exploreGain / 120))
          m.exploreGain = 0
        }
        if (d.planned) {
          m.stats.plans++
          if (d.intention.x !== undefined && d.intention.y !== undefined) {
            m.activePlan = { x: d.intention.x, y: d.intention.y, length: d.planLength, complete: d.planComplete }
          }
        }
        const fromMemory = d.goal.kind === 'eat' && d.goal.reasons.some(([r]) => r.startsWith('lembrança'))
        if (fromMemory && d.goal.plantId !== undefined && m.retrieval?.plantId !== d.goal.plantId) {
          m.retrieval = { plantId: d.goal.plantId, tick }
        }
        if (d.goal.kind === 'drink' && d.goal.x !== undefined && d.goal.y !== undefined && !m.retrieval?.water) {
          const gx = d.goal.x
          const gy = d.goal.y
          const visible = p.water.some(([x, y]) => Math.abs(x - gx) <= 3 && Math.abs(y - gy) <= 3)
          if (!visible) m.retrieval = { plantId: -1, tick, water: [gx, gy] }
        }
        if (d.goal.kind === 'investigate' && d.intention.action === 'look') {
          const pl = p.plants.find((x) => x.id === d.goal.plantId)
          if (pl) {
            const look = lookKey(pl.features)
            if (!m.inspected.includes(look)) m.inspected.push(look)
            m.emotions.interest = Math.min(1, m.emotions.interest + 0.15)
          }
        }
        if (d.goal.kind === 'sleep' && previous?.kind !== 'sleep') first('sleep', `${name} dorme pela primeira vez`, 0.6)
        if (d.intention.action === 'vocalize' && d.intention.signal?.startsWith('call:')) m.lastCall = tick
        if (d.goal.kind === 'seek' && previous?.kind !== 'seek') {
          first('seek', `${name} sai à procura de ${names[d.goal.targetEntity ?? ''] ?? 'alguém'}`, 0.75)
        }
        if (d.goal.kind === 'communicate') {
          m.lastGesture = tick
          m.socialNeed = Math.max(0, m.socialNeed - 0.04)
        }
        if (d.goal.kind === 'avoid' && previous?.kind !== 'avoid' && d.goal.targetEntity?.startsWith('animal:')) {
          first('avoid-creature', `${name} recua diante de um animal grande`, 0.7)
        }
        m.goal = d.goal
        m.intention = d.intention
      }
      if (m.goal) m.goalTicks[m.goal.kind] = (m.goalTicks[m.goal.kind] ?? 0) + 1
      if (p.raining) first('rain', `${name} sente chuva pela primeira vez`, 0.4)
    }
  }
}
