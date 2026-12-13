/**
 * Processo principal do Electron: abre a janela do Observatório e o processo
 * de simulação, e faz a ponte entre os dois.
 */
import { app, BrowserWindow, ipcMain, utilityProcess, type UtilityProcess } from 'electron'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FromHost, ToHost } from '../src/sim-host/protocol.ts'

const here = dirname(fileURLToPath(import.meta.url))

let win: BrowserWindow | undefined
let host: UtilityProcess | undefined
let quitting = false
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
    if (msg.type === 'closed' && renewing && !quitting) {
      renewing = false
      try {
        const archived = archiveUniverse()
        if (archived) console.log('[main] universo arquivado em', archived)
      } catch (err) {
        win?.webContents.send('host', { type: 'error', message: `Não foi possível arquivar o universo: ${String(err)}` })
      }
      host?.postMessage({ type: 'open', path: universePath() } satisfies ToHost)
      return
    }
    win?.webContents.send('host', msg)
    if (msg.type === 'closed' && quitting) app.exit(0)
  })
  child.on('exit', (code) => {
    if (!quitting) win?.webContents.send('host', { type: 'error', message: `Processo de simulação terminou (código ${code}).` })
  })
  return child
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
  if (process.env.MICROCOSMOS_DEBUG) {
    win.webContents.on('console-message', (e) => console.log(`[renderer:${e.level}]`, e.message))
  }
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(here, '../renderer/index.html'))
}

ipcMain.on('host', (_e, msg: ToHost) => {
  if (msg.type === 'open') host?.postMessage({ type: 'open', path: universePath() } satisfies ToHost)
  else if (msg.type === 'newUniverse') {
    if (renewing) return
    renewing = true
    host?.postMessage({ type: 'close' } satisfies ToHost)
  } else host?.postMessage(msg)
})

app.whenReady().then(() => {
  host = startHost()
  createWindow()
})

// Fechar a janela = salvar o universo antes de sair. Ele segue "vivendo" pela progressão offline.
app.on('before-quit', (e) => {
  if (quitting || !host) return
  e.preventDefault()
  quitting = true
  host.postMessage({ type: 'close' } satisfies ToHost)
  setTimeout(() => app.exit(0), 5000) // salvaguarda
})

app.on('window-all-closed', () => app.quit())
