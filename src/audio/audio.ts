import { clamp } from '../core/math'
import type { Settings } from '../core/save'
import type { MapDef } from '../world/maps'

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12)

/** Every sound is synthesised, so there is nothing to download. */
export class Audio {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private sfx!: GainNode
  private music!: GainNode
  private noise!: AudioBuffer
  private engine!: {
    low: OscillatorNode
    high: OscillatorNode
    tone: BiquadFilterNode
    gain: GainNode
    roar: BiquadFilterNode
    roarGain: GainNode
    wind: BiquadFilterNode
    windGain: GainNode
  }
  private score: MapDef['score'] | null = null
  private nextNote = 0
  private step = 0
  private lastGun = 0
  private lastWarn = 0
  private readonly settings: Settings

  constructor(settings: Settings) {
    this.settings = settings
  }
  get running() {
    return this.ctx?.state === 'running'
  }

  /** A hidden tab draws no frames, so the engine note would hang there forever. */
  sleep(quiet: boolean) {
    if (quiet) void this.ctx?.suspend()
    else void this.ctx?.resume()
  }

  /** Browsers only allow sound after a click or key, so this is called from one. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    const c = this.ctx
    const limit = c.createDynamicsCompressor()
    limit.connect(c.destination)
    this.master = c.createGain()
    this.master.connect(limit)
    this.sfx = c.createGain()
    this.sfx.connect(this.master)
    this.music = c.createGain()
    this.music.gain.value = 0.42
    const echo = c.createDelay(1)
    echo.delayTime.value = 0.42
    const feed = c.createGain()
    feed.gain.value = 0.42
    this.music.connect(this.master)
    this.music.connect(echo)
    echo.connect(feed)
    feed.connect(echo)
    feed.connect(this.master)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

    const osc = (type: OscillatorType, f: number) => {
      const o = c.createOscillator()
      o.type = type
      o.frequency.value = f
      o.start()
      return o
    }
    const hiss = (filter: BiquadFilterType, f: number, q: number) => {
      const s = c.createBufferSource()
      s.buffer = this.noise
      s.loop = true
      const b = c.createBiquadFilter()
      b.type = filter
      b.frequency.value = f
      b.Q.value = q
      const g = c.createGain()
      g.gain.value = 0
      s.connect(b).connect(g).connect(this.sfx)
      s.start()
      return [b, g] as const
    }
    const low = osc('sawtooth', 62)
    const high = osc('triangle', 620)
    const tone = c.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 300
    const gain = c.createGain()
    gain.gain.value = 0
    const whine = c.createGain()
    whine.gain.value = 0.05
    low.connect(tone).connect(gain)
    high.connect(whine).connect(gain)
    gain.connect(this.sfx)
    const [roar, roarGain] = hiss('lowpass', 420, 0.6)
    const [wind, windGain] = hiss('bandpass', 900, 0.8)
    this.engine = { low, high, tone, gain, roar, roarGain, wind, windGain }
    this.applyVolume()
  }

  applyVolume() {
    if (!this.ctx) return
    const v = this.settings.muted ? 0 : this.settings.volume
    this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.04)
  }
  setScore(s: MapDef['score']) {
    this.score = s
    this.step = 0
  }

  /** speed 0..1, near 0..1 is closeness to the ground */
  update(
    flying: boolean,
    speed: number,
    boost: boolean,
    load: number,
    near: number,
    cockpit: boolean,
  ) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const t = c.currentTime
    const e = this.engine
    const on = flying ? 1 : 0
    e.low.frequency.setTargetAtTime(48 + speed * 46 + (boost ? 18 : 0), t, 0.12)
    e.high.frequency.setTargetAtTime(520 + speed * 640 + (boost ? 160 : 0), t, 0.18)
    e.tone.frequency.setTargetAtTime((cockpit ? 190 : 300) + speed * 260, t, 0.12)
    e.gain.gain.setTargetAtTime(on * 0.15, t, 0.12)
    e.roar.frequency.setTargetAtTime(
      (cockpit ? 240 : 420) + (boost ? 760 : 0) + speed * 260,
      t,
      0.1,
    )
    e.roarGain.gain.setTargetAtTime(on * (boost ? 0.42 : 0.17), t, 0.1)
    e.wind.frequency.setTargetAtTime(600 + speed * 1500 + near * 700, t, 0.1)
    e.windGain.gain.setTargetAtTime(
      on * (0.03 + speed * 0.05 + near * 0.11 + clamp(load - 2, 0, 6) * 0.02),
      t,
      0.08,
    )
    this.play()
  }

  /** A slow pad with sparse plucked notes, written a moment ahead of time. */
  private play() {
    const c = this.ctx!
    const s = this.score
    if (!s) return
    const beat = 60 / s.tempo / 2
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.06
    while (this.nextNote < c.currentTime + 0.3) {
      const roots = [0, 0, 3, 1]
      const degree = (n: number) =>
        s.root + s.scale[n % s.scale.length] + 12 * Math.floor(n / s.scale.length)
      const root = roots[Math.floor(this.step / 32) % 4]
      if (this.step % 32 === 0) {
        for (const n of [root, root + 2, root + 4])
          this.voice('sawtooth', hz(degree(n)), this.nextNote, beat * 34, 0.035, 480, 2.4)
        this.voice('sine', hz(degree(root) - 12), this.nextNote, beat * 33, 0.13, 900, 1.2)
      }
      const pattern = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]
      if (pattern[this.step % 16] && Math.random() < 0.72) {
        const n = root + [0, 2, 4, 5, 7][Math.floor(Math.random() * 5)]
        this.voice('triangle', hz(degree(n) + 12), this.nextNote, 0.9, 0.07, 2200, 0.005)
      }
      this.step++
      this.nextNote += beat
    }
  }
  private voice(
    type: OscillatorType,
    f: number,
    at: number,
    len: number,
    level: number,
    cut: number,
    attack: number,
  ) {
    const c = this.ctx!
    const g = c.createGain()
    const b = c.createBiquadFilter()
    b.type = 'lowpass'
    b.frequency.value = cut
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(level, at + attack)
    g.gain.exponentialRampToValueAtTime(0.0004, at + len)
    b.connect(g).connect(this.music)
    for (const cents of type === 'sawtooth' ? [-7, 7] : [0]) {
      const o = c.createOscillator()
      o.type = type
      o.frequency.value = f
      o.detune.value = cents
      o.connect(b)
      o.start(at)
      o.stop(at + len + 0.05)
    }
  }

  private beep(f: number, len: number, level: number, type: OscillatorType = 'square', to = f) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(f, c.currentTime)
    o.frequency.exponentialRampToValueAtTime(to, c.currentTime + len)
    g.gain.setValueAtTime(level, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + len)
    o.connect(g).connect(this.sfx)
    o.start()
    o.stop(c.currentTime + len)
  }
  private burst(from: number, to: number, len: number, level: number) {
    const c = this.ctx
    if (c?.state !== 'running') return
    const s = c.createBufferSource()
    s.buffer = this.noise
    const b = c.createBiquadFilter()
    b.type = 'lowpass'
    b.frequency.setValueAtTime(from, c.currentTime)
    b.frequency.exponentialRampToValueAtTime(to, c.currentTime + len)
    const g = c.createGain()
    g.gain.setValueAtTime(level, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + len)
    s.connect(b).connect(g).connect(this.sfx)
    s.start(0, Math.random())
    s.stop(c.currentTime + len)
  }

  gun() {
    const now = this.ctx?.currentTime ?? 0
    if (now - this.lastGun < 0.055) return
    this.lastGun = now
    this.burst(2600, 300, 0.09, 0.3)
    this.beep(150, 0.07, 0.12, 'square', 60)
  }
  missile = () => this.burst(500, 3800, 0.9, 0.4)
  flare = () => this.burst(6000, 900, 0.5, 0.22)
  hit = () => this.beep(1250, 0.05, 0.08, 'square', 800)
  hurt = () => this.burst(1300, 90, 0.35, 0.7)
  roll = () => this.burst(900, 2600, 0.45, 0.16)
  explode(near: number) {
    this.burst(1500, 45, 1.6, 0.9 * near)
    this.beep(95, 0.9, 0.5 * near, 'sine', 28)
  }
  thunder = () => this.burst(320, 40, 3.4, 0.55)
  gate(n: number) {
    const s = this.score?.scale ?? [0, 4, 7]
    const f = hz((this.score?.root ?? 60) + 24 + s[n % s.length])
    this.beep(f, 0.5, 0.13, 'triangle')
    this.beep(f * 1.5, 0.7, 0.08, 'triangle')
  }
  miss = () => this.beep(190, 0.35, 0.14, 'square', 120)
  found() {
    ;[0, 1, 2, 4].forEach((_, i) => {
      setTimeout(() => this.gate(i), i * 110)
    })
  }
  locked = () => this.beep(1500, 0.12, 0.09)
  /** Repeating alarm; safe to call every frame. */
  warn(kind: 'missile' | 'ground') {
    const now = this.ctx?.currentTime ?? 0
    if (now - this.lastWarn < (kind === 'missile' ? 0.17 : 0.4)) return
    this.lastWarn = now
    if (kind === 'missile') this.beep(1050, 0.09, 0.1)
    else this.beep(620, 0.28, 0.11, 'square', 940)
  }
  click = () => this.beep(520, 0.06, 0.06, 'triangle', 700)
}
