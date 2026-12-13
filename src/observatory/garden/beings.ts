import * as THREE from 'three'
import type { AnimalView, BeingView } from '../../sim-host/protocol.ts'
import { ACTION_LABEL } from '../../simulation/observer.ts'
import type { Terrain } from '../../world/terrain.ts'
import { surfaceY, waterY } from './space.ts'

/**
 * Habitantes no jardim: humanoides estilizados low-poly (não robôs), na mesma
 * linguagem visual do terreno. Só desenha o que o estado diz; a animação é
 * interpolação visual entre ticks e não afeta a simulação.
 */

/** Escala visual: maior que o real (1 célula = 8 m) para ser legível na maquete. */
const FIGURE_SCALE = 1.45

interface Look {
  skin: number
  hair: number
  wrap: number
  longHair: boolean
}

const LOOKS: Record<string, Look> = {
  E001: { skin: 0xa8714a, hair: 0x2e1d12, wrap: 0x6b5a3a, longHair: false },
  E002: { skin: 0xc48a5e, hair: 0x4a2a17, wrap: 0x7a6a45, longHair: true }
}
const DEFAULT_LOOK: Look = { skin: 0xb07a52, hair: 0x3b2618, wrap: 0x6b5a3a, longHair: false }

const mat = (hex: number) => new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness: 0.85 })

class Figure {
  readonly root = new THREE.Group()
  /** Postura (deitar, sentar, inclinar) sem mexer na posição no mapa. */
  private readonly pose = new THREE.Group()
  private readonly legL: THREE.Mesh
  private readonly legR: THREE.Mesh
  private readonly armL: THREE.Mesh
  private readonly armR: THREE.Mesh
  private readonly torso: THREE.Group
  private readonly materials: THREE.MeshStandardMaterial[] = []
  readonly label: HTMLDivElement
  /** Posição exibida (interpolada) em células. */
  readonly shown = new THREE.Vector2()
  readonly goal = new THREE.Vector2()
  private facing = 0
  private targetFacing = 0
  private walkPhase = 0
  private t = 0
  private saidTick = -1
  /** Tempo real (s) restante para mostrar o balão e o gesto. */
  private speech = 0
  private readonly seedPhase: number
  view: BeingView

