import { Keyboard, Mic, Pause, Radio, Volume2 } from 'lucide-react'
import { asrName, llmName } from '../pipeline/graph'
import { elapsed, type LiveFrame } from './model'
import type { Stream } from './stream'

export function FeedStatus({ stream }: { stream: Stream }) {
  const { connection, paused, frame } = stream
  const connected = connection === 'connected'
  const status = !connected
    ? connection === 'stopped'
      ? 'Ended'
      : connection === 'connecting'
        ? 'Connecting'
        : 'Reconnecting'
    : frame.data?.phase === 'loading'
      ? 'Starting'
      : 'Live'
  return (
    <span className="feed-status" data-state={paused ? 'paused' : connection} role="status">
      <b />
      {paused ? (connected ? 'Paused' : 'Paused · ' + status) : status}
    </span>
  )
}

export function LiveHeading({ stream, robot }: { stream: Stream; robot: boolean }) {
  const { frame } = stream
  const c = frame.data?.config
  return (
    <div className="model-heading">
      <h1>{robot ? 'Reachy Mini' : frame.title}</h1>
      <div className="model-meta">
        <FeedStatus stream={stream} />
        {c && (
          <>
            <i />
            <span>{robot ? '9 motors' : c.mic === 'typed' ? 'Text input' : asrName(c)}</span>
            <i />
            <span>{robot ? 'Joint sensors' : llmName(c)}</span>
          </>
        )}
      </div>
    </div>
  )
}

function Level({ frame, channel }: { frame: LiveFrame; channel: 'mic' | 'speaker' }) {
  const isMic = channel === 'mic'
  const Icon = isMic ? Mic : Volume2
  const current = frame[channel]
  const level = current?.level ?? 0
  const name = isMic ? 'Microphone' : 'Speaker'
  const typed = isMic && frame.data?.config.mic === 'typed'
  const value = typed
    ? 'Typed'
    : !frame.data
      ? '–'
      : isMic
        ? !frame.mic?.listening
          ? 'Off'
          : level
            ? Math.round(20 * Math.log10(level)) + ' dB'
            : '−∞ dB'
        : frame.speaker?.active
          ? 'On'
          : 'Idle'
  const { history, time } = frame
  // Bin by capture time so irregular updates and gaps never repeat old sound.
  const bins = Array.from({ length: 56 }, () => 0)
  for (const sample of history) {
    const i = bins.length - 1 - Math.floor((time - sample.at) / 64)
    if (i >= 0) bins[i] = Math.max(bins[i], sample[channel])
  }
  return (
    <div
      className={'live-level ' + channel}
      aria-label={typed ? 'Typed input' : name + ' ' + value}
      title={
        typed
          ? 'Typed input bypasses the microphone'
          : isMic
            ? 'Microphone RMS in dBFS'
            : 'Speaker activity'
      }
    >
      {typed ? <Keyboard size={17} /> : <Icon size={17} />}
      <svg viewBox="0 0 224 36" preserveAspectRatio="none" aria-hidden="true">
        {bins.map((v, i) => {
          const h = Math.min(17, Math.sqrt(v) * (isMic ? 40 : 21))
          return (
            <path
              key={i}
              d={'M' + (2 + i * 4) + ' ' + (18 - h) + 'v' + Math.max(0.1, h * 2)}
              opacity={h ? 0.55 + (0.45 * i) / bins.length : 0.24}
            />
          )
        })}
      </svg>
      <output>{value}</output>
    </div>
  )
}

export function LiveBar({ stream, toggle }: { stream: Stream; toggle: () => void }) {
  const { frame, paused } = stream
  return (
    <div className="player live-bar" aria-label="Live stream controls">
      <button
        className="pause-feed"
        onClick={toggle}
        disabled={!frame.data && !paused}
        title={
          paused
            ? 'Return to the latest state (Space)'
            : 'Freeze this view while the assistant continues (Space)'
        }
      >
        {paused ? <Radio size={17} /> : <Pause size={15} fill="currentColor" />}
        {paused ? 'Go live' : 'Pause view'}
      </button>
      <time title="Session time">{frame.data ? elapsed(frame.time) : '--:--:--'}</time>
      <Level frame={frame} channel="mic" />
      <Level frame={frame} channel="speaker" />
    </div>
  )
}
