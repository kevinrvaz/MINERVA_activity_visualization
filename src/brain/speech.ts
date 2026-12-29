import { MathUtils } from 'three'
import { demoPlayback } from '../engine/math'
import type { LiveFrame } from '../live/model'
import type { Step } from '../pipeline/tour'
import type { Clock } from './light'

export function speakerResponse(time: Clock) {
  let reply: string | undefined
  let gain: number | undefined
  let samples: number[] = []
  let previous: LiveFrame['history'] | undefined
  let received = 0

  return (step: Step, db: number, progress: number, live?: Pick<LiveFrame, 'time' | 'history'>) => {
    if (live) {
      if (live.history !== previous) {
        previous = live.history
        received = time.value
      }
      // Snapshots normally arrive every 40 ms. When the stream falls back
      // to idle heartbeats, finish the release on the pausable scene clock.
      const elapsed = Math.max(0, (time.value - received) * 1000 - 50)
      // Follow the displayed speaker meter with a short peak release.
      let level = 0
      for (let i = live.history.length - 1; i >= 0; i--) {
        const sample = live.history[i]
        const age = live.time - sample.at + elapsed
        if (age >= 140) break
        level = Math.max(level, sample.speaker * (1 - age / 140) ** 2)
      }
      return level
    }

    if (!step.playback) return 0
    if (step.reply !== reply || db !== gain) {
      reply = step.reply
      gain = db
      samples = demoPlayback(reply, gain)
    }
    const at = MathUtils.euclideanModulo(progress, 1) * samples.length
    const i = Math.floor(at)
    return MathUtils.lerp(samples[i], samples[(i + 1) % samples.length], at - i)
  }
}
