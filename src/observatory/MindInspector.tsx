import { useState } from 'react'
import type { BeingView, MindView } from '../sim-host/protocol.ts'
import { ACTION_LABEL, GOAL_LABEL } from '../simulation/observer.ts'
import { formatDuration, formatSimTime, timeOf } from '../core/clock.ts'

/**
 * Inspetor da mente (Observatório). O criador vê o estado interno inteiro,
 * descrito como comportamento observado: "exibe medo" é um estado funcional
 * da simulação, não uma afirmação de que há experiência consciente.
 */

const pct = (v: number) => `${Math.round(v * 100)}%`

export function BeingsBar({ beings, selected, onSelect }: { beings: BeingView[]; selected: string | null; onSelect: (id: string | null) => void }) {
  if (!beings.length) return null
  return (
    <section className="beings-bar">
      {beings.map((b) => (
        <button
          key={b.id}
          className={`being-chip${b.id === selected ? ' active' : ''}${b.alive ? '' : ' dead'}`}
          onClick={() => onSelect(b.id === selected ? null : b.id)}
          title={b.id === selected ? 'Parar de acompanhar' : `Acompanhar ${b.name}`}
        >
          <b>{b.name}</b>
          <span>{!b.alive ? 'morto' : b.asleep ? 'dormindo' : b.goal ? GOAL_LABEL[b.goal] : ACTION_LABEL[b.action]}</span>
        </button>
      ))}
    </section>
  )
}

type Tab = 'agora' | 'saber' | 'social' | 'memoria' | 'desenvolvimento'
const TABS: [Tab, string][] = [
  ['agora', 'Agora'],
  ['saber', 'Conhecimento'],
  ['social', 'Social'],
  ['memoria', 'Memória'],
  ['desenvolvimento', 'Capacidades']
]

export function MindInspector(props: {
  mind: MindView
  tick: number
  mindMap: boolean
  onToggleMindMap: () => void
  onFollow: () => void
  onClose: () => void
}) {
  const { mind: m, tick, mindMap, onToggleMindMap, onFollow, onClose } = props
  const [tab, setTab] = useState<Tab>('agora')
  return (
    <section className="inspector mind">
      <h2>
        {m.name} <span className="muted">· {m.id}</span>
        <span className="head-actions">
          <button title="Centralizar e acompanhar" onClick={onFollow}>seguir</button>
          <button className={mindMap ? 'on' : ''} title="Mostrar só o que este habitante já viu" onClick={onToggleMindMap}>
            mapa mental
          </button>
          <button className="close" title="Fechar" onClick={onClose}>×</button>
        </span>
      </h2>
      <div className="mind-sub">
        {m.alive ? (
          <>
            existe há {formatDuration(Math.max(0, tick - m.bornTick))} · {m.asleep ? 'dormindo' : ACTION_LABEL[m.action]}
          </>
        ) : (
          <span className="danger">morreu ({m.causeOfDeath})</span>
        )}
      </div>
      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'agora' && <Now m={m} tick={tick} />}
      {tab === 'saber' && <Knowledge m={m} />}
      {tab === 'social' && <Social m={m} tick={tick} />}
      {tab === 'memoria' && <Memory m={m} />}
      {tab === 'desenvolvimento' && <Development m={m} />}
    </section>
  )
}

function Bar({ label, value, bad = false, hint }: { label: string; value: number; bad?: boolean; hint?: string }) {
  const v = Math.max(0, Math.min(1, value))
  const level = bad ? v : 1 - v
  const color = level > 0.7 ? '#d8574a' : level > 0.45 ? '#d9a441' : '#6fbf8e'
  return (
    <div className="bar" title={hint}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: pct(v), background: color }} />
      </span>
      <span className="bar-value">{pct(v)}</span>
    </div>
  )
}

