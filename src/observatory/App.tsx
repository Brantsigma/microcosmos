import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CHRONICLE_THRESHOLD, type SimEvent } from '../core/events.ts'
import type { CatchUpPlan } from '../simulation/offline.ts'
import type { FromHost, MindView, PlantView, Status, UniverseInfo } from '../sim-host/protocol.ts'
import { MindInspector, BeingsBar } from './MindInspector.tsx'
import { UpdateStatus } from './Updates.tsx'
import { GardenRenderer, type PickedCell, type Quality } from './garden/renderer.ts'
import { SPECIES } from '../world/plants.ts'
import { BIOME_LABEL, CELL_METERS, METERS_PER_HEIGHT, altitudeTempOffset, getTerrain } from '../world/terrain.ts'
import { formatDuration, formatSimTime, timeOf } from '../core/clock.ts'

const SPEEDS = [
  { speed: 0, label: '❚❚', title: 'Pausar' },
  { speed: 1, label: '1×', title: '1 dia simulado = 24 minutos' },
  { speed: 10, label: '10×', title: '1 dia simulado ≈ 2,4 minutos' },
  { speed: 100, label: '100×', title: '1 dia simulado ≈ 14 segundos' }
]

/** Ausências menores que isto (em ticks) são aplicadas sem aviso. */
const AWAY_NOTICE_TICKS = 60

const GENESIS_LINES = [
  'GENESIS PROTOCOL',
  'Initializing artificial environment...',
  'Generating initial conditions...',
  'Creating first entities...'
]

/** Junta eventos novos à crônica sem repetir os que já estão nela (o diário numera tudo em ordem). */
function appendEvents(prev: SimEvent[], incoming: SimEvent[]): SimEvent[] {
  const last = prev.length > 0 ? prev[prev.length - 1]!.seq : 0
  const fresh = incoming.filter((e) => e.seq > last)
  return fresh.length === 0 ? prev : [...prev, ...fresh].slice(-500)
}

type Away =
  | { phase: 'confirm'; plan: CatchUpPlan }
  | { phase: 'running'; done: number; total: number }
  | { phase: 'done'; fromLabel: string; toLabel: string; ticks: number; chronicle: SimEvent[] }

