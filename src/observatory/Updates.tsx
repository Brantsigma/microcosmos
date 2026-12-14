import { useEffect, useState } from 'react'
import type { UpdateInfo } from '../../app/updates-types.ts'

/**
 * Versão do executável e atualizações vindas do GitHub, no rodapé.
 * Rodando a partir do código (npm run dev) não mostra nada.
 */
export function UpdateStatus() {
  const [info, setInfo] = useState<UpdateInfo>()
  const [panel, setPanel] = useState(false)
  const [later, setLater] = useState<string>()

  useEffect(() => {
    const updates = window.microcosmos.updates
    void updates.get().then(setInfo)
    return updates.onChange(setInfo)
  }, [])

  if (!info || info.state.kind === 'dev') return null
  const s = info.state
  const updates = window.microcosmos.updates

  return (
    <>
      <span className="update-status">
        <span>versão {info.appVersion}</span>
        {s.kind === 'needs-token' && (
          <button className="attention" onClick={() => setPanel(true)} title="Conectar ao GitHub para receber as versões novas sozinho">
            receber atualizações…
          </button>
        )}
        {s.kind === 'checking' && <span>procurando versão nova…</span>}
        {s.kind === 'current' && <span title={`Conferido às ${clock(s.checkedAt)}`}>atualizado</span>}
        {s.kind === 'downloading' && (
          <span>
            baixando {s.version}… {s.percent}%
          </span>
        )}
        {s.kind === 'ready' && (
          <button className="attention" onClick={() => updates.install()} title="Salva o universo, instala e reabre">
            {s.version} pronta · reiniciar
          </button>
        )}
        {s.kind === 'error' &&
          (s.auth ? (
            <button className="attention" onClick={() => setPanel(true)} title={s.message}>
              reconectar ao GitHub…
            </button>
          ) : (
            <button onClick={() => updates.check()} title={s.message}>
              sem atualização agora · tentar de novo
            </button>
          ))}
      </span>

      {s.kind === 'ready' && later !== s.version && (
        <div className="update-toast">
          <div>
            <b>Versão {s.version} baixada.</b> Ela entra quando você reiniciar ou fechar o Microcosmos. O universo é salvo antes.
          </div>
          <div className="actions">
            <button onClick={() => updates.install()}>Reiniciar agora</button>
            <button onClick={() => setLater(s.version)}>Depois</button>
          </div>
        </div>
      )}

      {panel && <TokenPanel authError={s.kind === 'error' && s.auth ? s.message : undefined} onClose={() => setPanel(false)} />}
    </>
  )
}

function clock(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Conexão com o GitHub: uma chave só de leitura, criada uma vez pelo observador. */
function TokenPanel({ authError, onClose }: { authError?: string; onClose: () => void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | undefined>(authError)
  const updates = window.microcosmos.updates

  const connect = async () => {
    setBusy(true)
    setMessage(undefined)
    const result = await updates.setToken(token)
    setBusy(false)
    if (result.ok) onClose()
    else setMessage(result.message)
  }

  return (
    <div className="overlay">
      <div className="panel token-panel">
        <h2>Receber atualizações do GitHub</h2>
        <p>
          O repositório é privado, então o Microcosmos precisa de uma chave de leitura sua para enxergar as versões
          novas. Isso se faz uma vez só.
        </p>
        <ol>
          <li>
            <button className="inline" onClick={() => updates.openTokenPage()}>
              Abra a página do GitHub
            </button>
            . O nome, a validade e a permissão (Contents: Read-only) já vêm preenchidos.
          </li>
          <li>
            Em <b>Repository access</b>, escolha <b>Only select repositories</b> e marque <b>microcosmos</b>.
          </li>
          <li>
            Clique em <b>Generate token</b>, copie a chave e cole aqui:
          </li>
        </ol>
        <input
          type="password"
          value={token}
          autoFocus
          spellCheck={false}
          placeholder="github_pat_…"
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && token.trim() && !busy) void connect()
          }}
        />
        {message && <p className="token-error">{message}</p>}
        <p className="muted small">A chave fica guardada cifrada só neste computador e só permite ler o repositório.</p>
        <div className="actions">
          <button disabled={busy || !token.trim()} onClick={() => void connect()}>
            {busy ? 'Conferindo…' : 'Conectar'}
          </button>
          <button onClick={onClose}>Agora não</button>
        </div>
      </div>
    </div>
  )
}
