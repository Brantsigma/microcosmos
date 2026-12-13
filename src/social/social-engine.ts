import type { Engine } from '../core/simulation.ts'
import type { DeepReadonly } from '../core/state.ts'
import type { Rng } from '../core/rng.ts'
import type { Entity } from '../entities/types.ts'
import { lookKey } from '../cognition/beliefs.ts'
import { labelOf } from '../cognition/cognitive-engine.ts'
import type { Relation, SocialSection, Utterance } from './types.ts'

/**
 * SOCIAL ENGINE (ARCHITECTURE §4.4).
 *
 * 1. Relações por par, a partir do que cada um percebe e sente perto do outro.
 * 2. Jogo de nomeação (protolinguagem): um aponta algo e emite um som; se o
 *    outro presta atenção e vê a mesma coisa, associa o som àquilo. Se os dois
 *    já associam o mesmo som à mesma coisa, a troca deu certo e a associação
 *    se fortalece. Nenhuma palavra humana existe aqui dentro: os sons são
 *    combinações de sílabas que o próprio universo sorteia.
 * 3. Marcos do encontro na crônica.
 */

/** Sons que o corpo consegue produzir (inventário fonético comum aos dois). */
const CONSONANTS = ['k', 't', 'm', 'b', 'r', 'n', 'l', 'p', 's', 'v', 'g', 'd']
const VOWELS = ['a', 'e', 'i', 'o', 'u']

function inventWord(rng: Rng, taken: Record<string, unknown>): string {
  for (let i = 0; i < 50; i++) {
    const syl = () => CONSONANTS[rng.int(0, CONSONANTS.length)]! + VOWELS[rng.int(0, VOWELS.length)]!
    const w = `${syl()}-${syl()}`
    if (!taken[w]) return w
  }
  return `${CONSONANTS[rng.int(0, CONSONANTS.length)]}a-${rng.int(0, 999)}`
}

const clampAff = (v: number) => Math.max(-1, Math.min(1, v))

const newRelation = (tick: number): Relation => ({ firstSeen: tick, lastNear: tick, familiarity: 0, trust: 0.3, affection: 0, encounters: 1, ticksNear: 0, exchanges: 0, understood: 0 })

/** Palavra que A usa para um significado (a de associação mais forte). */
export function wordFor(lex: DeepReadonly<Record<string, Record<string, number>>> | undefined, meaning: string): string | null {
  if (!lex) return null
  let best: string | null = null
  let bestS = 0
  for (const [w, meanings] of Object.entries(lex)) {
    const s = meanings[meaning] ?? 0
    if (s > bestS) {
      bestS = s
      best = w
    }
  }
  return best
}

/** O que A entende por uma palavra (significado mais forte). */
export function meaningOf(lex: DeepReadonly<Record<string, Record<string, number>>> | undefined, word: string): string | null {
  const meanings = lex?.[word]
  if (!meanings) return null
  let best: string | null = null
  let bestS = 0
  for (const [k, s] of Object.entries(meanings)) {
    if (s > bestS) {
      bestS = s
      best = k
    }
  }
  return best
}

/** Palavras que os dois usam com o mesmo significado (medido, não declarado). */
export function sharedWords(social: DeepReadonly<SocialSection>, a: string, b: string): { word: string; meaning: string }[] {
  const la = social.lexicons[a]
  const lb = social.lexicons[b]
  if (!la || !lb) return []
  const out: { word: string; meaning: string }[] = []
  for (const w of Object.keys(la)) {
    const ma = meaningOf(la, w)
    if (ma && wordFor(la, ma) === w && meaningOf(lb, w) === ma && wordFor(lb, ma) === w) out.push({ word: w, meaning: ma })
  }
  return out
}

/** Legenda do observador para um significado (interpretação, não tradução). */
export function meaningLabel(meaning: string, names: Record<string, string>): string {
  if (meaning.startsWith('self:')) return names[meaning.slice(5)] ?? meaning
  if (meaning.startsWith('alarm:')) return `perigo (${labelOf(meaning.slice(6))})`
  return labelOf(meaning)
}