  constructor(view: BeingView, labels: HTMLElement, onClick: () => void) {
    this.view = view
    this.seedPhase = [...view.id].reduce((a, c) => a + c.charCodeAt(0), 0) * 1.37
    const look = LOOKS[view.id] ?? DEFAULT_LOOK
    const skin = mat(look.skin)
    const hair = mat(look.hair)
    const wrap = mat(look.wrap)
    this.materials.push(skin, hair, wrap)

    const limb = (r1: number, r2: number, len: number, m: THREE.Material) => {
      const g = new THREE.CylinderGeometry(r1, r2, len, 5).translate(0, -len / 2, 0)
      const mesh = new THREE.Mesh(g, m)
      mesh.castShadow = true
      return mesh
    }
    this.legL = limb(0.062, 0.048, 0.47, skin)
    this.legR = limb(0.062, 0.048, 0.47, skin)
    this.legL.position.set(-0.07, 0.47, 0)
    this.legR.position.set(0.07, 0.47, 0)

    this.torso = new THREE.Group()
    this.torso.position.y = 0.47
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.1, 0.42, 6).translate(0, 0.21, 0), skin)
    chest.castShadow = true
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.125, 0.11, 6).translate(0, 0.02, 0), wrap)
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 1), skin)
    head.position.y = 0.56
    head.castShadow = true
    const hairCap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.122, 1), hair)
    hairCap.scale.set(1, 0.62, 1)
    hairCap.position.set(0, 0.6, -0.018)
    this.torso.add(chest, band, head, hairCap)
    if (look.longHair) {
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.075, 0.3, 6).translate(0, -0.15, 0), hair)
      tail.position.set(0, 0.62, -0.06)
      tail.rotation.x = 0.12
      tail.castShadow = true
      this.torso.add(tail)
    }
    this.armL = limb(0.042, 0.036, 0.4, skin)
    this.armR = limb(0.042, 0.036, 0.4, skin)
    this.armL.position.set(-0.17, 0.39, 0)
    this.armR.position.set(0.17, 0.39, 0)
    this.torso.add(this.armL, this.armR)

    this.pose.add(this.legL, this.legR, this.torso)
    this.pose.scale.setScalar(FIGURE_SCALE)
    this.root.add(this.pose)
    this.root.userData.beingId = view.id

    this.label = document.createElement('div')
    this.label.className = 'being-label'
    this.label.addEventListener('click', (e) => {
      e.stopPropagation()
      onClick()
    })
    labels.appendChild(this.label)

    this.shown.set(view.x, view.y)
    this.goal.set(view.x, view.y)
    this.facing = this.targetFacing = view.facing
  }

  update(view: BeingView): void {
    if (view.said && view.said.tick !== this.saidTick) {
      this.saidTick = view.said.tick
      this.speech = 3
    }
    this.view = view
    this.goal.set(view.x, view.y)
    this.targetFacing = view.facing
    if (!view.alive) {
      for (const m of this.materials) m.color.lerp(new THREE.Color(0x8a8a8a), 0.6)
    }
  }

  /** Avança a animação. Retorna a posição 3D da cabeça (para o rótulo). */
  animate(dt: number, terrain: Terrain, night = 0): THREE.Vector3 {
    this.t += dt
    this.speech = Math.max(0, this.speech - dt)
    const before = this.shown.clone()
    const d = this.shown.distanceTo(this.goal)
    if (d > 14) this.shown.copy(this.goal)
    else this.shown.lerp(this.goal, Math.min(1, dt * 5))
    const step = before.distanceTo(this.shown)
    const walking = step / Math.max(dt, 1e-3) > 0.25 && this.view.alive && !this.view.asleep

    // Gira suavemente para onde está indo.
    let diff = this.targetFacing - this.facing
    diff = Math.atan2(Math.sin(diff), Math.cos(diff))
    this.facing += diff * Math.min(1, dt * 6)

    const h = standY(terrain, this.shown.x, this.shown.y)
    this.root.position.set(this.shown.x, h, this.shown.y)
    this.root.rotation.y = Math.PI / 2 - this.facing

    // Postura base.
    this.pose.rotation.set(0, 0, 0)
    this.pose.position.set(0, 0, 0)
    const S = FIGURE_SCALE
    this.torso.rotation.set(0, 0, 0)
    let legSwing = 0
    let armL = 0
    let armR = 0
    const v = this.view
    if (!v.alive) {
      this.pose.rotation.z = Math.PI / 2
      this.pose.position.y = 0.12 * S
    } else if (v.asleep || v.action === 'sleep') {
      // Deitado de lado, respiração lenta.
      this.pose.rotation.z = Math.PI / 2
      this.pose.position.y = (0.13 + Math.sin(this.t * 1.4) * 0.008) * S
      armL = -0.3
      armR = 0.25
    } else if (walking) {
      this.walkPhase += step * 9
      legSwing = Math.sin(this.walkPhase) * 0.55
      armL = -legSwing * 0.8
      armR = legSwing * 0.8
      this.pose.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.025 * S
    } else if (this.speech > 1.2) {
      // Gesto: aponta (ou toca o peito) enquanto emite o som.
      const self = v.said?.meaning === v.name
      armR = self ? -1.2 : -1.45
      this.armR.rotation.z = self ? 0.9 : 0
      this.torso.rotation.x = -0.05
    } else if (v.action === 'eat') {
      armR = -1.9 + Math.sin(this.t * 7) * 0.35
      this.torso.rotation.x = 0.12
    } else if (v.action === 'drink') {
      this.torso.rotation.x = 0.95
      armL = -0.9
      armR = -0.9
    } else if (v.action === 'rest' && night > 0.55) {
      // Descanso no escuro: deitado de costas, acordado, olhando o céu.
      this.pose.rotation.x = -Math.PI / 2
      this.pose.position.y = (0.13 + Math.sin(this.t * 1.1) * 0.006) * S
      this.torso.rotation.y = this.look(0.12) * 0.5
      armL = -0.25 + Math.sin(this.t * 0.21) * 0.08
      armR = -2.6 // mão atrás da cabeça
      this.legL.rotation.x = 0.05
      this.legR.rotation.x = -0.35 + Math.sin(this.t * 0.17) * 0.1
    } else if (v.action === 'rest') {
      // Sentado abraçando os joelhos; respira e olha em volta.
      this.pose.position.y = -0.36 * S
      this.legL.rotation.x = -1.05
      this.legR.rotation.x = -1.1
      this.torso.rotation.x = 0.18 + Math.sin(this.t * 1.3) * 0.015
      this.torso.rotation.y = this.look(0.25) * 0.7
      armL = -1.0
      armR = -1.0
    } else {
      // Parado: respira, troca o peso de perna e olha ao redor.
      this.torso.rotation.y = this.look(0.35)
      this.pose.rotation.z = Math.sin(this.t * 0.37) * 0.025
      this.pose.position.y = Math.sin(this.t * 1.8) * 0.006 * S
      armL = Math.sin(this.t * 0.43) * 0.06
      armR = Math.sin(this.t * 0.51 + 1) * 0.06
    }
    if (v.action !== 'rest' || !v.alive) {
      this.legL.rotation.x = legSwing
      this.legR.rotation.x = -legSwing
    }
    this.armL.rotation.x = armL
    this.armR.rotation.x = armR
    if (this.speech <= 1.2) this.armR.rotation.z = 0
    if (v.hurt && v.alive && !v.asleep) this.torso.rotation.x += 0.25

    const headUp = (v.asleep || !v.alive ? 0.35 : 1.0) * S + 0.4
    return new THREE.Vector3(this.shown.x, h + headUp, this.shown.y)
  }

  /** Olhar ao redor: pausas olhando para um lado, viradas suaves para outro. */
  private look(speed: number): number {
    const t = this.t * speed + this.seedPhase
    const raw = Math.sin(t) * 0.6 + Math.sin(t * 2.3 + 1.7) * 0.3 + Math.sin(t * 0.37 + 4) * 0.4
    // Achata o meio: a cabeça fica parada mais tempo nos extremos.
    return Math.tanh(raw * 2.2) * 0.45
  }

  setLabel(selected: boolean): void {
    const v = this.view
    const state = !v.alive ? 'sem vida' : v.asleep ? 'dormindo' : ACTION_LABEL[v.action]
    const bubble = this.speech > 0 && v.said ? `<i class="speech${v.said.understood ? ' ok' : ''}">“${v.said.word}”<small>${v.said.meaning}?</small></i>` : ''
    const html = `${bubble}<b>${v.name}</b><span>${state}</span>`
    if (this.label.innerHTML !== html) this.label.innerHTML = html
    this.label.classList.toggle('selected', selected)
    this.label.classList.toggle('dead', !v.alive)
  }

  dispose(): void {
    this.label.remove()
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose()
    })
    for (const m of this.materials) m.dispose()
  }
}

