import { Rng } from '../core/rng.ts'
import { clamp, smoothstep, ValueNoise } from './noise.ts'
import { Biome, idx, inBounds, SIZE, WATER_LEVEL, type Cell, type Landmark, type Terrain } from './terrain.ts'

/**
 * Terreno v2: um vale com geografia composta (Experiment 001, direção de arte).
 *
 *   planalto rochoso ─ cachoeira ─ vale de colinas ─ rio sinuoso ─ lago ─ saída
 *            │                         │
 *       mirante na borda         afluente vindo de uma nascente lateral
 *
 * Além do relevo: lagoas em depressões, alagados na entrada do lago, florestas
 * com densidades diferentes, clareiras, trilhas de bicho ligando água, campos
 * e o planalto, e alguns lugares marcantes (árvore antiga, mirante, cachoeira).
 *
 * O rio atravessa o mapa de borda a borda (vem de fora, das montanhas): o
 * encontro de Adam e Eve continua exigindo atravessar água.
 */

interface RiverPoint {
  x: number
  y: number
  /** Nível da água (altura normalizada). */
  level: number
  width: number
  /** Direção da correnteza. */
  dx: number
  dy: number
  /** Largura do vale escavado em volta. */
  valley: number
}

export function generateTerrainV2(seed: string): Terrain {
  const N = SIZE
  const rng = Rng.fromSeed(seed, 'world:terrain:v2')
  const warpN = new ValueNoise(`${seed}:v2:warp`)
  const hillN = new ValueNoise(`${seed}:v2:hills`)
  const ridgeN = new ValueNoise(`${seed}:v2:ridge`)
  const detailN = new ValueNoise(`${seed}:v2:detail`)
  const forestN = new ValueNoise(`${seed}:v2:forest`)
  const riverN = new ValueNoise(`${seed}:v2:river`)
  const mountainEdge = rng.int(0, 4) as 0 | 1 | 2 | 3

  // (u, v): u segue o rio, do planalto até a borda oposta; v é lateral.
  const toXY = (u: number, v: number): [number, number] => {
    switch (mountainEdge) {
      case 0:
        return [v, u]
      case 1:
        return [N - 1 - u, v]
      case 2:
        return [v, N - 1 - u]
      default:
        return [u, v]
    }
  }
  const toUV = (x: number, y: number): [number, number] => {
    switch (mountainEdge) {
      case 0:
        return [y, x]
      case 1:
        return [N - 1 - x, y]
      case 2:
        return [N - 1 - y, x]
      default:
        return [x, y]
    }
  }

  // ── 1. Relevo base ──
  const plateauEdge = rng.range(0.24, 0.3) // fração de u onde o planalto termina
  const lakeU = rng.range(0.66, 0.76) * N
  const height = new Float32Array(N * N)
  const plateau = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y)
      const [u, v] = toUV(x, y)
      const un = u / N
      const wx = x + (warpN.fbm(x / 38, y / 38, 3) - 0.5) * 26
      const wy = y + (warpN.fbm(x / 38 + 50, y / 38 + 50, 3) - 0.5) * 26
      const hills = hillN.fbm(wx / 28, wy / 28, 5)
      let h = 0.33 + 0.34 * (hills - 0.5)
      // Planalto com borda irregular: uma escarpa de poucas células.
      // Borda recortada: lóbulos grandes, reentrâncias e alguns trechos de rampa suave.
      const edge = plateauEdge + 0.22 * (ridgeN.fbm(v / 34, 3.3, 3) - 0.5) + 0.06 * (ridgeN.sample(v / 7, 8.1) - 0.5)
      const ramp = 0.02 + 0.05 * smoothstep(0.55, 0.8, ridgeN.sample(v / 26, 21.7))
      const p = smoothstep(edge + ramp, edge - ramp, un)
      plateau[i] = p
      const top = 0.68 + 0.14 * ridgeN.fbm(x / 16, y / 16, 4)
      h = h + (top - h) * p
      // Colinas que fecham o vale nas bordas (exceto onde o rio sai).
      const border = Math.min(v, N - 1 - v, u) / N
      h += smoothstep(0.14, 0, border) * 0.16 * (0.6 + 0.4 * detailN.sample(x / 9, y / 9))
      // Bacia baixa em volta do lago.
      h -= 0.07 * Math.exp(-((u - lakeU) ** 2 + ((v - N / 2) * 0.6) ** 2) / (N * N * 0.03))
      h += (detailN.fbm(x / 6, y / 6, 3) - 0.5) * 0.025
      height[i] = h
    }
  }

  // ── 2. Rio principal: vem de fora, cruza o planalto, cai na cachoeira, serpenteia até o lago e sai ──
  const amp = N * rng.range(0.1, 0.15)
  const f1 = rng.range(1.4, 2.1)
  const f2 = rng.range(3.2, 4.4)
  const ph1 = rng.range(0, Math.PI * 2)
  const ph2 = rng.range(0, Math.PI * 2)
  const center = (u: number) => {
    const un = u / N
    const meander = smoothstep(plateauEdge * 0.7, plateauEdge + 0.1, un) // calmo no planalto
    return (
      N * 0.5 +
      (amp * Math.sin(un * Math.PI * f1 + ph1) + amp * 0.35 * Math.sin(un * Math.PI * f2 + ph2)) * (0.35 + 0.65 * meander) +
      (riverN.fbm(u / 22, 1.7, 3) - 0.5) * N * 0.08
    )
  }
  const fallU = plateauEdge * N
  const lowTop = WATER_LEVEL + 0.07
  const levelAt = (u: number) => {
    if (u < fallU - 2) return 0.66 - 0.04 * (u / fallU) // planalto: desce devagar
    if (u < fallU + 2) {
      const k = (u - (fallU - 2)) / 4
      return 0.66 - 0.04 + (lowTop - 0.62) * k // cachoeira: queda brusca
    }
    if (u < lakeU) return lowTop - (lowTop - WATER_LEVEL) * ((u - fallU - 2) / (lakeU - fallU - 2))
    return WATER_LEVEL - 0.012 * ((u - lakeU) / (N - lakeU))
  }
  const river: RiverPoint[] = []
  for (let u = -2; u <= N + 2; u += 0.35) {
    const v = center(u)
    const [x, y] = toXY(u, v)
    const [x2, y2] = toXY(u + 0.35, center(u + 0.35))
    const len = Math.hypot(x2 - x, y2 - y) || 1
    const un = u / N
    const width = un < plateauEdge ? 0.9 : 1.25 + 1.0 * smoothstep(plateauEdge, 1, un)
    river.push({ x, y, level: levelAt(u), width, dx: (x2 - x) / len, dy: (y2 - y) / len, valley: un < plateauEdge ? 4 : 7 + 3 * smoothstep(0.3, 0.9, un) })
  }

  // ── 3. Afluente: nasce numa encosta lateral e encontra o rio ──
  const joinU = rng.range(0.44, 0.58) * N
  const side = rng.chance(0.5) ? 1 : -1
  const startU = joinU - rng.range(14, 24)
  const startV = N / 2 + side * N * rng.range(0.34, 0.42)
  const joinV = center(joinU)
  const ctrlU = (startU + joinU) / 2 + rng.range(-8, 8)
  const ctrlV = (startV + joinV) / 2 + side * rng.range(6, 14)
  const stream: RiverPoint[] = []
  const startLevel = (() => {
    const [sx, sy] = toXY(startU, startV)
    return Math.max(height[idx(clampI(sx), clampI(sy))]! - 0.03, levelAt(joinU) + 0.06)
  })()
  const steps = 160
  const wiggles = rng.range(2.5, 4)
  const wigglePhase = rng.range(0, Math.PI * 2)
  let prev: [number, number] | null = null
  for (let k = 0; k <= steps; k++) {
    const s = k / steps
    const u = (1 - s) ** 2 * startU + 2 * (1 - s) * s * ctrlU + s * s * joinU
    const wiggle = Math.sin(s * Math.PI * wiggles + wigglePhase) * 5.5 + (riverN.fbm(s * 7, 9.1, 2) - 0.5) * 7
    const v = (1 - s) ** 2 * startV + 2 * (1 - s) * s * ctrlV + s * s * joinV + wiggle * Math.sin(Math.PI * s)
    const [x, y] = toXY(u, v)
    const [dx, dy] = prev ? [x - prev[0], y - prev[1]] : [0, 0]
    const len = Math.hypot(dx, dy) || 1
    stream.push({ x, y, level: startLevel + (levelAt(joinU) - startLevel) * s, width: 0.7, dx: dx / len, dy: dy / len, valley: 4.5 })
    prev = [x, y]
  }

  // Distância de cada célula ao curso d'água mais próximo (rasterização das linhas).
  const dist = new Float32Array(N * N).fill(Infinity)
  const near = new Int32Array(N * N).fill(-1)
  const lines = [...river, ...stream]
  lines.forEach((pt, k) => {
    const r = Math.ceil(pt.valley * 3)
    const x0 = Math.floor(pt.x)
    const y0 = Math.floor(pt.y)
    for (let y = y0 - r; y <= y0 + r; y++) {
      for (let x = x0 - r; x <= x0 + r; x++) {
        if (!inBounds(x, y)) continue
        const d = Math.hypot(x - pt.x, y - pt.y)
        const i = idx(x, y)
        // Normalizada pela largura do vale, para o afluente não "ganhar" do rio.
        if (d / pt.valley < dist[i]! / (near[i]! >= 0 ? lines[near[i]!]!.valley : 1)) {
          dist[i] = d
          near[i] = k
        }
      }
    }
  })

  // ── 4. Lago no curso do rio e lagoas em depressões ──
  const lakeV = center(lakeU)
  const [lakeX, lakeY] = toXY(lakeU, lakeV)
  const lakeR = rng.range(6.5, 9)
  const lakeStretch = rng.range(1.2, 1.6)
  const lakeAngle = rng.range(0, Math.PI)
  const lakeShape = (x: number, y: number) => {
    const dx = x - lakeX
    const dy = y - lakeY
    const a = Math.cos(lakeAngle) * dx + Math.sin(lakeAngle) * dy
    const b = -Math.sin(lakeAngle) * dx + Math.cos(lakeAngle) * dy
    const ang = Math.atan2(b, a)
    const wobble = 0.78 + 0.4 * detailN.sample(Math.cos(ang) * 2 + 7, Math.sin(ang) * 2 + 7)
    return Math.hypot(a / lakeStretch, b) / (lakeR * wobble)
  }

  const ponds: { x: number; y: number; r: number; level: number }[] = []
  for (let attempt = 0; attempt < 400 && ponds.length < 2; attempt++) {
    const x = rng.int(12, N - 12)
    const y = rng.int(12, N - 12)
    const i = idx(x, y)
    if (plateau[i]! > 0.3 || dist[i]! < 14 || lakeShape(x, y) < 2.2) continue
    if (ponds.some((p) => Math.hypot(p.x - x, p.y - y) < 30)) continue
    const r = rng.range(2.2, 3.4)
    ponds.push({ x, y, r, level: height[i]! - 0.035 })
  }

  const water = new Uint8Array(N * N) // 0 terra, 1 rasa, 2 funda
  const waterLevel = new Float32Array(N * N)
  const flow = new Float32Array(N * N * 2)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y)
      let h = height[i]!
      const k = near[i]!
      if (k >= 0) {
        const pt = lines[k]!
        const d = dist[i]!
        // Vale escavado pelo rio.
        h = h - (h - (pt.level + 0.035)) * Math.exp(-d / pt.valley) * 0.88
        if (d <= pt.width) {
          water[i] = 1
          waterLevel[i] = pt.level
          flow[i * 2] = pt.dx
          flow[i * 2 + 1] = pt.dy
        }
      }
      const l = lakeShape(x, y)
      if (l < 2) h = h - (h - (WATER_LEVEL + 0.03)) * smoothstep(2, 1, l)
      if (l <= 1) {
        water[i] = l < 0.5 ? 2 : 1
        waterLevel[i] = WATER_LEVEL
        flow[i * 2] = flow[i * 2]! * 0.2
        flow[i * 2 + 1] = flow[i * 2 + 1]! * 0.2
      }
      for (const p of ponds) {
        const d = Math.hypot(x - p.x, y - p.y) / (p.r * (0.8 + 0.35 * detailN.sample(x / 3 + 30, y / 3 + 30)))
        if (d < 2.2) h = h - (h - (p.level + 0.02)) * smoothstep(2.2, 1, d)
        if (d <= 1 && !water[i]) {
          water[i] = 1
          waterLevel[i] = p.level
        }
      }
      if (water[i]) h = waterLevel[i]! - (water[i] === 2 ? 0.08 : 0.018)
      else h = Math.max(h, WATER_LEVEL + 0.012)
      height[i] = h
    }
  }
  // Cachoeira: onde o nível cai bruscamente, a água é funda e intransponível.
  for (let i = 0; i < N * N; i++) {
    if (!water[i]) continue
    const x = i % N
    const y = (i - x) / N
    let drop = 0
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const j = idx(clampI(x + dx), clampI(y + dy))
      if (water[j]) drop = Math.max(drop, Math.abs(waterLevel[i]! - waterLevel[j]!))
    }
    if (drop > 0.05) water[i] = 2
  }

  // ── 5. Distância até a água, umidade, inclinação ──
  const waterDistance = bfsDistance(water)
  const slope = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = height[idx(clampI(x + 1), y)]! - height[idx(clampI(x - 1), y)]!
      const gy = height[idx(x, clampI(y + 1))]! - height[idx(x, clampI(y - 1))]!
      slope[idx(x, y)] = Math.hypot(gx, gy) / 2
    }
  }
  const moisture = new Float32Array(N * N)
  for (let i = 0; i < N * N; i++) {
    const x = i % N
    const y = (i - x) / N
    moisture[i] = clamp(1 - waterDistance[i]! / 22, 0, 1) * 0.6 + 0.4 * forestN.fbm(x / 13 + 40, y / 13 + 40, 3)
  }

  // ── 6. Copa: florestas densas, bosques abertos, clareiras ──
  const canopy = new Float32Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y)
      const f = forestN.fbm(x / 15, y / 15, 4)
      let c = (f - 0.5) * 2.2 + 0.5 + moisture[i]! * 0.35 - 0.12
      c -= plateau[i]! * 0.25 // o alto é mais aberto e pedregoso
      c -= slope[i]! * 6
      canopy[i] = clamp(c, 0, 1)
    }
  }
  const landmarks: Landmark[] = []
  // Clareiras dentro da mata (lugares de descanso visual e encontro).
  for (let attempt = 0, made = 0; attempt < 600 && made < 4; attempt++) {
    const x = rng.int(10, N - 10)
    const y = rng.int(10, N - 10)
    const i = idx(x, y)
    if (canopy[i]! < 0.65 || water[i] || waterDistance[i]! < 4 || plateau[i]! > 0.5) continue
    if (landmarks.some((l) => Math.hypot(l.x - x, l.y - y) < 22)) continue
    const r = rng.range(3, 5.5)
    carve(canopy, x, y, r, detailN)
    landmarks.push({ kind: 'clearing', x, y, r })
    made++
  }

  // ── 7. Biomas ──
  const biome = new Uint8Array(N * N)
  for (let i = 0; i < N * N; i++) {
    const h = height[i]!
    let b: Biome
    if (water[i] === 2) b = Biome.DeepWater
    else if (water[i] === 1) b = Biome.ShallowWater
    else if (slope[i]! > 0.034 || h > 0.86) b = Biome.Rock
    else if (waterDistance[i]! <= 3 && moisture[i]! > 0.62 && h < 0.4 && plateau[i]! < 0.2 && marshy(i, detailN)) b = Biome.Marsh
    else if (waterDistance[i]! <= 1) b = Biome.Shore
    else if (canopy[i]! > 0.56) b = Biome.Forest
    else b = Biome.Grass
    biome[i] = b
  }

  // ── 8. Lugares marcantes ──
  const fall = river.reduce(
    (best, pt, k) => {
      const next = river[Math.min(river.length - 1, k + 3)]!
      const drop = pt.level - next.level
      return drop > best.drop ? { drop, x: Math.round(pt.x), y: Math.round(pt.y) } : best
    },
    { drop: 0, x: 0, y: 0 }
  )
  if (fall.drop > 0.05) landmarks.push({ kind: 'waterfall', x: fall.x, y: fall.y, r: 2 })
  // Mirante: ponto mais alto perto da borda do planalto, com vista para o vale.
  let look = { x: -1, y: -1, h: 0 }
  for (let i = 0; i < N * N; i++) {
    const p = plateau[i]!
    if (p < 0.6 || p > 0.97 || water[i] || waterDistance[i]! < 4) continue
    if (height[i]! > look.h) look = { x: i % N, y: Math.floor(i / N), h: height[i]! }
  }
  if (look.x >= 0) landmarks.push({ kind: 'lookout', x: look.x, y: look.y, r: 2 })
  // Árvore antiga: sozinha no alto de uma colina baixa, num campo.
  let tree = { x: -1, y: -1, score: -Infinity }
  for (let y = 8; y < N - 8; y += 2) {
    for (let x = 8; x < N - 8; x += 2) {
      const i = idx(x, y)
      if (water[i] || plateau[i]! > 0.2 || waterDistance[i]! < 7 || biome[i] === Biome.Rock) continue
      const score = height[i]! * 4 - canopy[i]! - (landmarks.some((l) => Math.hypot(l.x - x, l.y - y) < 18) ? 5 : 0)
      if (score > tree.score) tree = { x, y, score }
    }
  }
  if (tree.x >= 0) {
    carve(canopy, tree.x, tree.y, 4, detailN)
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const j = idx(clampI(tree.x + dx), clampI(tree.y + dy))
      if (biome[j] === Biome.Forest && Math.hypot(dx, dy) <= 3.5) biome[j] = Biome.Grass
    }
    landmarks.push({ kind: 'ancient-tree', x: tree.x, y: tree.y, r: 3 })
  }
  ponds.forEach((p, k) => landmarks.push({ kind: 'pond', x: p.x, y: p.y, r: p.r, hidden: k === 0 }))
  landmarks.push({ kind: 'lake', x: Math.round(lakeX), y: Math.round(lakeY), r: lakeR })
  // Pedras grandes espalhadas num campo (blocos que rolaram do planalto).
  for (let attempt = 0, made = 0; attempt < 300 && made < 2; attempt++) {
    const x = rng.int(10, N - 10)
    const y = rng.int(10, N - 10)
    const i = idx(x, y)
    if (biome[i] !== Biome.Grass || plateau[i]! > 0.3 || landmarks.some((l) => Math.hypot(l.x - x, l.y - y) < 16)) continue
    landmarks.push({ kind: 'boulders', x, y, r: rng.range(2, 3.5) })
    made++
  }

  // ── 9. Lados do rio e pontos de surgimento ──
  const riverSide = new Int8Array(N * N)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [u, v] = toUV(x, y)
      riverSide[idx(x, y)] = v < center(u) ? -1 : 1
    }
  }
  const spawns = chooseSpawnsV2(rng, { height, biome, waterDistance, riverSide, plateau }, toUV)

  // ── 10. Trilhas de bicho: caminhos de menor esforço entre água, campos e lugares marcantes ──
  const trail = new Uint8Array(N * N)
  const trails: Cell[][] = []
  const stops: Cell[] = [...landmarks.filter((l) => l.kind !== 'lake').map((l) => ({ x: l.x, y: l.y })), ...spawns]
  // Margens do lago: dois pontos de bebida.
  for (const a of [0, Math.PI]) {
    const p = shoreNear(Math.round(lakeX + Math.cos(lakeAngle + a) * lakeR * 1.6), Math.round(lakeY + Math.sin(lakeAngle + a) * lakeR * 1.6), water)
    if (p) stops.push(p)
  }
  const cost = (i: number) => {
    if (water[i] === 2) return Infinity
    let c = 1 + slope[i]! * 90 + canopy[i]! * 0.8
    if (water[i]) c += 7
    if (biome[i] === Biome.Marsh) c += 2
    if (trail[i]) c *= 0.55 // trilhas se juntam
    return c
  }
  const usable = stops.filter((s) => inBounds(s.x, s.y) && water[idx(s.x, s.y)] !== 2)
  // Árvore geradora mínima (Prim) pela distância em linha reta, depois o caminho real.
  const linked = [usable[0]!]
  const rest = usable.slice(1)
  while (rest.length) {
    let bi = 0
    let bj = 0
    let bd = Infinity
    rest.forEach((r, i) =>
      linked.forEach((l, j) => {
        const d = Math.hypot(r.x - l.x, r.y - l.y)
        if (d < bd) {
          bd = d
          bi = i
          bj = j
        }
      })
    )
    const from = rest.splice(bi, 1)[0]!
    const path = cheapestPath(from, linked[bj]!, cost)
    if (path.length) {
      trails.push(path)
      for (const c of path) if (!water[idx(c.x, c.y)]) trail[idx(c.x, c.y)] = 1
    }
    linked.push(from)
  }

  return {
    seed,
    version: 2,
    size: N,
    height,
    biome,
    waterDistance,
    moisture,
    riverSide,
    spawns,
    mountainEdge,
    waterLevel,
    flow,
    canopy,
    trail,
    trails,
    landmarks
  }
}

