import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../src/core/clock.ts'
import { planCatchUp, SUSPICIOUS_ABSENCE_MS } from '../src/simulation/offline.ts'
import { openUniverse, runCatchUp } from '../src/simulation/session.ts'

let dir: string
let path: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcosmos-'))
  path = join(dir, 'genesis.mcosmos')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** Relógio real controlado pelo teste. */
function fakeClock(start = 1_000_000) {
  let t = start
  return { now: () => t, advance: (ms: number) => (t += ms) }
}

describe('plano de progressão offline', () => {
  it('1x: um dia real fechado = 60 dias simulados', () => {
    const p = planCatchUp(0, 24 * 3600 * 1000, 1)
    expect(p.ticks).toBe(60 * TICKS_PER_DAY)
  })
  it('relógio que voltou para trás não calcula nada', () => {
    const p = planCatchUp(10_000, 5_000, 1)
    expect(p).toMatchObject({ ticks: 0, clockWentBack: true })
  })
  it('ausência enorme pede confirmação', () => {
    expect(planCatchUp(0, SUSPICIOUS_ABSENCE_MS + 1, 1).needsConfirmation).toBe(true)
    expect(planCatchUp(0, 3600_000, 1).needsConfirmation).toBe(false)
  })
})

describe('persistência e continuidade', () => {
  it('Genesis num arquivo vazio cria o universo e registra os marcos', () => {
    const clock = fakeClock()
    const u = openUniverse(path, clock.now)
    expect(u.born).toBe(true)
    expect(u.store.recentEvents(10, 0.5).map((e) => e.type).sort()).toEqual(
      ['entity.born', 'entity.born', 'genesis.conditions', 'genesis.environment', 'genesis.protocol']
    )
    u.store.close()
  })

  it('fechar e reabrir continua do mesmo ponto, com o tempo ausente calculado', async () => {
    const clock = fakeClock()
    const a = openUniverse(path, clock.now)
    a.runner.setSpeed(100)
    for (let i = 0; i < 30; i++) {
      clock.advance(1000)
      a.runner.advance(1000)
    }
    expect(a.runner.sim.tick).toBe(3000)
    const seed = a.runner.sim.view.meta.seed
    a.runner.close()
    a.store.close()

    // Programa fechado por 1 hora real, velocidade de ausência 1x → 3600 ticks.
    clock.advance(3600_000)
    const b = openUniverse(path, clock.now)
    expect(b.born).toBe(false)
    expect(b.runner.sim.view.meta.seed).toBe(seed)
    expect(b.runner.sim.tick).toBe(3000)
    expect(b.catchUp.ticks).toBe(3600)

    const progress: number[] = []
    const result = await runCatchUp(b, b.catchUp.ticks, (done) => progress.push(done), 1000)
    expect(result).toMatchObject({ fromTick: 3000, toTick: 6600 })
    expect(progress.at(-1)).toBe(3600)
    b.store.close()

    // Ao reabrir de novo sem tempo passado, nada a recuperar e o tick persiste.
    const c = openUniverse(path, clock.now)
    expect(c.runner.sim.tick).toBe(6600)
    expect(c.catchUp.ticks).toBe(0)
    c.store.close()
  })

  it('universo salvo por uma versão anterior (sem jardim) ganha o jardim ao abrir', () => {
    const clock = fakeClock()
    const a = openUniverse(path, clock.now)
    const old = a.runner.sim.snapshot() as unknown as { world: Record<string, unknown> }
    delete old.world.plants
    delete old.world.weather
    a.store.saveSnapshot(old as never, 'manual', clock.now())
    a.store.close()
    const b = openUniverse(path, clock.now)
    expect(b.runner.sim.view.world.plants.length).toBeGreaterThan(100)
    b.runner.runTicks(120)
    expect(b.runner.sim.view.world.weather.temperature).toBeTypeOf('number')
    b.store.close()
  })

  it('o diário não tem buracos nem duplicatas', async () => {
    const clock = fakeClock()
    const a = openUniverse(path, clock.now)
    a.runner.runTicks(3 * TICKS_PER_DAY)
    a.runner.close()
    a.store.close()
    clock.advance(2 * 24 * 60_000) // 2 dias simulados ausente
    const b = openUniverse(path, clock.now)
    await runCatchUp(b, b.catchUp.ticks)
    const all = b.store.eventsBetweenTicks(0, Number.MAX_SAFE_INTEGER)
    expect(all.map((e) => e.seq)).toEqual(all.map((_, i) => i + 1))
    expect(all.filter((e) => e.type === 'world.dawn')).toHaveLength(5)
    b.store.close()
  })

  it('a crônica da ausência traz só o que aconteceu durante a ausência', async () => {
    const clock = fakeClock()
    const a = openUniverse(path, clock.now)
    const genesisSeqs = new Set(a.genesisEvents.map((e) => e.seq))
    a.runner.close() // fechado logo depois do Genesis, ainda no tick 0
    a.store.close()
    clock.advance(30 * 60_000) // meia hora real = 1 dia e 6 horas simulados
    const b = openUniverse(path, clock.now)
    const r = await runCatchUp(b, b.catchUp.ticks)
    expect(r.chronicle.length).toBeGreaterThan(0)
    expect(r.chronicle.filter((e) => genesisSeqs.has(e.seq))).toEqual([])
    b.store.close()
  })

  it('fechamento inesperado: retoma do último snapshot sem duplicar eventos', () => {
    const clock = fakeClock()
    const a = openUniverse(path, clock.now)
    a.runner.runTicks(TICKS_PER_DAY + 500) // snapshot diário em 1440, depois mais 500 ticks
    a.runner.flush() // eventos posteriores ao snapshot chegam ao disco…
    a.store.close() // …mas o programa "cai" sem snapshot de fechamento
    const b = openUniverse(path, clock.now)
    expect(b.runner.sim.tick).toBe(TICKS_PER_DAY)
    b.runner.runTicks(500)
    b.runner.close()
    const seqs = b.store.eventsBetweenTicks(0, Number.MAX_SAFE_INTEGER).map((e) => e.seq)
    expect(new Set(seqs).size).toBe(seqs.length)
    b.store.close()
  })
})
