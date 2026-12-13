import { contextBridge, ipcRenderer } from 'electron'
import type { FromHost, ToHost } from '../src/sim-host/protocol.ts'

/** Única porta do Observatório para o universo: enviar comandos e ouvir mensagens. */
const api = {
  send: (msg: ToHost) => ipcRenderer.send('host', msg),
  onMessage: (fn: (msg: FromHost) => void) => {
    const listener = (_e: unknown, msg: FromHost) => fn(msg)
    ipcRenderer.on('host', listener)
    return () => {
      ipcRenderer.off('host', listener)
    }
  }
}

contextBridge.exposeInMainWorld('microcosmos', api)
export type MicrocosmosApi = typeof api
