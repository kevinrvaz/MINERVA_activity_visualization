// The foreground rises quickly. A path can fall back to tracking intensity
// without flashing off or restarting a fade on each incoming sensor frame.
const riseMs = 360
const fadeMs = 3000

export class Afterglow {
  active = false
  private changedAt = -Infinity
  private from = 0
  private idle = 0
  private target = 0

  constructor(private peak: number) {}

  private level(now: number) {
    const elapsed = now - this.changedAt
    if (elapsed >= (this.target < this.from ? fadeMs : riseMs)) return this.target
    if (this.target < this.from) {
      return this.target + (this.from - this.target) * Math.max(0, 1 - elapsed / fadeMs) ** 3
    }
    const t = Math.min(1, elapsed / riseMs)
    return this.from + (this.target - this.from) * t * t * (3 - 2 * t)
  }

  set(active: boolean, idle: number, now: number, immediate = false, strength = 1) {
    this.idle = idle
    const target = active ? strength : 0
    if (immediate) {
      this.from = target
      this.changedAt = -Infinity
    } else if (this.target !== target) {
      this.from = this.level(now)
      this.changedAt = now
    }
    this.target = target
    this.active = active
  }

  sample(now: number) {
    const level = this.level(now)
    // Mix the two light contributions before converting to the shader's
    // power and orange fraction. This avoids a cyan flash at half strength.
    const orange = this.peak * level
    const power = orange + this.idle * (1 - level)
    return {
      level,
      power,
      hot: power ? orange / power : 0,
      changing: level !== this.target,
    }
  }
}
