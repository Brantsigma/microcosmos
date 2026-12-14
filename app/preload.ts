import { contextBridge, ipcRenderer } from 'electron'
import type { FromHost, ToHost } from '../src/sim-host/protocol.ts'
import type { TokenResult, UpdateInfo } from './updates-types.ts'

/** Única porta do Observatório para o universo: enviar comandos e ouvir mensagens. */
const api = {
  send: (msg: ToHost) => ipcRenderer.send('host', msg),
  onMessage: (fn: (msg: FromHost) => void) => {
    const listener = (_e: unknown, msg: FromHost) => fn(msg)
    ipcRenderer.on('host', listener)
    return () => {
      ipcRenderer.off('host', listener)
    }
  },
  /** Atualizações do executável (releases do GitHub). */
  updates: {
    get: (): Promise<UpdateInfo> => ipcRenderer.invoke('updates:get'),
    onChange: (fn: (info: UpdateInfo) => void) => {
      const listener = (_e: unknown, info: UpdateInfo) => fn(info)
      ipcRenderer.on('updates', listener)
      return () => {
        ipcRenderer.off('updates', listener)
      }
    },
    setToken: (token: string): Promise<TokenResult> => ipcRenderer.invoke('updates:setToken', token),
    check: () => ipcRenderer.send('updates:check'),
    install: () => ipcRenderer.send('updates:install'),
    openTokenPage: () => ipcRenderer.send('updates:openTokenPage'),
    openReleases: () => ipcRenderer.send('updates:openReleases')
  }
}

contextBridge.exposeInMainWorld('microcosmos', api)
export type MicrocosmosApi = typeof api
