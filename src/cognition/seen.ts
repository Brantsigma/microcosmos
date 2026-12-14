import { SIZE } from '../world/terrain.ts'

/** Mapa mental de células vistas: bitmap em palavras de 32 bits (cabe no snapshot). */
export const emptySeen = (): number[] => new Array((SIZE * SIZE) / 32).fill(0)

export function isSeen(seen: readonly number[], cell: number): boolean {
  return ((seen[cell >>> 5]! >>> (cell & 31)) & 1) === 1
}

/** Marca um círculo como visto. Retorna quantas células eram novas. */
export function markCircle(seen: number[], cx: number, cy: number, r: number): number {
  let fresh = 0
  const r2 = r * r
  for (let dy = -r; dy <= r; dy++) {
    const y = cy + dy
    if (y < 0 || y >= SIZE) continue
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r2) continue
      const x = cx + dx
      if (x < 0 || x >= SIZE) continue
      const cell = y * SIZE + x
      const w = cell >>> 5
      const bit = 1 << (cell & 31)
      if ((seen[w]! & bit) === 0) {
        seen[w] = seen[w]! | bit
        fresh++
      }
    }
  }
  return fresh
}

/** Quantas células desconhecidas há num raio (ganho de informação esperado). */
export function unseenAround(seen: readonly number[], cx: number, cy: number, r: number): number {
  let n = 0
  for (let dy = -r; dy <= r; dy += 2) {
    for (let dx = -r; dx <= r; dx += 2) {
      const x = cx + dx
      const y = cy + dy
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue
      if (!isSeen(seen, y * SIZE + x)) n++
    }
  }
  return n
}
