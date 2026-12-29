import { useEffect, useRef, useState } from 'react'
import {
  decode,
  project,
  sampleLevels,
  type Connection,
  type LiveFrame,
  type Snapshot,
  type Reading,
} from './model'

export const liveToken = new URLSearchParams(location.search).get('live')

// Maintain one displayed snapshot and one latest snapshot. Inspecting a call
// never blocks the stream or builds up a playback queue.
export function useStream() {
  const [connection, setConnection] = useState<Connection>('connecting')
  const [frame, display] = useState(() => project(undefined, 'connecting'))
  const [paused, setPaused] = useState(false)
  const frozen = useRef(false)
  const latest = useRef<LiveFrame>(frame)

  useEffect(() => {
    if (liveToken === null) return
    let source: EventSource
    let previous: Snapshot | undefined
    let history: Reading[] = []
    let timeout: number
    let stopped = false
    function push(next: LiveFrame, status: Connection) {
      latest.current = next
      setConnection(status)
      if (!frozen.current) display(next)
    }
    function offline(status: Connection) {
      previous = undefined
      history = []
      push(project(undefined, status), status)
    }
    function retry() {
      if (stopped) return
      source.close()
      clearTimeout(timeout)
      offline('disconnected')
      timeout = window.setTimeout(connect, 1500)
    }
    function connect() {
      source = new EventSource('/api/v1/events?live=' + encodeURIComponent(liveToken!))
      // The server sends a heartbeat even during long silent model loads.
      timeout = window.setTimeout(retry, 4500)
      source.onerror = retry
      source.onmessage = (event) => {
        if (stopped) return
        const next = decode(event.data)
        if (!next) return retry()
        if (next.phase === 'stopped') {
          stopped = true
          source.close()
          clearTimeout(timeout)
          offline('stopped')
          return
        }
        if (next.session !== previous?.session) history = []
        else {
          if (next.seq <= previous.seq) return
          if (JSON.stringify(previous.config) === JSON.stringify(next.config)) next.config = previous.config
        }
        previous = next
        history = sampleLevels(history, next)
        clearTimeout(timeout)
        timeout = window.setTimeout(retry, 4500)
        push(project(next, 'connected', history), 'connected')
      }
    }
    connect()
    return () => {
      stopped = true
      clearTimeout(timeout)
      source.close()
    }
  }, [])
  function pause() {
    if (!frame.data || frozen.current) return
    frozen.current = true
    setPaused(true)
  }
  function goLive() {
    frozen.current = false
    setPaused(false)
    display(latest.current)
  }
  return liveToken === null ? undefined : { connection, frame, paused, pause, goLive }
}
export type Stream = NonNullable<ReturnType<typeof useStream>>
