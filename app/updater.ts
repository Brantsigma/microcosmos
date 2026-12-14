/**
 * Atualização automática do executável.
 *
 * A cada atualização do código no GitHub, o GitHub Actions gera um instalador
 * novo e o publica nas releases do repositório (privado). Aqui o app procura
 * essas releases, baixa a versão nova em segundo plano e a instala quando o
 * observador fecha o programa (ou na hora, se ele pedir).
 *
 * Como o repositório é privado, a busca precisa de um token de leitura do
 * GitHub. Ele é colado uma vez no Observatório e guardado cifrado (DPAPI no
 * Windows) só nesta máquina. Ele nunca vai para o código nem para o instalador.
 */
import { app, ipcMain, net, safeStorage, shell, type BrowserWindow } from 'electron'
import updaterModule from 'electron-updater'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from './log.ts'
import type { TokenResult, UpdateInfo, UpdateState } from './updates-types.ts'

export const REPO = { owner: 'Brantsigma', repo: 'microcosmos' } as const
const RELEASES_PAGE = `https://github.com/${REPO.owner}/${REPO.repo}/releases`
/** Página de criação do token, já preenchida: só leitura do conteúdo, validade de um ano. */
const TOKEN_PAGE =
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'Microcosmos - atualizações',
    description: 'Deixa o executável do Microcosmos baixar as versões novas do repositório microcosmos. Só leitura.',
    target_name: REPO.owner,
    expires_in: '366',
    contents: 'read'
  }).toString()

const FIRST_CHECK_DELAY_MS = 4_000
const CHECK_EVERY_MS = 60 * 60 * 1000
const TOKEN_PATTERN = /^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/

/** Fora do Windows não há instalador com atualização; com esta variável a interface pode ser testada. */
const demo = process.env.MICROCOSMOS_UPDATES_DEMO === '1'

let state: UpdateState = { kind: 'dev' }
let windowOf: () => BrowserWindow | undefined = () => undefined
let wired = false
let configured = false
let usingToken = false
let timer: ReturnType<typeof setInterval> | undefined

function supported(): boolean {
  return app.isPackaged && process.platform === 'win32'
}

function updater() {
  return updaterModule.autoUpdater
}

function info(): UpdateInfo {
  return { appVersion: app.getVersion(), state }
}

function setState(next: UpdateState): void {
  state = next
  const win = windowOf()
  if (win && !win.isDestroyed()) win.webContents.send('updates', info())
}

// ---------- token ----------

function tokenFile(): string {
  return join(app.getPath('userData'), 'github-token.bin')
}

function readToken(): string | null {
  try {
    if (!existsSync(tokenFile())) return null
    const raw = readFileSync(tokenFile())
    if (raw.subarray(0, 6).toString('utf8') === 'plain:') return raw.subarray(6).toString('utf8')
    return safeStorage.decryptString(raw)
  } catch (err) {
    log('[updates] não consegui ler o token guardado', err)
    return null
  }
}

function saveToken(token: string): void {
  const data = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(token)
    : Buffer.from(`plain:${token}`, 'utf8')
  writeFileSync(tokenFile(), data, { mode: 0o600 })
}

