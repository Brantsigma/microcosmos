import type { Episode, Mind } from '../cognition/types.ts'

/**
 * Memória episódica (ARCHITECTURE §5.2). Episódios intensos ficam; os
 * rotineiros perdem força e são esquecidos. No sono, episódios parecidos se
 * fundem: o dia vira lembrança resumida.
 */

export function remember(mind: Mind, ep: Omit<Episode, 'salience' | 'count'> & { novelty?: number }, capacity: number): Episode {
  const salience = Math.min(1, 0.25 * Math.abs(ep.valence) + 0.45 * ep.arousal + 0.3 * (ep.novelty ?? 0) + 0.1)
  const episode: Episode = { tick: ep.tick, kind: ep.kind, x: ep.x, y: ep.y, valence: ep.valence, arousal: ep.arousal, note: ep.note, salience, count: 1 }
  mind.episodes.push(episode)
  if (mind.episodes.length > capacity) forgetWeakest(mind, capacity)
  return episode
}

function forgetWeakest(mind: Mind, capacity: number): void {
  mind.episodes.sort((a, b) => b.salience - a.salience || b.tick - a.tick)
  mind.episodes.length = capacity
  mind.episodes.sort((a, b) => a.tick - b.tick)
}

/**
 * Decaimento lento: a cada hora, saliência cai; o que é emocional cai menos, e
 * o que já foi consolidado no sono cai muito menos (memória de longo prazo).
 */
export function decayEpisodes(mind: Mind): void {
  for (const e of mind.episodes) e.salience *= 1 - 0.01 * (1 - Math.abs(e.valence) * 0.7) * (e.consolidated ? 0.04 : 1)
}

/**
 * Consolidação no sono: episódios do mesmo tipo, no mesmo lugar, se fundem.
 * Retorna quantos foram fundidos.
 */
export function consolidate(mind: Mind, now: number): number {
  const kept: Episode[] = []
  const byKey = new Map<string, Episode>()
  let merged = 0
  for (const e of mind.episodes) {
    const recent = now - e.tick < 360
    const key = `${e.kind}@${Math.floor(e.x / 8)},${Math.floor(e.y / 8)}`
    const prev = byKey.get(key)
    if (!recent && prev && Math.abs(prev.valence - e.valence) < 0.4) {
      prev.count += e.count
      prev.salience = Math.min(1, Math.max(prev.salience, e.salience) + 0.05)
      prev.tick = Math.max(prev.tick, e.tick)
      merged++
      continue
    }
    if (!recent) byKey.set(key, e)
    // O que foi intenso o bastante passa para a memória de longo prazo no sono.
    if (!e.consolidated && e.salience > 0.5) e.consolidated = true
    kept.push(e)
  }
  mind.episodes = kept.filter((e) => e.salience > 0.04 || e.count > 2)
  return merged
}