/**
 * Altura onde um corpo fica de pé: o chão desenhado, ou dentro d'água com a
 * água na cintura (o leito do rio é mais fundo no desenho que no mapa).
 */
export function standY(t: Terrain, x: number, y: number): number {
  const ground = surfaceY(t, x, y)
  const w = waterY(t, x, y)
  return w === null ? ground : Math.max(ground, w - 0.45)
}

export class BeingsLayer {
  readonly group = new THREE.Group()
  private readonly figures = new Map<string, Figure>()
  private readonly labels: HTMLDivElement
  private selected: string | null = null
  private readonly ring: THREE.Mesh
  private readonly terrain: Terrain
  private readonly onSelect: (id: string) => void

  constructor(host: HTMLElement, terrain: Terrain, onSelect: (id: string) => void) {
    this.terrain = terrain
    this.onSelect = onSelect
    this.labels = document.createElement('div')
    this.labels.className = 'being-labels'
    host.appendChild(this.labels)
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.78, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.9, depthTest: false })
    )
    this.ring.renderOrder = 11
    this.ring.visible = false
    this.group.add(this.ring)
  }

  set(views: BeingView[]): void {
    const seen = new Set<string>()
    for (const v of views) {
      seen.add(v.id)
      let f = this.figures.get(v.id)
      if (!f) {
        f = new Figure(v, this.labels, () => this.onSelect(v.id))
        this.figures.set(v.id, f)
        this.group.add(f.root)
      }
      f.update(v)
    }
    for (const [id, f] of this.figures) {
      if (!seen.has(id)) {
        this.group.remove(f.root)
        f.dispose()
        this.figures.delete(id)
      }
    }
  }

  select(id: string | null): void {
    this.selected = id
  }

  /** Posição exibida (células) de um habitante. */
  positionOf(id: string): THREE.Vector2 | undefined {
    return this.figures.get(id)?.shown
  }

  get ids(): string[] {
    return [...this.figures.keys()]
  }

  /** Qual habitante está sob o raio? */
  pick(ray: THREE.Raycaster): string | null {
    for (const [id, f] of this.figures) {
      if (ray.intersectObject(f.root, true).length) return id
      // Alvo generoso: perto do raio também conta (figuras são pequenas).
      const p = new THREE.Vector3(f.shown.x, f.root.position.y + 0.9, f.shown.y)
      if (ray.ray.distanceSqToPoint(p) < 0.9 * 0.9) return id
    }
    return null
  }

  animate(dt: number, camera: THREE.Camera, width: number, height: number, night = 0): void {
    for (const [id, f] of this.figures) {
      const head = f.animate(dt, this.terrain, night)
      const sel = id === this.selected
      f.setLabel(sel)
      const p = head.project(camera)
      const visible = p.z < 1 && p.x > -1.1 && p.x < 1.1 && p.y > -1.1 && p.y < 1.1
      f.label.style.display = visible ? '' : 'none'
      if (visible) f.label.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px) translate(-50%, -100%)`
      if (sel) {
        this.ring.visible = true
        this.ring.position.set(f.shown.x, f.root.position.y + 0.04, f.shown.y)
      }
    }
    if (!this.selected || !this.figures.has(this.selected)) this.ring.visible = false
  }

  dispose(): void {
    for (const f of this.figures.values()) f.dispose()
    this.labels.remove()
  }
}

// ───────────────────────── animais ─────────────────────────

class Beast {
  readonly root = new THREE.Group()
  private readonly body = new THREE.Group()
  private readonly legs: THREE.Mesh[] = []
  private readonly head: THREE.Mesh
  readonly shown = new THREE.Vector2()
  private readonly goal = new THREE.Vector2()
  private facing = 0
  private phase = 0
  private t = 0
  view: AnimalView
  readonly label: HTMLDivElement

  constructor(view: AnimalView, labels: HTMLElement) {
    this.view = view
    const big = view.species === 'A2'
    const fur = mat(big ? 0x4a3323 : 0x8d857a)
    const dark = mat(big ? 0x2e2018 : 0x6e675e)
    const s = big ? 1.5 : 0.55
    const torso = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), fur)
    torso.scale.set(big ? 0.62 : 0.5, big ? 0.48 : 0.42, big ? 1 : 0.85)
    torso.position.y = big ? 0.62 : 0.32
    torso.castShadow = true
    this.head = new THREE.Mesh(new THREE.IcosahedronGeometry(big ? 0.27 : 0.17, 0), fur)
    this.head.position.set(0, big ? 0.78 : 0.46, big ? 0.55 : 0.4)
    this.head.castShadow = true
    this.body.add(torso, this.head)
    if (big) {
      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.22), dark)
      snout.position.set(0, -0.05, 0.25)
      this.head.add(snout)
      for (const [x, z] of [[-0.2, 0.32], [0.2, 0.32], [-0.2, -0.32], [0.2, -0.32]] as const) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.45, 5).translate(0, -0.22, 0), dark)
        leg.position.set(x, 0.45, z)
        leg.castShadow = true
        this.legs.push(leg)
        this.body.add(leg)
      }
    } else {
      for (const x of [-0.06, 0.06]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 4), dark)
        ear.position.set(x, 0.14, -0.02)
        ear.rotation.x = -0.3
        this.head.add(ear)
      }
    }
    this.body.scale.setScalar(s / (big ? 1.5 : 0.55))
    this.root.add(this.body)
    this.shown.set(view.x, view.y)
    this.goal.set(view.x, view.y)
    this.facing = view.facing
    this.label = document.createElement('div')
    this.label.className = 'animal-label'
    labels.appendChild(this.label)
  }

  update(v: AnimalView): void {
    this.view = v
    this.goal.set(v.x, v.y)
  }

  animate(dt: number, terrain: Terrain): THREE.Vector3 {
    this.t += dt
    const before = this.shown.clone()
    if (this.shown.distanceTo(this.goal) > 14) this.shown.copy(this.goal)
    else this.shown.lerp(this.goal, Math.min(1, dt * 5))
    const step = before.distanceTo(this.shown)
    if (step > 1e-3) {
      const target = Math.atan2(this.shown.y - before.y, this.shown.x - before.x)
      let diff = target - this.facing
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      this.facing += diff * Math.min(1, dt * 8)
    }
    const h = standY(terrain, this.shown.x, this.shown.y)
    this.root.position.set(this.shown.x, h, this.shown.y)
    this.root.rotation.y = Math.PI / 2 - this.facing
    this.phase += step * 10
    const v = this.view
    this.body.rotation.set(0, 0, 0)
    this.body.position.y = 0
    this.legs.forEach((l, i) => (l.rotation.x = Math.sin(this.phase + (i % 2) * Math.PI) * Math.min(0.6, step * 20)))
    if (v.state === 'rest') {
      this.body.position.y = -0.2
      this.body.rotation.z = 0.15
    } else if (v.state === 'threat') {
      this.body.rotation.x = -0.25 + Math.sin(this.t * 14) * 0.04
    } else if (v.state === 'attack') {
      this.body.rotation.x = 0.2
    } else if (v.state === 'graze') {
      this.head.rotation.x = 0.5 + Math.sin(this.t * 3) * 0.1
    } else {
      this.head.rotation.x = 0
      if (v.species === 'A1' && step < 1e-3) this.body.position.y = Math.abs(Math.sin(this.t * 2)) * 0.01
    }
    return new THREE.Vector3(this.shown.x, h + (v.species === 'A2' ? 1.5 : 0.7), this.shown.y)
  }

  dispose(): void {
    this.label.remove()
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
  }
}

export class AnimalsLayer {
  readonly group = new THREE.Group()
  private readonly beasts = new Map<number, Beast>()
  private readonly labels: HTMLDivElement
  private readonly terrain: Terrain

  constructor(host: HTMLElement, terrain: Terrain) {
    this.terrain = terrain
    this.labels = document.createElement('div')
    this.labels.className = 'being-labels'
    host.appendChild(this.labels)
  }

  set(views: AnimalView[]): void {
    for (const v of views) {
      let b = this.beasts.get(v.id)
      if (!b) {
        b = new Beast(v, this.labels)
        this.beasts.set(v.id, b)
        this.group.add(b.root)
      }
      b.update(v)
    }
  }

  animate(dt: number, camera: THREE.Camera, width: number, height: number): void {
    for (const b of this.beasts.values()) {
      const top = b.animate(dt, this.terrain)
      const alert = b.view.state === 'threat' ? 'rosna' : b.view.state === 'attack' ? 'ataca' : ''
      b.label.style.display = alert ? '' : 'none'
      if (!alert) continue
      if (b.label.textContent !== alert) b.label.textContent = alert
      const p = top.project(camera)
      b.label.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px) translate(-50%, -100%)`
    }
  }

  dispose(): void {
    for (const b of this.beasts.values()) b.dispose()
    this.labels.remove()
  }
}
