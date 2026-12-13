/**
 * Processo de simulação (Electron utility process).
 * Roda sem janela: o universo continua funcionando mesmo que a interface trave.
 */
import { formatSimTime, timeOf } from '../core/clock.ts'

import { openUniverse, runCatchUp, type OpenedUniverse } from '../simulation/session.ts'
import { animalViews, beingViews, mindView } from '../simulation/observer.ts'
import type { FromHost, ToHost } from './protocol.ts'

const port = process.parentPort
if (!port) throw new Error('sim-host precisa rodar como utility process do Electron')

const send = (msg: FromHost) => port.postMessage(msg)

let universe: OpenedUniverse | undefined
let loop: NodeJS.Timeout | undefined
let lastReal = Date.now()
let lastStatus = 0
let lastFruits = 0
let lastFruitsKey = ''
let watching: string | null = null
let lastMind = 0

function status(): void {
  if (!universe) return
  const sim = universe.runner.sim
  const env = sim.view.world.environment
  send({
    type: 'status',
    status: {
      tick: sim.tick,
      time: sim.time,
      label: formatSimTime(sim.time),
      speed: universe.runner.speed,
      light: env.light,
      isDaylight: env.isDaylight,
      weather: {
        raining: sim.view.world.weather.raining,
        rainIntensity: sim.view.world.weather.rainIntensity,
        cloudiness: sim.view.world.weather.cloudiness,
        temperature: sim.view.world.weather.temperature
      },
      beings: beingViews(sim.view),
      animals: animalViews(sim.view)
    }
  })
}

function fruits(force = false): void {
  if (!universe) return
  const list = universe.runner.sim.view.world.plants.map((p) => p.fruits)
  const key = list.join(',')
  if (!force && key === lastFruitsKey) return
  lastFruitsKey = key
  send({ type: 'fruits', fruits: list })
}

function mind(): void {
  if (!universe || !watching) return
  send({ type: 'mind', mind: mindView(universe.runner.sim.view, watching) })
}

function startLoop(): void {
  lastReal = Date.now()
  loop = setInterval(() => {
    if (!universe) return
    const now = Date.now()
    universe.runner.advance(now - lastReal)
    lastReal = now
    if (now - lastStatus >= 100) {
      status()
      lastStatus = now
    }
    if (now - lastMind >= 400) {
      mind()
      lastMind = now
    }
    if (now - lastFruits >= 1000) {
      fruits()
      lastFruits = now
    }
  }, 50)
}

async function catchUp(ticks: number): Promise<void> {
  if (!universe) return
  const r = await runCatchUp(universe, ticks, (done, total) => send({ type: 'catchUpProgress', done, total }))
  send({
    type: 'catchUpDone',
    fromLabel: formatSimTime(timeOf(r.fromTick)),
    toLabel: formatSimTime(timeOf(r.toTick)),
    ticks: r.toTick - r.fromTick,
    chronicle: r.chronicle
  })
  fruits(true)
}

async function handle(msg: ToHost): Promise<void> {
  switch (msg.type) {
    case 'open': {
      universe = openUniverse(msg.path, Date.now, {}, (events) => send({ type: 'events', events }))
      const meta = universe.runner.sim.view.meta
      send({
        type: 'opened',
        born: universe.born,
        info: { name: meta.name, seed: meta.seed, kind: meta.kind, engineVersion: meta.engineVersion, terrainVersion: meta.terrainVersion ?? 1 },
        catchUp: universe.catchUp,
        chronicle: universe.store.recentEvents(200, 0).reverse(),
        plants: universe.runner.sim.view.world.plants.map((p) => ({ id: p.id, species: p.species, x: p.x, y: p.y, fruits: p.fruits }))
      })
      if (universe.catchUp.needsConfirmation) {
        send({ type: 'catchUpConfirm', plan: universe.catchUp })
        return
      }
      if (universe.catchUp.ticks > 0) await catchUp(universe.catchUp.ticks)
      startLoop()
      status()
      return
    }
    case 'confirmCatchUp': {
      if (!universe) return
      if (msg.accept) await catchUp(universe.catchUp.ticks)
      else universe.runner.flush() // ignora o intervalo: marca "visto agora"
      startLoop()
      status()
      return
    }
    case 'watch':
      watching = msg.id
      if (watching) mind()
      return
    case 'setSpeed':
      universe?.runner.setSpeed(msg.speed)
      status()
      return
    case 'newUniverse':
      return // tratado pelo processo principal
    case 'close':
      if (loop) clearInterval(loop)
      if (universe) {
        universe.runner.close()
        universe.store.close()
        universe = undefined
      }
      send({ type: 'closed' })
      return
  }
}

port.on('message', (e) => {
  handle(e.data as ToHost).catch((err: unknown) => send({ type: 'error', message: err instanceof Error ? err.message : String(err) }))
})

// Garante que o diário vá para o disco se o processo receber sinal de término.
process.on('SIGTERM', () => {
  if (universe) universe.runner.close()
  process.exit(0)
})

