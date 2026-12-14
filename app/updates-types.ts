/**
 * Estado das atualizações automáticas do executável, como o Observatório vê.
 * Só tipos: este arquivo é importado pelo processo principal, pelo preload e
 * pela interface.
 */
export type UpdateState =
  /** Rodando a partir do código (npm run dev): não há o que atualizar. */
  | { kind: 'dev' }
  /** Sistema sem atualização automática (só o instalador do Windows tem). */
  | { kind: 'unsupported' }
  /** Falta conectar ao GitHub (o repositório é privado). */
  | { kind: 'needs-token' }
  | { kind: 'checking' }
  | { kind: 'current'; checkedAt: number }
  | { kind: 'downloading'; version: string; percent: number }
  /** Versão nova baixada: instala ao fechar, ou na hora se o observador pedir. */
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string; auth: boolean }

export interface UpdateInfo {
  appVersion: string
  state: UpdateState
}

export interface TokenResult {
  ok: boolean
  message?: string
}