const clampI = (v: number) => Math.max(0, Math.min(SIZE - 1, Math.round(v)))

function carve(canopy: Float32Array, cx: number, cy: number, r: number, n: ValueNoise): void {
  for (let y = Math.floor(cy - r * 1.6); y <= cy + r * 1.6; y++) {
    for (let x = Math.floor(cx - r * 1.6); x <= cx + r * 1.6; x++) {
      if (!inBounds(x, y)) continue
      const d = Math.hypot(x - cx, y - cy) / (r * (0.8 + 0.4 * n.sample(x / 3, y / 3)))
      const i = idx(x, y)
      canopy[i] = canopy[i]! * smoothstep(0.7, 1.5, d)
    }
  }
}

function marshy(i: number, n: ValueNoise): boolean {
  const x = i % SIZE
  const y = (i - x) / SIZE
  return n.fbm(x / 5 + 90, y / 5 + 90, 2) > 0.45
}

function bfsDistance(water: Uint8Array): Uint16Array {
  const N = SIZE
  const out = new Uint16Array(N * N).fill(0xffff)
  const queue = new Int32Array(N * N)
  let head = 0
  let tail = 0
  for (let i = 0; i < N * N; i++) {
    if (water[i]) {
      out[i] = 0
      queue[tail++] = i
    }
  }
  while (head < tail) {
    const i = queue[head++]!
    const x = i % N
    const y = (i - x) / N
    const d = out[i]! + 1
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      if (!inBounds(nx, ny)) continue
      const j = idx(nx, ny)
      if (out[j]! > d) {
        out[j] = d
        queue[tail++] = j
      }
    }
  }
  return out
}

