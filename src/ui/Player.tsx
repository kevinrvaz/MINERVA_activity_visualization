import { ChevronDown, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react'

type Props = {
  graph: { stages: { label: string }[] }
  step: number
  progress: number
  playing: boolean
  speed: number
  seek: (step: number, fraction?: number) => void
  toggle: () => void
  setSpeed: (speed: number) => void
}
export function Player({ graph, step, progress, playing, speed, seek, toggle, setSpeed }: Props) {
  const n = graph.stages.length,
    amount = step + progress
  return (
    <div className="player">
      <div className="transport">
        <button className="icon restart" title="Restart" aria-label="Restart" onClick={() => seek(0)}>
          <RotateCcw />
        </button>
        <button
          className="icon"
          title="Previous stage (←)"
          aria-label="Previous stage"
          onClick={() => seek(Math.max(0, step - 1))}
          disabled={!step}
        >
          <SkipBack fill="currentColor" />
        </button>
        <button
          className="play"
          onClick={toggle}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play / pause (Space)"
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <button
          className="icon"
          title="Next stage (→)"
          aria-label="Next stage"
          onClick={() => seek(Math.min(n - 1, step + 1))}
          disabled={step === n - 1}
        >
          <SkipForward fill="currentColor" />
        </button>
      </div>
      <div className="timeline">
        <div className="track" style={{ '--amount': (amount / n) * 100 + '%' }}>
          {graph.stages.map((st, i) => (
            <div
              key={i}
              className={'segment ' + (step === i ? 'here' : step > i ? 'past' : '')}
              title={st.label}
            />
          ))}
          <b className="scrub" />
          <input
            type="range"
            aria-label="Playback position"
            min="0"
            max={n}
            step=".01"
            value={amount}
            onChange={(e) => {
              const t = Number(e.target.value),
                st = Math.min(n - 1, Math.floor(t))
              seek(st, t - st)
            }}
          />
        </div>
        <span className="counter">
          {String(step + 1).padStart(2, '0')} <span>/ {String(n).padStart(2, '0')}</span>
        </span>
      </div>
      <label className="speed">
        {speed}×<ChevronDown size={13} />
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {[0.25, 0.5, 1, 1.5, 2, 3].map((x) => (
            <option value={x} key={x}>
              {x}×
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