export function App() {
  const [info, setInfo] = useState<UniverseInfo>()
  const [status, setStatus] = useState<Status>()
  const [events, setEvents] = useState<SimEvent[]>([])
  const [intro, setIntro] = useState<number | null>(null)
  const [away, setAway] = useState<Away>()
  const [showRoutine, setShowRoutine] = useState(false)
  const [error, setError] = useState<string>()
  const [plants, setPlants] = useState<PlantView[]>()
  const [fruits, setFruits] = useState<number[]>()
  const [picked, setPicked] = useState<PickedCell>()
  const [selected, setSelected] = useState<string | null>(null)
  const [mind, setMind] = useState<MindView | null>(null)
  const [mindMap, setMindMap] = useState(false)
  const [followTick, setFollowTick] = useState(0)

  const select = (id: string | null) => {
    setSelected(id)
    if (!id) setMind(null)
    setFollowTick((n) => n + 1)
    window.microcosmos.send({ type: 'watch', id })
  }

  useEffect(() => {
    const off = window.microcosmos.onMessage((msg: FromHost) => {
      switch (msg.type) {
        case 'opened':
          setInfo(msg.info)
          setEvents(msg.chronicle)
          setPlants(msg.plants)
          setFruits(undefined)
          setPicked(undefined)
          setSelected(null)
          setMind(null)
          setAway(undefined)
          if (msg.born) setIntro(0)
          return
        case 'catchUpConfirm':
          setAway({ phase: 'confirm', plan: msg.plan })
          return
        case 'catchUpProgress':
          if (msg.total >= AWAY_NOTICE_TICKS) setAway({ phase: 'running', done: msg.done, total: msg.total })
          return
        case 'catchUpDone':
          if (msg.ticks >= AWAY_NOTICE_TICKS) setAway({ phase: 'done', ...msg })
          setEvents((prev) => appendEvents(prev, msg.chronicle))
          return
        case 'status':
          setStatus(msg.status)
          return
        case 'events':
          setEvents((prev) => appendEvents(prev, msg.events))
          return
        case 'error':
          setError(msg.message)
          return
        case 'fruits':
          setFruits(msg.fruits)
          return
        case 'mind':
          setMind(msg.mind)
          return
        case 'closed':
          return
      }
    })
    window.microcosmos.send({ type: 'open', path: '' })
    return off
  }, [])

  const newUniverse = () => {
    const ok = window.confirm(
      'Começar um universo novo?\n\n' +
        'O universo atual NÃO é apagado: ele é guardado num arquivo à parte, com a data no nome, junto com todo o diário. ' +
        'O novo universo nasce com o jardim mais recente (vales, rio, lago, alagados, cachoeira e trilhas), outra semente e novos Adam e Eve.'
    )
    if (ok) window.microcosmos.send({ type: 'newUniverse' })
  }

  // Sequência de abertura do Genesis: uma linha por vez.
  useEffect(() => {
    if (intro === null) return
    if (intro > GENESIS_LINES.length) return
    const t = setTimeout(() => setIntro(intro + 1), intro === 0 ? 900 : 1100)
    return () => clearTimeout(t)
  }, [intro])
  const introRunning = intro !== null && intro <= GENESIS_LINES.length

  if (introRunning) return <GenesisIntro lines={GENESIS_LINES.slice(0, intro)} />

  return (
    <div className="observatory">
      <header className="topbar">
        <div className="brand">MICROCOSMOS</div>
        <div className="clock">{status?.label ?? '—'}</div>
        {status && <WeatherBadge status={status} />}
        <div className="speeds">
          {SPEEDS.map((s) => (
            <button
              key={s.speed}
              title={s.title}
              className={status?.speed === s.speed ? 'active' : ''}
              onClick={() => window.microcosmos.send({ type: 'setSpeed', speed: s.speed })}
            >
              {s.label}
            </button>
          ))}
        </div>
      </header>

      <main className="layout">
        {info && plants ? (
          <Garden
            key={info.seed}
            seed={info.seed}
            terrainVersion={info.terrainVersion}
            plants={plants}
            status={status}
            fruits={fruits}
            onPick={setPicked}
            onSelectBeing={select}
            selected={selected}
            followTick={followTick}
            mindMap={mindMap && mind && mind.id === selected ? mind.seen : null}
          />
        ) : (
          <section className="garden" />
        )}
        <aside className="side">
          <BeingsBar beings={status?.beings ?? []} selected={selected} onSelect={select} />
          <div className="inspectors">
            {picked && info && (
              <CellInspector cell={picked} seed={info.seed} terrainVersion={info.terrainVersion} fruits={fruits} plants={plants} status={status} onClose={() => setPicked(undefined)} />
            )}
            {selected && mind && mind.id === selected && (
              <MindInspector
                mind={mind}
                tick={status?.tick ?? 0}
                mindMap={mindMap}
                onToggleMindMap={() => setMindMap((v) => !v)}
                onFollow={() => setFollowTick((n) => n + 1)}
                onClose={() => select(null)}
              />
            )}
          </div>
          <Chronicle events={events} showRoutine={showRoutine} onToggle={() => setShowRoutine((v) => !v)} />
        </aside>
      </main>

      <footer className="footer">
        {info && (
          <>
            <span>{info.name}</span>
            <span>{info.kind === 'canonical' ? 'universo canônico' : 'universo de laboratório'}</span>
            <span title={info.seed}>semente {info.seed.slice(0, 8)}…</span>
            <span>motor {info.engineVersion}</span>
            <span>terreno v{info.terrainVersion}</span>
            <span>tick {status?.tick ?? 0}</span>
            <button className="link" onClick={newUniverse} title="Guarda o universo atual num arquivo à parte e começa um novo">
              novo universo…
            </button>
          </>
        )}
        <UpdateStatus />
      </footer>

      {away && <AwayPanel away={away} onClose={() => setAway(undefined)} />}
      {error && (
        <div className="toast" onClick={() => setError(undefined)}>
          {error}
        </div>
      )}
    </div>
  )
}

function GenesisIntro({ lines }: { lines: string[] }) {
  return (
    <div className="genesis">
      {lines.map((l, i) => (
        <div key={i} className={i === 0 ? 'genesis-title' : 'genesis-line'}>
          {l}
        </div>
      ))}
      <span className="cursor">▍</span>
    </div>
  )
}

function WeatherBadge({ status }: { status: Status }) {
  const w = status.weather
  const sky = w.raining ? (w.rainIntensity > 0.6 ? 'chuva forte' : 'chuva') : w.cloudiness > 0.6 ? 'nublado' : status.isDaylight ? 'céu limpo' : 'noite'
  return (
    <div className="weather" title="Clima no vale">
      {sky} · {w.temperature.toFixed(0)} °C
    </div>
  )
}

