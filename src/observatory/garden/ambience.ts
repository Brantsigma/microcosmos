/**
 * Som ambiente sintetizado (sem arquivos de áudio): vento, água corrente
 * perto de rios e da cachoeira, pássaros de dia, grilos à noite e chuva.
 * Tudo baixo e contínuo; nada aqui afeta a simulação.
 */

export interface AmbienceState {
  /** 0–1 */
  wind: number
  /** 0–1: quão perto a câmera olha de água corrente. */
  water: number
  /** 0–1: perto da cachoeira. */
  fall: number
  day: number
  night: number
  rain: number
  /** 0 parado (pausa) a 1 normal. */
  activity: number
}

function noiseBuffer(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    if (brown) {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else d[i] = w
  }
  return buf
}

export class Ambience {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private windGain?: GainNode
  private windFilter?: BiquadFilterNode
  private waterGain?: GainNode
  private fallGain?: GainNode
  private rainGain?: GainNode
  private cricketGain?: GainNode
  private nextBird = 0
  private enabled: boolean
  private state: AmbienceState = { wind: 0.3, water: 0, fall: 0, day: 1, night: 0, rain: 0, activity: 1 }

  constructor() {
    this.enabled = localStorage.getItem('mc.sound') !== 'off'
  }

  get on(): boolean {
    return this.enabled
  }

  /** Precisa de um gesto do usuário em alguns ambientes; chamamos no primeiro clique também. */
  start(): void {
    if (!this.enabled) return
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    const ctx = this.ctx
    this.master = ctx.createGain()
    this.master.gain.value = 0
    this.master.connect(ctx.destination)
    this.master.gain.setTargetAtTime(0.55, ctx.currentTime, 1.5)
    const brown = noiseBuffer(ctx, 6, true)
    const white = noiseBuffer(ctx, 3, false)
    const loop = (buf: AudioBuffer) => {
      const s = ctx.createBufferSource()
      s.buffer = buf
      s.loop = true
      s.loopStart = Math.random() * 0.5
      s.start(0, Math.random() * buf.duration)
      return s
    }
    // Vento: ruído marrom com filtro que respira.
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'lowpass'
    this.windFilter.frequency.value = 500
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0
    loop(brown).connect(this.windFilter).connect(this.windGain).connect(this.master)
    // Água corrente: ruído branco em banda média, com tremulação.
    const wf = ctx.createBiquadFilter()
    wf.type = 'bandpass'
    wf.frequency.value = 1400
    wf.Q.value = 0.6
    this.waterGain = ctx.createGain()
    this.waterGain.gain.value = 0
    loop(white).connect(wf).connect(this.waterGain).connect(this.master)
    const trem = ctx.createOscillator()
    trem.frequency.value = 7.3
    const tremDepth = ctx.createGain()
    tremDepth.gain.value = 250
    trem.connect(tremDepth).connect(wf.frequency)
    trem.start()
    // Cachoeira: ruído grave e cheio.
    const ff = ctx.createBiquadFilter()
    ff.type = 'lowpass'
    ff.frequency.value = 900
    this.fallGain = ctx.createGain()
    this.fallGain.gain.value = 0
    loop(white).connect(ff).connect(this.fallGain).connect(this.master)
    // Chuva: chiado agudo.
    const rf = ctx.createBiquadFilter()
    rf.type = 'highpass'
    rf.frequency.value = 2500
    this.rainGain = ctx.createGain()
    this.rainGain.gain.value = 0
    loop(white).connect(rf).connect(this.rainGain).connect(this.master)
    // Grilos: tom agudo pulsado em trens.
    const cricket = ctx.createOscillator()
    cricket.type = 'triangle'
    cricket.frequency.value = 4300
    const pulse = ctx.createGain()
    pulse.gain.value = 0
    const chirp = ctx.createOscillator()
    chirp.type = 'square'
    chirp.frequency.value = 28
    const chirpDepth = ctx.createGain()
    chirpDepth.gain.value = 0.5
    chirp.connect(chirpDepth).connect(pulse.gain)
    const trains = ctx.createOscillator()
    trains.frequency.value = 0.9
    const trainsDepth = ctx.createGain()
    trainsDepth.gain.value = 0.5
    trains.connect(trainsDepth).connect(pulse.gain)
    this.cricketGain = ctx.createGain()
    this.cricketGain.gain.value = 0
    cricket.connect(pulse).connect(this.cricketGain).connect(this.master)
    cricket.start()
    chirp.start()
    trains.start()
  }

  toggle(): boolean {
    this.enabled = !this.enabled
    localStorage.setItem('mc.sound', this.enabled ? 'on' : 'off')
    if (this.enabled) this.start()
    else if (this.ctx && this.master) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3)
    if (this.enabled && this.ctx && this.master) this.master.gain.setTargetAtTime(0.55, this.ctx.currentTime, 0.8)
    return this.enabled
  }

  update(s: AmbienceState): void {
    this.state = s
    const ctx = this.ctx
    if (!ctx || !this.enabled || ctx.state !== 'running') return
    const now = ctx.currentTime
    const a = s.activity
    this.windGain!.gain.setTargetAtTime((0.05 + s.wind * 0.22) * (0.6 + 0.4 * a), now, 0.8)
    this.windFilter!.frequency.setTargetAtTime(300 + s.wind * 700 + Math.sin(now * 0.31) * 120, now, 0.8)
    this.waterGain!.gain.setTargetAtTime(s.water * 0.09, now, 0.6)
    this.fallGain!.gain.setTargetAtTime(s.fall * 0.22, now, 0.6)
    this.rainGain!.gain.setTargetAtTime(s.rain * 0.12, now, 1.2)
    this.cricketGain!.gain.setTargetAtTime(s.night * (1 - s.rain) * 0.012 * a, now, 2)
    // Pássaros: chamados curtos em intervalos irregulares, mais pela manhã.
    if (now > this.nextBird) {
      const busy = s.day * (1 - s.rain) * a
      this.nextBird = now + 1.2 + Math.random() * (busy > 0.1 ? 6 / busy : 8)
      if (busy > 0.1 && Math.random() < 0.8) this.bird(now, busy)
    }
  }

  private bird(at: number, level: number): void {
    const ctx = this.ctx!
    const notes = 2 + Math.floor(Math.random() * 4)
    const base = 2200 + Math.random() * 2200
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    pan.connect(this.master!)
    for (let n = 0; n < notes; n++) {
      const t0 = at + n * (0.09 + Math.random() * 0.08)
      const o = ctx.createOscillator()
      o.type = 'sine'
      const g = ctx.createGain()
      const f = base * (1 + (Math.random() - 0.4) * 0.35)
      o.frequency.setValueAtTime(f, t0)
      o.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t0 + 0.08)
      g.gain.setValueAtTime(0, t0)
      g.gain.linearRampToValueAtTime(0.02 * level, t0 + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1)
      o.connect(g).connect(pan)
      o.start(t0)
      o.stop(t0 + 0.12)
    }
  }

  dispose(): void {
    void this.ctx?.close()
    this.ctx = null
  }
}
