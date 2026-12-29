import { MathUtils, Vector4, type Vector3 } from 'three'
import { demoSignal } from '../engine/math'
import type { LiveFrame } from '../live/model'
import type { RegionId } from '../pipeline/atlas'

// World-space distance keeps the pulse in sync across the moving Hearing
// section, the translucent inner layers and the independently rotating wisps.
export const hearingWave = `
  uniform vec3 hearingOrigin;
  uniform vec4 wispLevels;
  float hearingWave(vec3 p, float radius) {
    float dist=distance((modelMatrix*vec4(p,1.)).xyz,hearingOrigin)/radius;
    float delay=clamp((dist-.23)*1.98,0.,3.);
    return dot(wispLevels,max(vec4(0.),1.-abs(vec4(0.,1.,2.,3.)-delay)));
  }`

// Smooth the same 96 samples shown in the input chart into syllable-sized
// pulses. Sampling by playhead keeps speed changes, pauses and seeks in sync.
function envelope(request: string) {
  const samples = demoSignal(request)
  // A centred binomial filter rounds off sharp spikes without delaying a beat.
  const kernel = [1, 10, 45, 120, 210, 252, 210, 120, 45, 10, 1]
  const center = (kernel.length - 1) / 2
  const total = kernel.reduce((sum, weight) => sum + weight, 0)
  return samples.map((_, i) => {
    const power = kernel.reduce((sum, w, j) => sum + w * (samples[i + j - center] ?? 0) ** 2, 0)
    return 0.1 + 0.9 * MathUtils.smoothstep(Math.sqrt(power / total), 0.19, 0.68)
  })
}

export function wispResponse(hearingOrigin: Vector3) {
  const levels = new Vector4(0, 0, 0, 0)
  const movement = { value: 0 }
  const uniforms = { hearingOrigin: { value: hearingOrigin }, wispLevels: { value: levels }, movement }
  const from = new Vector4()
  let fromMovement = 0
  let start = -Infinity
  let mode: 'preview' | 'hearing' | 'movement' | 'rest' | undefined
  let input: string | undefined
  let sound: number[] = []
  let lastReading = -Infinity

  function tick(
    now: number,
    region: RegionId,
    request: string | undefined,
    progress: number,
    reduced: boolean,
    preview = false,
    measured?: Pick<LiveFrame, 'levels' | 'engaged'>,
  ) {
    if (measured) {
      // These four RMS readings come from the same timeline as the level meter.
      // Movement and sound are independent, including during interruptions.
      const mix = reduced || now < lastReading ? 1 : 1 - Math.exp(-(now - lastReading) / 110)
      lastReading = now
      let changing = false
      const smooth = (a: number, b: number) => {
        if (mix === 1 || Math.abs(a - b) < 0.005) return b
        changing = true
        return MathUtils.lerp(a, b, mix)
      }
      movement.value = smooth(movement.value, measured.engaged.has('movement') ? 1 : 0)
      measured.levels.forEach((value, i) =>
        levels.setComponent(
          i,
          smooth(levels.getComponent(i), reduced ? (measured.engaged.has('hearing') ? 0.32 : 0) : value),
        ),
      )
      return changing
    }
    const hearing = region === 'hearing' && request !== undefined
    const next = hearing ? (preview ? 'preview' : 'hearing') : region === 'movement' ? 'movement' : 'rest'
    const newInput = hearing && request !== input
    if (newInput) {
      input = request
      sound = envelope(request)
    }
    // Retarget from the rendered values, including during a rapid step change.
    if (next !== mode || newInput) {
      from.copy(levels)
      fromMovement = movement.value
      start = mode === undefined ? -Infinity : now
      mode = next
    }
    if (reduced) start = -Infinity
    const mix = MathUtils.smoothstep(now - start, 0, 460)
    movement.value = MathUtils.lerp(fromMovement, next === 'movement' ? 1 : 0, mix)
    if (hearing && !reduced) {
      // Four delayed readings form a wave travelling away from Hearing.
      for (let i = 0; i < 4; i++) {
        const at = MathUtils.euclideanModulo(progress * sound.length - i * 2.5, sound.length)
        const j = Math.floor(at)
        levels.setComponent(i, MathUtils.lerp(sound[j], sound[(j + 1) % sound.length], at - j))
      }
    } else levels.setScalar(hearing ? 0.46 : 0)
    if (mix < 1) levels.lerp(from, 1 - mix)
    return mix < 1
  }
  return { uniforms, tick }
}

export type WispUniforms = ReturnType<typeof wispResponse>['uniforms']