/** O jardim em 2.5D. O renderizador vive fora do React; aqui só ligamos os dados. */
function Garden(props: {
  seed: string
  terrainVersion: number
  plants: PlantView[]
  status?: Status
  fruits?: number[]
  onPick: (c?: PickedCell) => void
  onSelectBeing: (id: string | null) => void
  selected: string | null
  followTick: number
  mindMap: number[] | null
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const garden = useRef<GardenRenderer | null>(null)
  const { seed, terrainVersion, plants, status, fruits, onPick, onSelectBeing, selected, followTick, mindMap } = props
  // O renderizador guarda os callbacks da primeira montagem; refs mantêm a versão atual.
  const selectRef = useRef(onSelectBeing)
  selectRef.current = onSelectBeing

  const [failed, setFailed] = useState<string>()
  const [quality, setQuality] = useState<Quality>('alta')
  const [sound, setSound] = useState(true)

  useEffect(() => {
    try {
      garden.current = new GardenRenderer(hostRef.current!, seed, terrainVersion, plants, onPick, (id) => selectRef.current(id))
      setQuality(garden.current.quality)
      setSound(garden.current.soundOn)
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err))
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'q') garden.current?.rotate(-1)
      if (e.key === 'e') garden.current?.rotate(1)
      if (e.key === '+' || e.key === '=') garden.current?.zoomBy(1.2)
      if (e.key === '-') garden.current?.zoomBy(1 / 1.2)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      garden.current?.dispose()
      garden.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, terrainVersion])
  useEffect(() => {
    if (!status) return
    garden.current?.setStatus(status)
    garden.current?.setBeings(status.beings)
    garden.current?.setAnimals(status.animals)
  }, [status])
  useEffect(() => {
    garden.current?.follow(selected)
  }, [selected, followTick])
  useEffect(() => {
    garden.current?.setMindMap(mindMap)
  }, [mindMap])
  useEffect(() => {
    if (fruits) garden.current?.setFruits(fruits)
  }, [fruits])

  return (
    <section className="garden">
      <div ref={hostRef} className="garden-canvas" />
      {failed && (
        <div className="garden-failed">
          Não foi possível iniciar o 3D (WebGL). A simulação continua normalmente.
          <br />
          <span className="muted">{failed}</span>
        </div>
      )}
      <div className="cam-controls">
        <button title="Girar (Q)" onClick={() => garden.current?.rotate(-1)}>⟲</button>
        <button title="Girar (E)" onClick={() => garden.current?.rotate(1)}>⟳</button>
        <button title="Aproximar (+)" onClick={() => garden.current?.zoomBy(1.25)}>+</button>
        <button title="Afastar (−)" onClick={() => garden.current?.zoomBy(0.8)}>−</button>
        <button title={sound ? 'Silenciar o som ambiente' : 'Ligar o som ambiente'} onClick={() => setSound(garden.current?.toggleSound() ?? false)}>
          {sound ? '♪' : '–♪'}
        </button>
        <select
          title="Qualidade gráfica"
          value={quality}
          onChange={(e) => {
            const q = e.target.value as Quality
            garden.current?.setQuality(q)
            setQuality(q)
          }}
        >
          <option value="alta">alta</option>
          <option value="media">média</option>
          <option value="baixa">baixa</option>
        </select>
      </div>
      <div className="garden-hint">
        arraste para mover · botão direito gira · roda do mouse aproxima · WASD/setas andam · Q/E giram · duplo clique centraliza · clique num habitante ou lugar para
        inspecionar
      </div>
      {mindMap && <div className="mindmap-hint">mapa mental: o escuro é o que ainda não foi visto</div>}
    </section>
  )
}

