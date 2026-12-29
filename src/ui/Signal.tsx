import { frameURL } from './frames'
import { useMemo } from 'react'
import { demoPlayback, demoSignal } from '../engine/math'
import type { View } from '../pipeline/tour'

export function Waveform({
  input,
  progress,
  color,
  output = false,
  gain = 0,
  rate = 16,
}: {
  input: string
  progress: number
  color: string
  output?: boolean
  gain?: number
  rate?: number
}) {
  const data = useMemo(() => {
    if (!output) return demoSignal(input).map((v) => Math.min(31, 1.1 + Math.sqrt(Math.abs(v)) * 26))
    return demoPlayback(input, gain).map((h) => Math.min(30, 1.1 + h * 29))
  }, [input, gain, output])
  return (
    <div className="signal">
      <svg
        viewBox="0 0 288 68"
        preserveAspectRatio="none"
        aria-label={output ? 'Illustrative playback waveform' : 'Illustrative input waveform'}
        role="img"
      >
        {[0, 72, 144, 216, 288].map((x) => (
          <line key={x} x1={x} y1={0} x2={x} y2={68} stroke="#283140" strokeDasharray="2 3" />
        ))}
        <line x1={0} x2={288} y1={34} y2={34} stroke="#294344" />
        {data.map((h, i) => (
          <line
            key={i}
            x1={3 * i + 1.5}
            x2={3 * i + 1.5}
            y1={34 - h}
            y2={34 + h}
            stroke={color}
            strokeOpacity={i <= progress * 96 ? 1 : 0.63}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        ))}
        {progress > 0 && progress < 1 && (
          <line x1={288 * progress} x2={288 * progress} y1={1} y2={67} stroke="#fff" strokeWidth={1} />
        )}
      </svg>
      <div className="chart-meta">
        <span>{output ? 'Output' : 'Input'} waveform</span>
        <span>{rate} kHz</span>
      </div>
    </div>
  )
}

export function Frame({ view }: { view: View }) {
  return (
    <figure className="room">
      <img src={frameURL[view]} alt={view + ' illustration'} width={160} height={106} />
      <figcaption>{view}</figcaption>
    </figure>
  )
}
