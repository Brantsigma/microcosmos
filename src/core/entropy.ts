import { randomBytes } from 'node:crypto'

/**
 * Semente de um universo novo, tirada da entropia do sistema operacional.
 * Duas execuções do Genesis nunca produzem o mesmo universo (VISION §5).
 */
export function freshSeed(): string {
  return randomBytes(16).toString('hex')
}

export function freshId(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString('hex')}`
}
