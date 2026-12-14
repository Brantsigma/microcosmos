import * as THREE from 'three'

/**
 * Câmera do diorama: perspectiva com lente longa (pouca distorção, leitura
 * quase isométrica), órbita, zoom e deslocamento suaves. Perto, a câmera
 * desce e mostra o horizonte; longe, sobe e mostra o mapa.
 */

const MIN_DIST = 16
const MAX_DIST = 340
const FOV = 30

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera
  /** Alvo desejado e alvo exibido (amortecido). */
  readonly goal = new THREE.Vector3()
  readonly target = new THREE.Vector3()
  private yawGoal = Math.PI / 4
  private yaw = Math.PI / 4
  private distGoal = 90
  private dist = 90
  /** Ajuste fino de inclinação feito pelo usuário (arrasto com botão direito). */
  private tiltGoal = 0
  private tilt = 0
  private readonly bounds: { min: number; max: number }
  /** Altura do chão sob um ponto (a câmera nunca entra no morro). */
  groundAt: ((x: number, z: number) => number) | null = null

  constructor(aspect: number, bounds: { min: number; max: number }) {
    this.camera = new THREE.PerspectiveCamera(FOV, aspect, 0.5, 2400)
    this.bounds = bounds
  }

  get distance(): number {
    return this.dist
  }

  get yawAngle(): number {
    return this.yaw
  }

  /** Inclinação (rad acima do horizonte) pela distância: perto ~27°, longe ~58°. */
  private pitchFor(d: number): number {
    const k = THREE.MathUtils.smoothstep(d, MIN_DIST, 200)
    return THREE.MathUtils.degToRad(27 + 31 * k) + this.tilt
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  rotate(steps: number): void {
    this.yawGoal += (steps * Math.PI) / 4
  }

  orbit(dYaw: number, dTilt: number): void {
    this.yawGoal += dYaw
    this.tiltGoal = THREE.MathUtils.clamp(this.tiltGoal + dTilt, -0.25, 0.45)
  }

  zoomBy(factor: number): void {
    this.distGoal = THREE.MathUtils.clamp(this.distGoal / factor, MIN_DIST, MAX_DIST)
  }

  zoomTo(distance: number): void {
    this.distGoal = THREE.MathUtils.clamp(distance, MIN_DIST, MAX_DIST)
  }

  get zoomGoal(): number {
    return this.distGoal
  }

  /** Desloca o alvo em pixels de tela (arrasto). */
  pan(dxPx: number, dyPx: number, viewHeightPx: number): void {
    const worldPerPx = (2 * this.dist * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / Math.max(1, viewHeightPx)
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    const pitch = this.pitchFor(this.dist)
    this.goal.addScaledVector(right, -dxPx * worldPerPx)
    this.goal.addScaledVector(forward, (dyPx * worldPerPx) / Math.max(0.35, Math.sin(pitch)))
    this.clamp()
  }

  /** Move o alvo no plano (teclado), em unidades por segundo relativas ao zoom. */
  nudge(forward: number, right: number, dt: number): void {
    const speed = this.dist * 0.9 * dt
    this.goal.x += (Math.cos(this.yaw) * right - Math.sin(this.yaw) * forward) * speed
    this.goal.z += (-Math.sin(this.yaw) * right - Math.cos(this.yaw) * forward) * speed
    this.clamp()
  }

  focus(x: number, y: number, z: number, instant = false): void {
    this.goal.set(x, y, z)
    this.clamp()
    if (instant) this.target.copy(this.goal)
  }

  private clamp(): void {
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, this.bounds.min, this.bounds.max)
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, this.bounds.min, this.bounds.max)
  }

  /** Vai direto ao destino (sem amortecer). */
  snap(yaw?: number, tilt?: number): void {
    if (yaw !== undefined) this.yawGoal = yaw
    if (tilt !== undefined) this.tiltGoal = tilt
    this.target.copy(this.goal)
    this.yaw = this.yawGoal
    this.dist = this.distGoal
    this.tilt = this.tiltGoal
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 6)
    const kz = 1 - Math.exp(-dt * 5)
    this.target.lerp(this.goal, k)
    this.yaw += (this.yawGoal - this.yaw) * k
    this.dist += (this.distGoal - this.dist) * kz
    this.tilt += (this.tiltGoal - this.tilt) * k
    const pitch = this.pitchFor(this.dist)
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw) * Math.cos(pitch))
    this.camera.position.copy(this.target).addScaledVector(dir, this.dist)
    if (this.groundAt) {
      const floor = this.groundAt(this.camera.position.x, this.camera.position.z) + 2.5
      if (this.camera.position.y < floor) this.camera.position.y = floor
    }
    this.camera.lookAt(this.target)
    // Planos de recorte proporcionais ao zoom (precisão de profundidade).
    this.camera.near = Math.max(0.5, this.dist * 0.05)
    this.camera.far = 2400
    this.camera.updateProjectionMatrix()
  }
}
