/**
 * Calibração em universos de laboratório: roda vários jardins sem janela e
 * resume sobrevivência, alimentação, aprendizagem e marcos.
 *
 *   npm run calibrate -- [universos] [dias]
 */
import { formatSimTime, timeOf, TICKS_PER_DAY } from '../src/core/clock.ts'
import { genesis } from '../src/simulation/genesis.ts'
import { sharedWords } from '../src/social/social-engine.ts'

const runs = Number(process.argv[2] ?? 6)
const days = Number(process.argv[3] ?? 20)
const verbose = process.argv.includes('--verbose')
const summary: Record<string, number[]> = {}
const note = (k: string, v: number) => (summary[k] ??= []).push(v)

for (let r = 0; r < runs; r++) {
  const { sim } = genesis({ kind: 'laboratory', seed: `calib-${r}` })
  const t0 = performance.now()
  const firsts: string[] = []
  for (let d = 0; d < days; d++) {
    sim.run(TICKS_PER_DAY)
    for (const ev of sim.drainEvents()) if (ev.relevance >= 0.5) firsts.push(`${formatSimTime(timeOf(ev.tick))} ${ev.summary}`)
    if (Object.values(sim.view.entities.byId).every((e) => !e.alive)) break
  }
  const ms = performance.now() - t0
  const soc = sim.view.social
  const rel = soc.relations.E001?.E002
  const words = sharedWords(soc, 'E001', 'E002')
  const contact = firsts.find((f) => f.includes('contato próximo'))
  const attacks = firsts.filter((f) => f.includes('ataca')).length
  console.log(
    `#${r} social: contato ${contact ? contact.slice(0, 15) : 'não'} · familiaridade ${rel?.familiarity.toFixed(2) ?? '-'} · confiança ${rel?.trust.toFixed(2) ?? '-'} · afeto ${rel?.affection.toFixed(2) ?? '-'} · ` +
      `trocas ${rel?.exchanges ?? 0}/${rel?.understood ?? 0} · palavras compartilhadas ${words.length} (${words.map((w) => w.word).join(' ')}) · ataques ${attacks}`
  )
  note('contato', contact ? 1 : 0)
  note('palavras', words.length)
  note('ataques', attacks)
  for (const e of Object.values(sim.view.entities.byId)) {
    const m = sim.view.minds.byId[e.id]!
    const s = m.stats
    const days = (sim.tick) / TICKS_PER_DAY
    console.log(
      `#${r} ${e.name}: ${e.alive ? 'vivo' : `MORREU dia ${timeOf(e.diedTick!).day} (${e.causeOfDeath})`} · saúde ${(e.body.health * 100).toFixed(0)}% · ` +
        `comeu ${s.eats} (tóxicos ${s.toxicEats}) · bebeu ${s.drinks} · mal-estar ${s.sickEpisodes} · células ${s.cellsSeen} · ` +
        `planos ${s.plans}/${s.plansArrived} bloq ${s.blocked} · memória ${s.retrievalHits}/${s.retrievals} · crenças ${Object.keys(m.beliefs).length} · episódios ${m.episodes.length} · ` +
        `cap expl ${m.capacities.exploration.level.toFixed(2)} mem ${m.capacities.memory.level.toFixed(2)} plan ${m.capacities.planning.level.toFixed(2)} ` +
        `soc ${m.capacities.socialLearning.level.toFixed(2)} com ${m.capacities.communication.level.toFixed(2)} · perigo ${Object.values(m.creatures).map((c) => c.danger.toFixed(2)).join('/')} · ${(ms / 1000).toFixed(1)}s`
    )
    note('vivo', e.alive ? 1 : 0)
    note('comidas/dia', s.eats / days)
    note('tóxicos', s.toxicEats)
    note('mal-estar', s.sickEpisodes)
    if (verbose) {
      for (const f of firsts) console.log('    ' + f)
      const goals = m.history.slice(-3).map((h) => JSON.stringify(h.goals)).join('\n    ')
      console.log('    goals ' + goals)
      console.log('    beliefs', Object.entries(m.beliefs).filter(([k]) => k.startsWith('look') || k === 'water').map(([k, b]) => `${k} n${b.n} nut${b.nutrition.toFixed(2)} sick${b.sickness.toFixed(2)}`).join(' | '))
    }
  }
}
for (const [k, v] of Object.entries(summary)) console.log(`${k}: média ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)}`)