function shoreNear(x: number, y: number, water: Uint8Array): Cell | null {
  for (let r = 0; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (!inBounds(nx, ny) || water[idx(nx, ny)]) continue
        // Terra encostada na água.
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => inBounds(nx + a!, ny + b!) && water[idx(nx + a!, ny + b!)])) return { x: nx, y: ny }
      }
    }
  }
  return null
}

/** Dijkstra simples (grade pequena: 16 mil células). */
function cheapestPath(from: Cell, to: Cell, cost: (i: number) => number): Cell[] {
  const N = SIZE
  const g = new Float32Array(N * N).fill(Infinity)
  const prev = new Int32Array(N * N).fill(-1)
  const start = idx(from.x, from.y)
  const goal = idx(to.x, to.y)
  g[start] = 0
  // Fila de prioridade binária.
  const heap: number[] = [start]
  const push = (i: number) => {
    heap.push(i)
    let k = heap.length - 1
    while (k > 0) {
      const p = (k - 1) >> 1
      if (g[heap[p]!]! <= g[heap[k]!]!) break
      ;[heap[p], heap[k]] = [heap[k]!, heap[p]!]
      k = p
    }
  }
  const pop = () => {
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let k = 0
      for (;;) {
        const l = k * 2 + 1
        const r = l + 1
        let m = k
        if (l < heap.length && g[heap[l]!]! < g[heap[m]!]!) m = l
        if (r < heap.length && g[heap[r]!]! < g[heap[m]!]!) m = r
        if (m === k) break
        ;[heap[m], heap[k]] = [heap[k]!, heap[m]!]
        k = m
      }
    }
    return top
  }
  const done = new Uint8Array(N * N)
  while (heap.length) {
    const i = pop()
    if (done[i]) continue
    done[i] = 1
    if (i === goal) break
    const x = i % N
    const y = (i - x) / N
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const nx = x + dx
      const ny = y + dy
      if (!inBounds(nx, ny)) continue
      const j = idx(nx, ny)
      const c = cost(j)
      if (!Number.isFinite(c)) continue
      const ng = g[i]! + c * (dx && dy ? Math.SQRT2 : 1)
      if (ng < g[j]!) {
        g[j] = ng
        prev[j] = i
        push(j)
      }
    }
  }
  if (prev[goal] === -1 && goal !== start) return []
  const path: Cell[] = []
  for (let i = goal; i !== -1; i = prev[i]!) path.push({ x: i % N, y: Math.floor(i / N) })
  return path.reverse()
}