function canSee(e: DeepReadonly<Entity>, topic: string): boolean {
  const p = e.percepts
  if (!p) return false
  if (topic === 'water') return p.water.length > 0
  if (topic.startsWith('look:')) return p.plants.some((pl) => `look:${lookKey(pl.features)}` === topic)
  if (topic.startsWith('creature:')) return p.agents.some((a) => a.look === topic)
  if (topic.startsWith('self:')) {
    const id = topic.slice(5)
    return id === e.id || p.agents.some((a) => a.id === id)
  }
  return false
}

function strengthen(lex: Record<string, Record<string, number>>, word: string, meaning: string, by: number): void {
  const m = (lex[word] ??= {})
  m[meaning] = Math.min(1, (m[meaning] ?? 0) + by)
}

/** Inibição lateral: outras palavras para o mesmo significado e outros significados da mesma palavra perdem força. */
function inhibit(lex: Record<string, Record<string, number>>, word: string, meaning: string, by: number): void {
  for (const [w, meanings] of Object.entries(lex)) {
    for (const k of Object.keys(meanings)) {
      if ((w === word) === (k === meaning)) continue // mantém o par usado; afeta só os concorrentes
      if (w !== word && k !== meaning) continue
      meanings[k] = meanings[k]! - by
      if (meanings[k]! <= 0) delete meanings[k]
    }
    if (Object.keys(meanings).length === 0) delete lex[w]
  }
}