/** O criador vê tudo, inclusive o que os habitantes não sabem. */
function CellInspector(props: { cell: PickedCell; seed: string; terrainVersion: number; plants?: PlantView[]; fruits?: number[]; status?: Status; onClose: () => void }) {
  const { cell, seed, terrainVersion, plants, fruits, status, onClose } = props
  const t = getTerrain(seed, terrainVersion)
  const plantIndex = cell.plant && plants ? plants.findIndex((p) => p.id === cell.plant!.id) : -1
  const currentFruits = plantIndex >= 0 ? (fruits?.[plantIndex] ?? cell.plant?.fruits) : undefined
  const sp = cell.plant ? SPECIES[cell.plant.species] : undefined
  const temp = status ? status.weather.temperature + altitudeTempOffset(t, cell.x, cell.y) : undefined
  return (
    <section className="inspector">
      <h2>
        Célula {cell.x},{cell.y}
        <button className="close" title="Fechar" onClick={onClose}>×</button>
      </h2>
      <dl>
        <dt>bioma</dt>
        <dd>{BIOME_LABEL[cell.biome]}</dd>
        <dt>altitude</dt>
        <dd>{(cell.height * METERS_PER_HEIGHT).toFixed(0)} m</dd>
        {temp !== undefined && (
          <>
            <dt>temperatura</dt>
            <dd>{temp.toFixed(1)} °C</dd>
          </>
        )}
        <dt>área</dt>
        <dd>
          {CELL_METERS} × {CELL_METERS} m
        </dd>
      </dl>
      {sp && cell.plant && (
        <>
          <h3>
            {sp.observerLabel} <span className="muted">({sp.id}, rótulo do observador)</span>
          </h3>
          <dl>
            <dt>frutos</dt>
            <dd>
              {currentFruits} / {sp.maxFruits}
            </dd>
            <dt>aparência</dt>
            <dd>
              {sp.features.color}, {sp.features.pattern}, {sp.features.shape}, {sp.features.size}, {sp.features.form}
            </dd>
          </dl>
          <div className="hidden-props">
            <div className="hidden-title">propriedades ocultas · os habitantes não sabem</div>
            nutrição {sp.hidden.nutrition} · hidratação {sp.hidden.hydration} · toxicidade {sp.hidden.toxicity}
          </div>
        </>
      )}
    </section>
  )
}

function Chronicle({ events, showRoutine, onToggle }: { events: SimEvent[]; showRoutine: boolean; onToggle: () => void }) {
  const listRef = useRef<HTMLOListElement>(null)
  const shown = useMemo(
    () => events.filter((e) => showRoutine || e.relevance >= CHRONICLE_THRESHOLD),
    [events, showRoutine]
  )
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [shown.length])

  let lastDay = 0
  return (
    <section className="chronicle">
      <div className="chronicle-head">
        <h2>Crônica</h2>
        <label>
          <input type="checkbox" checked={showRoutine} onChange={onToggle} /> mostrar rotina
        </label>
      </div>
      <ol ref={listRef}>
        {shown.map((e) => {
          const t = timeOf(e.tick)
          const header = t.day !== lastDay ? <li className="day">GENESIS — DAY {String(t.day).padStart(3, '0')}</li> : null
          lastDay = t.day
          return (
            <Fragment key={e.seq}>
              {header}
              <li className={e.relevance >= CHRONICLE_THRESHOLD ? 'milestone' : 'routine'}>
                <time>{formatSimTime(t).slice(10)}</time> {e.summary}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </section>
  )
}

function AwayPanel({ away, onClose }: { away: Away; onClose: () => void }) {
  return (
    <div className="overlay">
      <div className="panel">
        <h2>Enquanto você esteve fora…</h2>
        {away.phase === 'confirm' && (
          <>
            <p>
              O relógio indica uma ausência de {(away.plan.elapsedRealMs / 86_400_000).toFixed(0)} dias reais. Isso
              é muito tempo: o relógio do sistema pode ter sido alterado.
            </p>
            <div className="actions">
              <button onClick={() => window.microcosmos.send({ type: 'confirmCatchUp', accept: true })}>
                Calcular esse tempo
              </button>
              <button
                onClick={() => {
                  window.microcosmos.send({ type: 'confirmCatchUp', accept: false })
                  onClose()
                }}
              >
                Ignorar o intervalo
              </button>
            </div>
          </>
        )}
        {away.phase === 'running' && (
          <>
            <p>O universo continuou vivendo. Calculando o que aconteceu…</p>
            <progress value={away.done} max={away.total} />
          </>
        )}
        {away.phase === 'done' && (
          <>
            <p>
              Passaram-se {formatDuration(away.ticks)} no universo: de {away.fromLabel} a {away.toLabel}.
            </p>
            {away.chronicle.length === 0 ? (
              <p className="muted">Nenhum marco registrado no período.</p>
            ) : (
              <ul>
                {away.chronicle.map((e) => (
                  <li key={e.seq}>
                    {formatSimTime(timeOf(e.tick))} · {e.summary}
                  </li>
                ))}
              </ul>
            )}
            <div className="actions">
              <button onClick={onClose}>Continuar observando</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