function chooseSpawnsV2(
  rng: Rng,
  t: Pick<Terrain, 'height' | 'biome' | 'waterDistance' | 'riverSide'> & { plateau: Float32Array },
  toUV: (x: number, y: number) => [number, number]
): [Cell, Cell] {
  const N = SIZE
  const candidates = (side: number, uMin: number, uMax: number, strict: boolean) => {
    const out: Cell[] = []
    for (let y = 3; y < N - 3; y++) {
      for (let x = 3; x < N - 3; x++) {
        const i = idx(x, y)
        const [u] = toUV(x, y)
        if (t.riverSide[i] !== side || u < uMin || u > uMax) continue
        if (t.biome[i] !== Biome.Grass || t.plateau[i]! > 0.1) continue
        const wd = t.waterDistance[i]!
        if (strict && (wd < 6 || wd > 22 || t.height[i]! > 0.6)) continue
        out.push({ x, y })
      }
    }
    return out
  }
  for (const strict of [true, false]) {
    const a = candidates(-1, N * 0.3, N * 0.7, strict)
    const b = candidates(1, N * 0.35, N * 0.9, strict)
    if (a.length === 0 || b.length === 0) continue
    for (let attempt = 0; attempt < 200; attempt++) {
      const ca = rng.pick(a)
      const cb = rng.pick(b)
      if (Math.hypot(ca.x - cb.x, ca.y - cb.y) >= (strict ? 45 : 30)) return [ca, cb]
    }
  }
  const grass: Cell[] = []
  for (let i = 0; i < N * N; i++) if (t.biome[i] === Biome.Grass) grass.push({ x: i % N, y: Math.floor(i / N) })
  return [grass[0]!, grass[grass.length - 1]!]
}
