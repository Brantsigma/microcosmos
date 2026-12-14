/**
 * Registro do processo principal em userData/logs/main.log. No executável não
 * há terminal; quando algo dá errado, este arquivo diz o quê.
 */
import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_BYTES = 1_000_000
let file: string | undefined

function format(part: unknown): string {
  if (part instanceof Error) return part.stack ?? part.message
  if (typeof part === 'string') return part
  try {
    return JSON.stringify(part)
  } catch {
    return String(part)
  }
}

export function logFile(): string {
  if (!file) {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    file = join(dir, 'main.log')
    try {
      if (statSync(file).size > MAX_BYTES) renameSync(file, `${file}.old`)
    } catch {
      // ainda não existe
    }
  }
  return file
}

export function log(...parts: unknown[]): void {
  try {
    appendFileSync(logFile(), `${new Date().toISOString()} ${parts.map(format).join(' ')}\n`)
  } catch {
    // o registro nunca derruba o app
  }
  if (!app.isPackaged) console.log(...parts)
}
