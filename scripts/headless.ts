/**
 * Roda um universo sem janela. Útil para universos de laboratório e calibração.
 *
 *   npm run headless -- <arquivo.mcosmos> [dias] [--lab semente]
 *
 * Se o arquivo não existir, executa o Genesis. Se existir, aplica a progressão
 * offline e depois roda mais [dias] dias simulados na velocidade máxima.
 */
import { formatSimTime, timeOf, TICKS_PER_DAY } from '../src/core/clock.ts'
import { CHRONICLE_THRESHOLD } from '../src/core/events.ts'
import { openUniverse, runCatchUp } from '../src/simulation/session.ts'

const [path, daysArg, flag, labSeed] = process.argv.slice(2)
if (!path) {
  console.error('uso: npm run headless -- <arquivo.mcosmos> [dias] [--lab semente]')
  process.exit(1)
}
const days = Number(daysArg ?? 1)
const genesisOptions = flag === '--lab' ? { kind: 'laboratory' as const, seed: labSeed } : {}

const u = openUniverse(path, Date.now, genesisOptions)
const meta = u.runner.sim.view.meta
console.log(`${meta.name} · ${meta.kind} · semente ${meta.seed} · motor ${meta.engineVersion}`)
if (u.born) for (const e of u.genesisEvents) console.log(`  ${e.summary}`)

if (u.catchUp.ticks > 0) {
  const r = await runCatchUp(u, u.catchUp.ticks)
  console.log(`Progressão offline: ${formatSimTime(timeOf(r.fromTick))} → ${formatSimTime(timeOf(r.toTick))}`)
}

const from = u.runner.sim.tick
const t0 = performance.now()
u.runner.runTicks(Math.round(days * TICKS_PER_DAY))
u.runner.close()
const ms = performance.now() - t0
const ticks = u.runner.sim.tick - from
console.log(`Rodou ${ticks} ticks em ${ms.toFixed(0)} ms (${Math.round(ticks / (ms / 1000))} ticks/s)`)
console.log(`Agora: ${formatSimTime(u.runner.sim.time)}`)
for (const e of u.store.eventsBetweenTicks(from, u.runner.sim.tick, CHRONICLE_THRESHOLD)) {
  console.log(`  ${formatSimTime(timeOf(e.tick))}  ${e.summary}`)
}
u.store.close()
