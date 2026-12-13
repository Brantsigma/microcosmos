import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CHRONICLE_THRESHOLD, type SimEvent } from '../core/events.ts'
import type { CatchUpPlan } from '../simulation/offline.ts'
import type { FromHost, Status, UniverseInfo } from '../sim-host/protocol.ts'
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

  useEffect(() => {
    const off = window.microcosmos.onMessage((msg: FromHost) => {
      switch (msg.type) {
        case 'opened':
          setInfo(msg.info)
          setEvents(msg.chronicle)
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
          setEvents((prev) => [...prev, ...msg.chronicle].slice(-500))
          return
        case 'status':
          setStatus(msg.status)
          return
        case 'events':
          setEvents((prev) => [...prev, ...msg.events].slice(-500))
          return
        case 'error':
          setError(msg.message)
          return
        case 'closed':
          return
      }
    })
    window.microcosmos.send({ type: 'open', path: '' })
    return off
  }, [])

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
        <Sky status={status} />
        <Chronicle events={events} showRoutine={showRoutine} onToggle={() => setShowRoutine((v) => !v)} />
      </main>

      <footer className="footer">
        {info && (
          <>
            <span>{info.name}</span>
            <span>{info.kind === 'canonical' ? 'universo canônico' : 'universo de laboratório'}</span>
            <span title={info.seed}>semente {info.seed.slice(0, 8)}…</span>
            <span>motor {info.engineVersion}</span>
            <span>tick {status?.tick ?? 0}</span>
          </>
        )}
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

/** Céu do jardim: cor e posição do sol/lua seguem a luz e a hora simuladas. */
function Sky({ status }: { status?: Status }) {
  const light = status?.light ?? 0
  const f = status?.time.dayFraction ?? 0.25
  const isSun = f >= 0.25 && f < 0.75
  // Sol percorre o arco das 06h às 18h; lua, das 18h às 06h.
  const arcT = isSun ? (f - 0.25) / 0.5 : ((f + 0.25) % 1) / 0.5
  const x = 8 + arcT * 84
  const y = 78 - Math.sin(Math.PI * arcT) * 62
  const top = mix([6, 8, 20], [64, 132, 214], light)
  const bottom = mix([14, 16, 34], [180, 214, 240], light)
  const ground = mix([10, 18, 12], [70, 130, 66], light)
  return (
    <section className="sky" style={{ background: `linear-gradient(${rgb(top)}, ${rgb(bottom)})` }}>
      <div className="stars" style={{ opacity: Math.max(0, 1 - light * 3) }} />
      <div className={isSun ? 'sun' : 'moon'} style={{ left: `${x}%`, top: `${y}%` }} />
      <div className="ground" style={{ background: rgb(ground) }} />
      <div className="sky-caption">
        {status ? (status.isDaylight ? 'dia' : 'noite') : ''} · luz {(light * 100).toFixed(0)}%
        <br />
        <span className="muted">O jardim e seus habitantes chegam nas próximas etapas.</span>
      </div>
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

type RGB = [number, number, number]
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB
const rgb = ([r, g, b]: RGB) => `rgb(${r}, ${g}, ${b})`