/** Confere no GitHub se o token enxerga as releases do repositório. */
async function probe(token: string): Promise<TokenResult> {
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO.owner}/${REPO.repo}/releases?per_page=1`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Microcosmos'
      }
    })
    if (res.ok) return { ok: true }
    log('[updates] o GitHub recusou o token:', res.status)
    if (res.status === 401) {
      return { ok: false, message: 'O GitHub não reconheceu esse token. Confira se ele foi copiado inteiro, ou gere outro.' }
    }
    if (res.status === 403 || res.status === 404) {
      return {
        ok: false,
        message:
          'O token existe, mas não enxerga o repositório microcosmos. Na página do token, em "Repository access", ' +
          'escolha "Only select repositories" e marque microcosmos; em "Permissions", "Contents" precisa estar como "Read-only".'
      }
    }
    return { ok: false, message: `O GitHub respondeu com o código ${res.status}. Tente de novo em alguns minutos.` }
  } catch (err) {
    log('[updates] sem conexão ao conferir o token', err)
    return { ok: false, message: 'Não consegui falar com o GitHub agora. Confira a internet e tente de novo.' }
  }
}

// ---------- busca e download ----------

function describe(err: unknown): { message: string; auth: boolean } {
  const e = err as { statusCode?: number; message?: string } | undefined
  const text = String(e?.message ?? err)
  const code = e?.statusCode ?? Number(/HttpError: (\d{3})/.exec(text)?.[1] ?? 0)
  if (code === 401) return { auth: true, message: 'O GitHub recusou o token (ele pode ter expirado). Conecte de novo.' }
  if (code === 403 || code === 404) {
    return { auth: true, message: 'O token não enxerga mais as releases do repositório microcosmos. Conecte de novo.' }
  }
  if (/net::ERR_|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(text)) {
    return { auth: false, message: 'Sem conexão com o GitHub agora. Tento de novo mais tarde.' }
  }
  return { auth: false, message: (text.split('\n')[0] ?? text).slice(0, 240) }
}

function wire(): void {
  if (wired) return
  wired = true
  const u = updater()
  u.logger = {
    info: (m?: unknown) => log('[updater]', m),
    warn: (m?: unknown) => log('[updater] aviso:', m),
    error: (m?: unknown) => log('[updater] erro:', m)
  }
  u.autoDownload = true
  u.autoInstallOnAppQuit = true
  u.allowDowngrade = false
  u.on('checking-for-update', () => {
    if (state.kind !== 'downloading' && state.kind !== 'ready') setState({ kind: 'checking' })
  })
  u.on('update-not-available', () => setState({ kind: 'current', checkedAt: Date.now() }))
  u.on('update-available', (i) => setState({ kind: 'downloading', version: i.version, percent: 0 }))
  u.on('download-progress', (p) => {
    if (state.kind !== 'downloading') return
    const percent = Math.floor(p.percent)
    if (percent !== state.percent) setState({ ...state, percent })
  })
  u.on('update-downloaded', (i) => {
    log('[updates] versão nova pronta:', i.version)
    setState({ kind: 'ready', version: i.version })
  })
  u.on('error', (err) => {
    log('[updates] falha:', err)
    if (state.kind === 'ready') return // a versão baixada continua valendo
    const problem = describe(err)
    // Sem chave, um "não encontrado" quer dizer que o repositório voltou a ser privado.
    if (problem.auth && !usingToken) return setState({ kind: 'needs-token' })
    setState({ kind: 'error', ...problem })
  })
}

/**
 * Repositório público: busca as releases sem chave. Se ele for privado, a busca
 * usa a chave de leitura colada no Observatório.
 */
function configure(token: string | null): void {
  wire()
  usingToken = token !== null
  // O download diferencial acha o .blockmap pelo nome do arquivo na URL; com a
  // chave, as URLs são números da API e ele sempre falharia: baixa inteiro.
  updater().disableDifferentialDownload = usingToken
  updater().setFeedURL(
    token
      ? { provider: 'github', owner: REPO.owner, repo: REPO.repo, private: true, token }
      : { provider: 'github', owner: REPO.owner, repo: REPO.repo }
  )
  configured = true
  if (!timer) timer = setInterval(check, CHECK_EVERY_MS)
}

function check(): void {
  if (!configured) return
  if (state.kind === 'downloading' || state.kind === 'ready') return
  updater()
    .checkForUpdates()
    .catch(() => {
      // o evento 'error' já registrou e avisou a interface
    })
}

/** Há uma versão nova baixada esperando para ser instalada? */
export function updateReady(): boolean {
  return state.kind === 'ready'
}

/** Instala a versão baixada e reabre o programa. Chamar só depois de fechar o universo. */
export function installNow(): void {
  log('[updates] instalando a versão', state.kind === 'ready' ? state.version : '?')
  updater().quitAndInstall(true, true)
}

export function initUpdates(getWindow: () => BrowserWindow | undefined): void {
  windowOf = getWindow

  ipcMain.handle('updates:get', () => info())
  ipcMain.on('updates:check', () => check())
  ipcMain.on('updates:openTokenPage', () => void shell.openExternal(TOKEN_PAGE))
  ipcMain.on('updates:openReleases', () => void shell.openExternal(RELEASES_PAGE))
  ipcMain.handle('updates:setToken', async (_e, raw: unknown): Promise<TokenResult> => {
    const token = String(raw ?? '').trim()
    if (!TOKEN_PATTERN.test(token)) {
      return { ok: false, message: 'Isso não parece um token do GitHub. O token começa com github_pat_.' }
    }
    const result = await probe(token)
    if (!result.ok) return result
    saveToken(token)
    log('[updates] token conectado')
    if (supported()) {
      configure(token)
      setState({ kind: 'checking' })
      check()
    } else {
      setState({ kind: 'current', checkedAt: Date.now() })
    }
    return { ok: true }
  })
  ipcMain.handle('updates:forget', () => {
    rmSync(tokenFile(), { force: true })
    configured = false
    setState({ kind: 'needs-token' })
  })

  if (!supported() && !demo) {
    state = app.isPackaged ? { kind: 'unsupported' } : { kind: 'dev' }
    return
  }
  const token = readToken()
  if (!supported()) {
    state = token ? { kind: 'current', checkedAt: Date.now() } : { kind: 'needs-token' }
    return
  }
  configure(token)
  state = { kind: 'checking' }
  setTimeout(check, FIRST_CHECK_DELAY_MS)
}
