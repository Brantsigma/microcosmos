import { idx, inBounds, moveCost, SIZE, type Terrain } from '../world/terrain.ts'
import { isSeen } from './seen.ts'

/**
 * Planejamento de rota sobre o MAPA MENTAL: células nunca vistas têm custo
 * presumido; o que o habitante não viu, ele não sabe se é água funda.
 * O orçamento de busca vem da capacidade de planejamento: quem planeja mal
 * só enxerga parte do caminho e segue o melhor trecho que encontrou.
 */

const UNKNOWN_COST = 1.6
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const

export interface PlanResult {
  path: [number, number][]
  complete: boolean
  expanded: number
}

export function planPath(t: Terrain, seen: readonly number[], from: [number, number], to: [number, number], budget: number): PlanResult {
  const [sx, sy] = from
  const [tx, ty] = to
  if (sx === tx && sy === ty) return { path: [], complete: true, expanded: 0 }
  const start = idx(sx, sy)
  const goal = idx(tx, ty)
  const g = new Map<number, number>([[start, 0]])
  const parent = new Map<number, number>()
  const h = (c: number) => {
    const x = c % SIZE
    const y = (c - x) / SIZE
    return Math.hypot(x - tx, y - ty)
  }
  // Fila de prioridade simples (heap binário).
  const heap: [number, number][] = [[h(start), start]]
  const push = (f: number, c: number) => {
    heap.push([f, c])
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p]![0] <= heap[i]![0]) break
      ;[heap[p], heap[i]] = [heap[i]!, heap[p]!]
      i = p
    }
  }
  const pop = (): [number, number] => {
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i]!, heap[m]!]
        i = m
      }
    }
    return top
  }
  const closed = new Set<number>()
  let best = start
  let bestH = h(start)
  let expanded = 0
  while (heap.length && expanded < budget) {
    const [, c] = pop()
    if (closed.has(c)) continue
    closed.add(c)
    expanded++
    if (c === goal) return { path: build(parent, goal), complete: true, expanded }
    const hc = h(c)
    if (hc < bestH) {
      bestH = hc
      best = c
    }
    const cx = c % SIZE
    const cy = (c - cx) / SIZE
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx
      const ny = cy + dy
      if (!inBounds(nx, ny)) continue
      const n = idx(nx, ny)
      if (closed.has(n)) continue
      const cost = isSeen(seen, n) ? moveCost(t, nx, ny) : UNKNOWN_COST
      if (!Number.isFinite(cost)) continue
      const step = cost * (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1)
      const ng = g.get(c)! + step
      if (ng < (g.get(n) ?? Infinity)) {
        g.set(n, ng)
        parent.set(n, c)
        push(ng + h(n), n)
      }
    }
  }
  return { path: best === start ? [] : build(parent, best), complete: false, expanded }
}

function build(parent: Map<number, number>, end: number): [number, number][] {
  const out: [number, number][] = []
  let c: number | undefined = end
  while (c !== undefined && parent.has(c)) {
    const x = c % SIZE
    out.push([x, (c - x) / SIZE])
    c = parent.get(c)
  }
  return out.reverse()
}
