const WINDOW = 3
const SLOW = 1 / 48
const SHARE = 0.35

/** Decides whether the machine truly cannot keep up. Counts frames, so one long hitch is one vote. */
export class Pace {
  private time = 0
  private frames = 0
  private slow = 0

  reset() {
    this.time = this.frames = this.slow = 0
  }
  /** Feed every frame. True when most frames in the last few seconds were slow. */
  tooSlow(dt: number) {
    this.time += dt
    this.frames++
    if (dt > SLOW) this.slow++
    if (this.time < WINDOW) return false
    const verdict = this.slow / this.frames > SHARE
    this.reset()
    return verdict
  }
}