function Now({ m, tick }: { m: MindView; tick: number }) {
  const b = m.body
  const e = m.emotions
  return (
    <div className="tab-body">
      <h3>Corpo</h3>
      <Bar label="saúde" value={b.health} />
      <Bar label="fome" value={b.hunger} bad />
      <Bar label="sede" value={b.thirst} bad />
      <Bar label="energia" value={b.energy} />
      {b.nausea > 0.01 && <Bar label="mal-estar" value={b.nausea} bad hint="náusea causada por toxinas no organismo" />}
      {b.cold > 0.05 && <Bar label="frio" value={b.cold} bad />}
      {b.wetness > 0.05 && <Bar label="molhado" value={b.wetness} bad />}
      {b.pain > 0.05 && <Bar label="dor" value={b.pain} bad />}

      <h3>
        Exibe <span className="mood">{m.mood.name}</span>
      </h3>
      <div className="emotions">
        {(
          [
            ['interesse', e.interest],
            ['alegria', e.joy],
            ['medo', e.fear],
            ['sofrimento', e.distress],
            ['surpresa', e.surprise]
          ] as [string, number][]
        ).map(([k, v]) => (
          <span key={k} className="emo" style={{ opacity: 0.35 + 0.65 * Math.min(1, v) }}>
            {k} {pct(v)}
          </span>
        ))}
        <span className="emo muted">valência {e.valence >= 0 ? '+' : ''}{e.valence.toFixed(2)}</span>
      </div>
      <p className="footnote">Estados funcionais da simulação, descritos como comportamento observado. Não indicam experiência consciente.</p>

      <h3>Objetivo atual</h3>
      {m.goal ? (
        <>
          <div className="goal">
            {m.goal.label} <span className="muted">· utilidade {m.goal.utility.toFixed(2)} · há {formatDuration(Math.max(0, tick - m.goal.since))}</span>
          </div>
          <ul className="reasons">
            {m.goal.reasons.map(([r, v], i) => (
              <li key={i}>
                {r} <span className="muted">{v.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="muted">nenhum</div>
      )}
    </div>
  )
}

function Knowledge({ m }: { m: MindView }) {
  const k = m.knowledge
  return (
    <div className="tab-body">
      <dl>
        <dt>vale conhecido</dt>
        <dd>
          {pct(k.fraction)} <span className="muted">({k.cellsSeen} células)</span>
        </dd>
        <dt>plantas lembradas</dt>
        <dd>{k.places}</dd>
        <dt>pontos de água</dt>
        <dd>{k.waterSpots}</dd>
        <dt>lugar de sempre</dt>
        <dd>{k.home ? `perto de ${k.home[0]},${k.home[1]}` : <span className="muted">ainda não</span>}</dd>
      </dl>
      <h3>Crenças</h3>
      {m.beliefs.length === 0 ? (
        <div className="muted">Ainda não provou nada.</div>
      ) : (
        <table className="beliefs">
          <thead>
            <tr>
              <th>sobre</th>
              <th title="experiências">n</th>
              <th title="quanto acha que alimenta">alimenta</th>
              <th title="quanto acha que mata a sede">sacia</th>
              <th title="quanto associa a mal-estar">faz mal</th>
            </tr>
          </thead>
          <tbody>
            {m.beliefs.map((b) => (
              <tr key={b.key} className={b.scope === 'característica' ? 'generalized' : ''}>
                <td title={b.scope === 'característica' ? 'generalização a partir de uma característica' : b.scope}>
                  {b.label}
                  {b.source === 'observation' && <span className="tag">observou</span>}
                </td>
                <td>{b.n}</td>
                <td>
                  {b.nutrition.toFixed(2)}
                  {b.truth && <Truth v={b.truth.nutrition} belief={b.nutrition} />}
                </td>
                <td>
                  {b.hydration.toFixed(2)}
                  {b.truth && <Truth v={b.truth.hydration} belief={b.hydration} />}
                </td>
                <td className={b.sickness > 0.3 ? 'danger' : ''}>
                  {b.sickness.toFixed(2)}
                  {b.truth && <Truth v={b.truth.toxicity} belief={b.sickness} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="footnote">
        Valores em <span className="truth-sample">dourado</span> são a verdade do mundo, visível só para o criador. As linhas mais
        apagadas são generalizações por característica (cor, forma…), que podem estar erradas.
      </p>
    </div>
  )
}

function Truth({ v, belief }: { v: number; belief: number }) {
  return (
    <span className="truth" title={`verdade do mundo: ${v}${Math.abs(v - belief) > 0.1 ? ' (crença diverge)' : ''}`}>
      {' '}
      {v.toFixed(2)}
    </span>
  )
}

function Social({ m, tick }: { m: MindView; tick: number }) {
  const s = m.social
  return (
    <div className="tab-body">
      <Bar label="quer companhia" value={s.socialNeed} bad />
      <h3>Outros</h3>
      {s.others.length === 0 ? (
        <div className="muted">Ninguém percebido ainda.</div>
      ) : (
        s.others.map((o) => {
          const r = s.relations.find((x) => x.id === o.id)
          return (
            <div key={o.id} className="other">
              <div>
                <b>{o.name}</b>{' '}
                <span className="muted">
                  {o.still ? 'imóvel' : tick - o.lastSeen < 5 ? `à vista · ${o.inferred}` : `visto há ${formatDuration(tick - o.lastSeen)}`}
                </span>
              </div>
              {r && (
                <>
                  <Bar label="familiaridade" value={r.familiarity} />
                  <Bar label="confiança" value={r.trust} />
                  <Bar label="afeto" value={(r.affection + 1) / 2} hint={`${r.affection.toFixed(2)} (−1 a 1)`} />
                  <div className="muted small">
                    {r.encounters} {r.encounters === 1 ? "encontro" : "encontros"} · {r.understood} de {r.exchanges} gestos entendidos
                  </div>
                </>
              )}
            </div>
          )
        })
      )}
      <h3>Criaturas</h3>
      {s.creatures.length === 0 ? (
        <div className="muted">Nenhuma ainda.</div>
      ) : (
        s.creatures.map((c) => (
          <Bar key={c.look} label={c.label} value={c.danger} bad hint={`perigo associado${c.source === 'observation' ? ' (aprendido observando)' : ''}`} />
        ))
      )}
      <h3>Vocabulário</h3>
      {s.lexicon.length === 0 ? (
        <div className="muted">Nenhum som com significado ainda.</div>
      ) : (
        <table className="beliefs lexicon">
          <thead>
            <tr>
              <th>som</th>
              <th>parece significar</th>
              <th>força</th>
            </tr>
          </thead>
          <tbody>
            {s.lexicon.map((w) => (
              <tr key={w.word} className={w.shared ? '' : 'generalized'}>
                <td className="word">“{w.word}”</td>
                <td>
                  {w.label}
                  {w.shared && <span className="tag">compartilhado</span>}
                </td>
                <td>{w.strength.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.recent.length > 0 && (
        <>
          <h3>Trocas recentes</h3>
          <ul className="episodes">
            {s.recent.map((u, i) => (
              <li key={i}>
                <time>{formatSimTime(timeOf(u.tick)).slice(10)}</time>
                {u.speaker} → {u.hearer}: “{u.word}” <span className="muted">({u.label})</span>{' '}
                <span className={u.success ? 'pos' : u.attended ? '' : 'muted'}>{u.success ? 'entendido' : u.attended ? 'olhou' : 'ignorado'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="footnote">
        Os sons são sílabas sorteadas dentro do universo. A coluna “parece significar” é a legenda do observador: uma
        interpretação do que o som está associado na mente do habitante, não uma tradução.
      </p>
    </div>
  )
}

function Memory({ m }: { m: MindView }) {
  if (!m.episodes.length) return <div className="tab-body muted">Nenhuma lembrança forte ainda.</div>
  return (
    <div className="tab-body">
      <ul className="episodes">
        {m.episodes.map((ep, i) => (
          <li key={i} style={{ opacity: 0.45 + 0.55 * ep.salience }}>
            <time>{formatSimTime(timeOf(ep.tick))}</time>
            <span className={ep.valence < -0.2 ? 'neg' : ep.valence > 0.2 ? 'pos' : ''}>{ep.note}</span>
            {ep.count > 1 && <span className="muted"> ×{ep.count}</span>}
          </li>
        ))}
      </ul>
      <p className="footnote">Lembranças mais fortes aparecem mais nítidas. No sono, episódios parecidos se fundem; os fracos são esquecidos.</p>
    </div>
  )
}

function Development({ m }: { m: MindView }) {
  const s = m.stats
  const hist = m.history
  return (
    <div className="tab-body">
      <h3>Capacidades</h3>
      {m.capacities.map((c) => (
        <div key={c.name} className="capacity">
          <Bar label={c.label} value={c.level} />
          {hist.length > 1 && <Spark values={hist.map((h) => h.capacities[c.name])} />}
        </div>
      ))}
      <p className="footnote">Só aumentam quando a prática dá resultado (achar algo novo, lembrar certo, um plano que chega ao destino).</p>
      <h3>Até agora</h3>
      <dl>
        <dt>refeições</dt>
        <dd>
          {s.eats} <span className="muted">({s.toxicEats} tóxicas)</span>
        </dd>
        <dt>vezes que bebeu</dt>
        <dd>{s.drinks}</dd>
        <dt>mal-estar</dt>
        <dd>{s.sickEpisodes} episódios</dd>
        <dt>planos</dt>
        <dd>
          {s.plansArrived} de {s.plans} chegaram
        </dd>
        <dt>lembranças testadas</dt>
        <dd>
          {s.retrievalHits} de {s.retrievals} certas
        </dd>
        <dt>descobertas</dt>
        <dd>{s.discoveries}</dd>
      </dl>
      <h3>Traços iniciais</h3>
      <div className="traits">
        {Object.entries(m.traits).map(([k, v]) => (
          <span key={k}>
            {TRAIT_LABEL[k] ?? k} {pct(v)}
          </span>
        ))}
      </div>
    </div>
  )
}

const TRAIT_LABEL: Record<string, string> = {
  curiosity: 'curiosidade',
  exploration: 'exploração',
  observation: 'observação',
  planning: 'planejamento',
  sociability: 'sociabilidade',
  learning: 'aprendizagem'
}

function Spark({ values }: { values: number[] }) {
  const w = 120
  const h = 18
  const max = Math.max(1e-6, ...values)
  const min = Math.min(...values)
  const span = Math.max(0.02, max - min)
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - ((v - min) / span) * (h - 2) - 1}`).join(' ')
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}
