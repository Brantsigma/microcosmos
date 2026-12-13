import type { Engine } from '../core/simulation.ts'
import type { DeepReadonly } from '../core/state.ts'
import type { Rng } from '../core/rng.ts'
import type { Entity } from '../entities/types.ts'
import { lookKey } from '../cognition/beliefs.ts'
import { labelOf } from '../cognition/cognitive-engine.ts'
import type { Relation, SocialSection, Utterance } from './types.ts'
import { TICKS_PER_DAY } from '../core/clock.ts'

/** Até onde um chamado é ouvido (células; 1 célula ≈ 8 m). */
export const HEARING_RANGE = 45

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
  update({ tick, time, read, own, emit, rng }) {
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

    // 0. Contagem do dia (para o resumo na crônica).
    const day = time.day
    if (!s.today || s.today.day !== day) {
      const base: Record<string, { traveled: number; eats: number }> = {}
      for (const e of people) base[e.id] = { traveled: e.traveled, eats: read.minds.byId[e.id]?.stats.eats ?? 0 }
      s.today = { day, together: {}, exchanges: 0, understood: 0, calls: 0, base }
    }
    const today = s.today
    for (const a of people) {
      for (const b of people) {
        if (a.id >= b.id || !a.alive || !b.alive || a.asleep || b.asleep) continue
        if (Math.hypot(a.x - b.x, a.y - b.y) <= 8) {
          const pair = `${a.id}+${b.id}`
          today.together[pair] = (today.together[pair] ?? 0) + 1
        }
      }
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
        if (b.alive) {
          const pairKey = [a.id, b.id].sort().join('+')
          const last = s.together[pairKey]
          if (last !== undefined && tick - last >= TICKS_PER_DAY) {
            const days = Math.floor((tick - last) / TICKS_PER_DAY)
            emit({
              type: 'social.reunion',
              actor: 'social',
              relevance: days >= 2 ? 0.8 : 0.6,
              summary: `${a.name} e ${b.name} se reencontram depois de ${days} ${days === 1 ? 'dia' : 'dias'} sem se ver`,
              data: { a: a.id, b: b.id, days }
            })
          }
          s.together[pairKey] = tick
        }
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
    /**
     * Chamado: um grito para quem não está à vista. Se quem chama já tem um
     * nome para o outro, usa o nome. Quem ouve sabe de onde veio o som; só
     * reconhece o próprio nome se os dois já o compartilham.
     */
    const callOut = (speaker: DeepReadonly<Entity>, target: string) => {
      const lexS = s.lexicons[speaker.id]
      const word = wordFor(lexS, `self:${target}`) ?? ''
      const heardBy: string[] = []
      for (const hearer of people) {
        if (hearer.id === speaker.id || !hearer.alive || hearer.asleep) continue
        if (Math.hypot(hearer.x - speaker.x, hearer.y - speaker.y) > HEARING_RANGE) continue
        const success = !!word && hearer.id === target && meaningOf(s.lexicons[hearer.id], word) === `self:${hearer.id}`
        s.log.push({ tick, speaker: speaker.id, hearer: hearer.id, word, topic: `self:${target}`, gesture: 'call', attended: true, success, invented: false, x: speaker.x, y: speaker.y })
        heardBy.push(hearer.name)
      }
      if (!heardBy.length) s.log.push({ tick, speaker: speaker.id, hearer: '', word, topic: `self:${target}`, gesture: 'call', attended: false, success: false, invented: false, x: speaker.x, y: speaker.y })
      today.calls++
      const how = word ? `chama “${word}”` : 'solta um grito de chamado'
      emit({
        type: 'social.call',
        actor: `entity:${speaker.id}`,
        relevance: 0.3,
        summary: `${speaker.name} ${how}${heardBy.length ? ` · ${heardBy.join(' e ')} ouve` : ''}`,
        data: { target, word, heard: heardBy }
      })
      const targetName = names[target] ?? 'alguém'
      first(`call:${speaker.id}`, `${speaker.name} chama por ${targetName} pela primeira vez`, 0.75, { word })
      if (word) first(`call-name:${speaker.id}`, `${speaker.name} chama ${targetName} pelo nome: “${word}” (legenda do observador)`, 0.9, { word })
    }
    for (const speaker of people) {
      const act = speaker.action
      if (!speaker.alive || speaker.asleep || (act.action !== 'gesture' && act.action !== 'vocalize') || !act.signal) continue
      if (s.log.some((u) => u.speaker === speaker.id && u.tick === tick)) continue
      if (act.signal.startsWith('call:')) {
        callOut(speaker, act.signal.slice(5))
        continue
      }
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
        today.exchanges++
        if (success) today.understood++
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

    // 3. Resumo do dia, no último minuto do dia (23:59).
    if (time.hour === 23 && time.minute === 59) {
      emit({ type: 'chronicle.day', actor: 'social', relevance: 0.55, summary: daySummary(today, people, read.minds.byId as never), data: { ...today } })
    }
  }
}

const km = (cells: number) => `${((cells * 8) / 1000).toFixed(1).replace('.', ',')} km`
const hours = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`)

/** "Resumo do dia 012 · juntos 3 h 20 · 14 trocas (11 entendidas) · Adam andou 2,4 km e comeu 9 vezes · …" */
function daySummary(
  today: NonNullable<SocialSection['today']>,
  people: DeepReadonly<Entity>[],
  minds: Record<string, { stats: { eats: number } } | undefined>
): string {
  const parts = [`Resumo do dia ${String(today.day).padStart(3, '0')}`]
  const alive = people.filter((e) => e.alive)
  if (alive.length >= 2) {
    const together = Object.values(today.together).reduce((a, b) => a + b, 0)
    parts.push(together > 0 ? `juntos ${hours(together)}` : 'não se encontraram')
  }
  if (today.exchanges > 0) parts.push(`${today.exchanges} ${today.exchanges === 1 ? 'troca' : 'trocas'} de sinais (${today.understood} ${today.understood === 1 ? 'entendida' : 'entendidas'})`)
  if (today.calls > 0) parts.push(`${today.calls} ${today.calls === 1 ? 'chamado' : 'chamados'}`)
  for (const e of people) {
    const b = today.base[e.id]
    if (!b) continue
    if (!e.alive) {
      parts.push(`${e.name}: sem vida`)
      continue
    }
    const eats = (minds[e.id]?.stats.eats ?? 0) - b.eats
    parts.push(`${e.name} andou ${km(e.traveled - b.traveled)} e comeu ${eats} ${eats === 1 ? 'vez' : 'vezes'}`)
  }
  return parts.join(' · ')
}