export const socialEngine: Engine<'social'> = {
  name: 'social',
  owner: 'SOCIAL',
  owns: ['social'],
  update({ tick, read, own, emit, rng }) {
    const s = own.social
    const people = Object.values(read.entities.byId)
    const names: Record<string, string> = {}
    for (const e of people) names[e.id] = e.name
    const first = (key: string, summary: string, relevance: number, data: Record<string, unknown> = {}) => {
      if (s.firsts[key] !== undefined) return false
      s.firsts[key] = tick
      emit({ type: 'social.first', actor: 'social', relevance, summary, data: { key, ...data } })
      return true
    }

    // 1. Relações e marcos de proximidade.
    for (const a of people) {
      if (!a.alive || !a.percepts) continue
      for (const seen of a.percepts.agents) {
        if (seen.kind !== 'humanoid') continue
        const b = read.entities.byId[seen.id]
        if (!b) continue
        const rels = (s.relations[a.id] ??= {})
        const r = (rels[b.id] ??= newRelation(tick))
        if (tick - r.lastNear > 120) r.encounters++
        r.lastNear = tick
        r.ticksNear++
        if (seen.distance <= 8 && b.alive) {
          r.familiarity += (1 - r.familiarity) * 0.0015
          // Companhia quando se queria companhia é boa; medo perto do outro, não.
          const ma = read.minds.byId[a.id]
          if (ma) r.affection = clampAff(r.affection + ma.socialNeed * 0.0006 - ma.emotions.fear * 0.0004)
        }
        // Percepção mútua: os dois se veem no mesmo tick.
        const pair = [a.id, b.id].sort().join('+')
        if (b.alive && b.percepts?.agents.some((x) => x.id === a.id)) {
          first(`mutual:${pair}`, `Primeira percepção mútua: ${a.name} e ${b.name} se veem, a ${Math.round(seen.distance * 8)} m`, 1, { a: a.id, b: b.id })
          if (seen.distance <= 2 && !a.asleep && !b.asleep) {
            first(`close:${pair}`, `Primeiro contato próximo entre ${a.name} e ${b.name}`, 1, { a: a.id, b: b.id })
          }
        }
      }
    }
    for (const a of people) {
      for (const b of people) {
        if (a.id >= b.id || !a.alive || !b.alive) continue
        if (a.asleep && b.asleep && Math.hypot(a.x - b.x, a.y - b.y) <= 4) {
          first(`sleep-near:${a.id}+${b.id}`, `${a.name} e ${b.name} dormem perto um do outro pela primeira vez`, 0.9)
        }
      }
    }

    // 2. Gestos e sons deste tick: jogo de nomeação.
    const r = rng('social')
    for (const speaker of people) {
      const act = speaker.action
      if (!speaker.alive || speaker.asleep || (act.action !== 'gesture' && act.action !== 'vocalize') || !act.signal) continue
      if (s.log.some((u) => u.speaker === speaker.id && u.tick === tick)) continue
      const alarm = act.signal.startsWith('alarm:')
      const topic = alarm ? act.signal.slice(6) : act.signal
      const lexS = (s.lexicons[speaker.id] ??= {})
      let word = wordFor(lexS, topic)
      let invented = false
      if (!word) {
        word = inventWord(r, lexS)
        strengthen(lexS, word, topic, 0.5)
        invented = true
      }
      const hearers = alarm ? people.filter((h) => h.id !== speaker.id) : act.targetEntity ? [read.entities.byId[act.targetEntity]].filter(Boolean) : []
      for (const hearer of hearers as DeepReadonly<Entity>[]) {
        if (!hearer.alive || hearer.asleep || !hearer.percepts) continue
        const perceivesSpeaker = hearer.percepts.agents.some((x) => x.id === speaker.id)
        if (!perceivesSpeaker) continue
        const trust = s.relations[hearer.id]?.[speaker.id]?.trust ?? 0.3
        const busy = hearer.action.action === 'eat' || hearer.action.action === 'drink'
        // Atenção conjunta: olha para onde o outro aponta e vê a mesma coisa.
        const attended = !busy && r.chance(0.5 + 0.4 * trust) && canSee(hearer, topic)
        const lexH = (s.lexicons[hearer.id] ??= {})
        const success = attended && meaningOf(lexH, word) === topic
        if (success) {
          strengthen(lexS, word, topic, 0.1)
          inhibit(lexS, word, topic, 0.1)
          strengthen(lexH, word, topic, 0.1)
          inhibit(lexH, word, topic, 0.1)
        } else if (attended) {
          strengthen(lexH, word, topic, 0.3)
        }
        const relSH = ((s.relations[speaker.id] ??= {})[hearer.id] ??= newRelation(tick))
        const relHS = ((s.relations[hearer.id] ??= {})[speaker.id] ??= newRelation(tick))
        relSH.exchanges++
        if (success) {
          relSH.understood++
          relSH.trust = Math.min(1, relSH.trust + 0.03)
          relHS.trust = Math.min(1, relHS.trust + 0.03)
          relSH.affection = clampAff(relSH.affection + 0.03)
          relHS.affection = clampAff(relHS.affection + 0.03)
        } else if (attended) {
          relHS.trust = Math.min(1, relHS.trust + 0.005)
          relHS.affection = clampAff(relHS.affection + 0.005)
        }
        const u: Utterance = { tick, speaker: speaker.id, hearer: hearer.id, word, topic, gesture: alarm ? 'alarm' : topic === `self:${speaker.id}` ? 'self' : 'point', attended, success, invented }
        s.log.push(u)
        const what = meaningLabel(topic, names)
        const how = alarm
          ? `${speaker.name} grita “${word}” ao ver ${what}`
          : u.gesture === 'self'
            ? `${speaker.name} toca o próprio peito e diz “${word}”`
            : `${speaker.name} aponta para ${what} e diz “${word}”`
        emit({
          type: 'social.utterance',
          actor: `entity:${speaker.id}`,
          relevance: 0.3,
          summary: `${how}${attended ? ` · ${hearer.name} ${success ? 'entende' : 'olha'}` : ''}`,
          data: { ...u }
        })
        const pair = [speaker.id, hearer.id].sort().join('+')
        if (attended) first(`answered:${pair}`, `Primeiro gesto respondido: ${hearer.name} olha para onde ${speaker.name} aponta`, 1, { word, topic })
        if (success) {
          const key = `shared:${pair}:${word}:${topic}`
          if (s.firsts[key] === undefined) {
            const isFirst = first(`shared:${pair}`, `Primeiro símbolo compartilhado entre ${speaker.name} e ${hearer.name}: “${word}” = ${what} (legenda do observador)`, 1, { word, topic })
            if (isFirst) s.firsts[key] = tick
            else first(key, `Novo símbolo compartilhado: “${word}” = ${what} (legenda do observador)`, 0.6, { word, topic })
          }
          if (topic.startsWith('self:')) {
            const named = topic.slice(5)
            first(`name:${named}`, `Os dois passam a chamar ${names[named] ?? named} de “${word}” (legenda do observador)`, 0.9, { word })
          }
        }
      }
    }
    if (s.log.length > 80) s.log.splice(0, s.log.length - 80)
  }
}
