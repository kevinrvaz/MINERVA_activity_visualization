import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ListOrdered, RotateCcw } from 'lucide-react'

export function usePlayback(count: number, duration: number) {
  const [position, setPosition] = useState(0)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const step = Math.min(count - 1, Math.floor(position))
  const progress = Math.min(1, position - step)
  function seek(index: number, part = 0) {
    play(false)
    setPosition(Math.min(count, Math.max(0, index + part)))
  }
  function toggle() {
    if (position >= count) setPosition(0)
    play(!playing)
  }
  useEffect(() => {
    if (!playing) return
    if (position >= count) {
      play(false)
      return
    }
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      const dt = Math.min(250, now - last)
      if (!document.hidden) setPosition((p) => Math.min(count, p + (dt / duration) * speed))
      last = now
    }, 40)
    return () => clearInterval(timer)
  }, [count, duration, playing, speed, position >= count])
  return { step, progress, playing, speed, setSpeed, play, seek, toggle }
}
export function useShortcuts(
  actions: {
    seek: (n: number) => void
    toggle: () => void
    expand?: () => void
    present?: () => void
    help: () => void
    library: () => void
    escape: () => void
    step: number
    count: number
  },
  enabled = true,
) {
  const ref = useRef(actions)
  ref.current = actions
  useLayoutEffect(() => {
    if (!enabled) return
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        document.querySelector('dialog[open]')
      )
        return
      const el = e.target as HTMLElement
      if (el.matches('input,select,textarea,[contenteditable=true]')) return
      const a = ref.current
      if (e.key === 'ArrowRight') a.seek(Math.min(a.count - 1, a.step + 1))
      else if (e.key === 'ArrowLeft') a.seek(Math.max(0, a.step - 1))
      else if (e.key === ' ' && !el.closest('button,a,summary')) {
        e.preventDefault()
        a.toggle()
      } else if (e.key === '?') a.help()
      else if (e.key.toLowerCase() === 'l') a.library()
      else if (e.key.toLowerCase() === 'f') a.expand?.()
      else if (e.key.toLowerCase() === 'c') a.present?.()
      else if (e.key === 'Escape') a.escape()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [enabled])
}

type Step = { label: string; color: string }
type Nav = { steps: Step[]; step: number; seek: (i: number) => void }
export function Progress({
  steps,
  step,
  seek,
  open,
  title = 'Walkthrough',
}: Nav & { open: () => void; title?: string }) {
  return (
    <>
      <div className="panel-top">
        <button className="eyebrow" onClick={open}>
          <ListOrdered size={17} />
          {title}
          <ChevronDown size={14} />
        </button>
        <span className="stepno">
          Step {step + 1} <span>of {steps.length}</span>
        </span>
      </div>
      <div className="progress-steps">
        {steps.map((st, i) => (
          <button
            key={i}
            className={i <= step ? 'done' : ''}
            onClick={() => seek(i)}
            aria-label={'Step ' + (i + 1) + ' · ' + st.label}
            title={st.label}
            style={{ '--c': st.color }}
          />
        ))}
      </div>
    </>
  )
}
export function Next({ steps, step, seek }: Nav) {
  const last = step === steps.length - 1
  return (
    <div className="panel-bottom">
      <button className="primary" onClick={() => seek(last ? 0 : step + 1)}>
        {last ? (
          <>
            <RotateCcw />
            Replay walkthrough
          </>
        ) : (
          <>
            Next <span className="next-dot">·</span> {steps[step + 1].label} <ArrowRight />
          </>
        )}
      </button>
    </div>
  )
}

export function StepList({ steps, step, seek }: Nav) {
  return (
    <div className="step-list">
      {steps.map((item, i) => (
        <button
          key={i}
          onClick={() => seek(i)}
          style={{ '--tint': item.color }}
          aria-current={step === i ? 'step' : undefined}
        >
          <span>{String(i + 1).padStart(2, '0')}</span>
          <strong>{item.label}</strong>
          {i === step && <span>Current</span>}
        </button>
      ))}
    </div>
  )
}
