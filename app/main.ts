/**
 * Processo principal do Electron: abre a janela do Observatório e o processo
 * de simulação, e faz a ponte entre os dois.
 */
import { app, BrowserWindow, ipcMain, utilityProcess, type UtilityProcess } from 'electron'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FromHost, ToHost } from '../src/sim-host/protocol.ts'
import { log, logFile } from './log.ts'
import { initUpdates, installNow, updateReady } from './updater.ts'

const here = dirname(fileURLToPath(import.meta.url))

/**
 * A pasta de dados é fixa (%APPDATA%\microcosmos no Windows), a mesma do
 * `npm run dev`. Assim o executável abre o mesmo universo que já existia.
 */
app.setPath('userData', join(app.getPath('appData'), 'microcosmos'))

/** Dois programas no mesmo arquivo de universo o corromperiam: só uma janela por vez. */
if (!app.requestSingleInstanceLock()) {
  console.log('O Microcosmos já está aberto. Feche a outra janela antes de abrir de novo.')
  app.exit(0)
}
if (process.platform === 'win32') app.setAppUserModelId('io.github.brantsigma.microcosmos')

let win: BrowserWindow | undefined
let host: UtilityProcess | undefined

/** Depois que a janela fecha, a simulação ainda responde (ao salvar); nada mais vai para a janela. */
function toWindow(channel: string, msg: unknown): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, msg)
}

// Um erro inesperado vai para o registro em vez de travar o programa numa caixa de diálogo.
process.on('uncaughtException', (err) => log('[main] erro não tratado', err))
process.on('unhandledRejection', (err) => log('[main] promessa rejeitada sem tratamento', err))

let quitting = false
/** Fechar para instalar a versão nova (em vez de só sair). */
let installing = false
let finished = false
/** Pedido de universo novo: espera o atual fechar, arquiva o arquivo e abre outro. */
let renewing = false

/**
 * O Experiment 001 vive num arquivo próprio. O universo de teste da fundação
 * (genesis.mcosmos, sem habitantes) fica guardado e não é mais aberto.
 */
function universePath(): string {
  const dir = join(app.getPath('userData'), 'universes')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'experiment-001.mcosmos')
}

/**
 * Guarda o universo atual com a data no nome (nada é apagado) para que o
 * próximo "open" crie um universo novo, com o gerador de terreno atual.
 */
function archiveUniverse(): string | null {
  const path = universePath()
  if (!existsSync(path)) return null
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  const archived = path.replace(/\.mcosmos$/, `-arquivo-${stamp}.mcosmos`)
  renameSync(path, archived)
  for (const side of ['-wal', '-shm']) if (existsSync(path + side)) renameSync(path + side, archived + side)
  return archived
}

function startHost(): UtilityProcess {
  const child = utilityProcess.fork(join(here, 'sim-host.js'), [], { serviceName: 'microcosmos-sim', stdio: 'inherit' })
  child.on('message', (msg: FromHost) => {
    if (process.env.MICROCOSMOS_DEBUG && msg.type !== 'status') console.log('[host]', msg.type)
    if (msg.type === 'error') log('[host] erro:', msg.message)
    if (msg.type === 'closed' && renewing && !quitting) {
      renewing = false
      try {
        const archived = archiveUniverse()
        if (archived) log('[main] universo arquivado em', archived)
      } catch (err) {
        log('[main] falha ao arquivar o universo', err)
        toWindow('host', { type: 'error', message: `Não foi possível arquivar o universo: ${String(err)}` })
      }
      host?.postMessage({ type: 'open', path: universePath() } satisfies ToHost)
      return
    }
    toWindow('host', msg)
    if (msg.type === 'closed' && quitting) finish()
  })
  child.on('exit', (code) => {
    if (quitting) return
    log('[main] o processo de simulação terminou, código', code)
    toWindow('host', { type: 'error', message: `Processo de simulação terminou (código ${code}).` })
  })
  return child
}

/** Salva e fecha o universo; depois sai (ou instala a versão nova e reabre). */
function shutdown(): void {
  if (quitting) return
  quitting = true
  if (!host) return finish()
  host.postMessage({ type: 'close' } satisfies ToHost)
  setTimeout(() => {
    if (finished) return
    log('[main] a simulação não respondeu em 5 s ao fechar; saindo assim mesmo')
    finish()
  }, 5000)
}

function finish(): void {
  if (finished) return
  finished = true
  log(installing ? '[main] universo salvo; instalando a versão nova' : '[main] universo salvo; saindo')
  if (installing) {
    installNow() // fecha o app e roda o instalador em silêncio, que reabre o programa
    setTimeout(() => app.exit(0), 8000)
  } else {
    app.exit(0) // se houver versão nova baixada, ela é instalada agora, ao sair
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    backgroundColor: '#05060a',
    autoHideMenuBar: true,
    title: 'MICROCOSMOS',
    show: false,
    webPreferences: { preload: join(here, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => {
    win = undefined
  })
  win.webContents.on('render-process-gone', (_e, details) => log('[main] a janela caiu:', details.reason, details.exitCode))
  if (process.env.MICROCOSMOS_DEBUG) {
    win.webContents.on('console-message', (e) => console.log(`[renderer:${e.level}]`, e.message))
  }
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(here, '../renderer/index.html'))
}

ipcMain.on('updates:install', () => {
  if (!updateReady() || quitting) return
  installing = true
  shutdown()
})

ipcMain.on('host', (_e, msg: ToHost) => {
  if (msg.type === 'open') host?.postMessage({ type: 'open', path: universePath() } satisfies ToHost)
  else if (msg.type === 'newUniverse') {
    if (renewing) return
    renewing = true
    host?.postMessage({ type: 'close' } satisfies ToHost)
  } else host?.postMessage(msg)
})

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  log(`[main] Microcosmos ${app.getVersion()}${app.isPackaged ? '' : ' (código)'} · dados em ${app.getPath('userData')} · registro em ${logFile()}`)
  host = startHost()
  createWindow()
  initUpdates(() => win)
})

// Fechar a janela = salvar o universo antes de sair. Ele segue "vivendo" pela progressão offline.
app.on('before-quit', (e) => {
  if (quitting || !host) return
  e.preventDefault()
  shutdown()
})

app.on('window-all-closed', () => app.quit())
