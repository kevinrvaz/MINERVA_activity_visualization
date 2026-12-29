import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Maximize,
  Minimize,
  Minus,
  Mouse,
  MonitorPlay,
  Play,
  Pause,
  Plus,
  X,
  RotateCcw,
  Route,
  Tags,
  Workflow,
} from 'lucide-react'
import { MapView, type MapProps } from '../pipeline/MapView'
import type { LabelMode } from './labels'
import type { NodeId } from '../pipeline/graph'
import { createScene, type BrainSession } from './scene'
import { activity, action, regionsByNode, type Activity, type RegionId } from '../pipeline/atlas'
import { Packet, Regions, StageIcon } from './Regions'
import './brain.css'
import './regions.css'

type Props = MapProps & {
  openMap: () => void
  presentation: boolean
  present: (on: boolean) => void
  toggle: () => void
  region?: RegionId
  chooseRegion: (id?: RegionId) => void
  session: BrainSession
}
type Preview = { id: RegionId; member?: NodeId }
export type BrainProps = Props & { labels: LabelMode; live: Activity; preview?: Preview }
export function BrainView(props: Props) {
  const {
    nodes,
    tour,
    step,
    onPick,
    full,
    expand,
    changeView,
    openMap,
    presentation,
    present,
    toggle,
    session,
    region,
    chooseRegion,
  } = props
  const host = useRef<HTMLDivElement>(null)
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const engine = useRef<ReturnType<typeof createScene>>(null)
  const [labels, setLabels] = useState<LabelMode>(session.labels)
  const [routeOnly, highlight] = useState(session.routeOnly)
  const [preview, setPreview] = useState<Preview>()
  function pointAt(id?: RegionId, member?: NodeId) {
    setPreview((old) => (old?.id === id && old?.member === member ? old : id ? { id, member } : undefined))
  }
  const [failed, fail] = useState(false)
  const live = useMemo(() => activity(tour[step], props.telemetry), [tour, step, props.telemetry])
  const current = useRef<BrainProps>({ ...props, labels, live })
  const mode = presentation ? 'none' : labels
  function regionAt(e: React.MouseEvent<HTMLCanvasElement>) {
    if (mode !== 'auto') return
    const b = e.currentTarget.getBoundingClientRect()
    return engine.current?.pick((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height)
  }
  current.current = {
    ...props,
    labels: mode,
    routeOnly,
    live,
    preview: mode === 'auto' ? preview : undefined,
  }
  const hud = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!presentation) return
    if (failed) {
      present(false)
      return
    }
    let timer: number
    function wake() {
      hud.current?.classList.remove('hidden')
      clearTimeout(timer)
      timer = window.setTimeout(() => hud.current?.classList.add('hidden'), 1900)
    }
    const events = ['pointermove', 'pointerdown', 'keydown']
    for (const key of events) window.addEventListener(key, wake)
    wake()
    return () => {
      clearTimeout(timer)
      for (const key of events) window.removeEventListener(key, wake)
    }
  }, [presentation, failed])
  useLayoutEffect(() => {
    if (failed) {
      session.camera = undefined
      const resume = session.onReturn
      session.onReturn = undefined
      resume?.()
      return
    }
    const canvas = host.current!.querySelector('canvas')!
    const fallback = () => {
      engine.current?.finishFlight()
      fail(true)
    }
    canvas.addEventListener('webglcontextlost', fallback)
    try {
      engine.current = createScene(host.current!, current)
      if (!engine.current) fallback()
      else session.fly = engine.current.fly
    } catch (e) {
      console.warn('Cannot start the hologram', e)
      fallback()
    }
    return () => {
      session.fly = undefined
      canvas.removeEventListener('webglcontextlost', fallback)
      engine.current?.dispose()
      engine.current = null
    }
  }, [failed])
  useLayoutEffect(() => {
    engine.current?.request()
  })
  if (failed) return <MapView {...props} />
  const key = props.selected ?? (props.telemetry ? props.telemetry.subject : tour[step].node)
  const color = (id: NodeId) =>
    live.lit.has(id) && !live.quietNodes?.has(id) ? '#ffad58' : regionsByNode.get(id)!.color
  const labelText = labels === 'auto' ? 'Key labels' : labels === 'all' ? 'All labels' : 'No labels'
  return (
    <>
      {presentation && (
        <div ref={hud} className="presentation-hud">
          <button
            aria-label={
              props.telemetry
                ? props.playing
                  ? 'Pause view'
                  : 'Go live'
                : props.playing
                  ? 'Pause'
                  : 'Play'
            }
            onClick={toggle}
          >
            {props.playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <span>
            {props.telemetry ? (props.playing ? 'Live' : 'Paused') : step + 1 + ' / ' + tour.length} ·{' '}
            {tour[step].label}
          </span>
          <button
            aria-label="Exit presentation"
            title="Exit presentation (Esc)"
            onClick={() => present(false)}
          >
            <X size={17} />
          </button>
        </div>
      )}
      <div className="viewport-tools">
        <button
          className="icon square"
          title="Presentation view (C)"
          aria-label="Presentation view"
          onClick={() => present(true)}
        >
          <MonitorPlay />
        </button>
        <div className="camera-controls">
          <button
            className="icon"
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => engine.current?.zoom(1.25)}
          >
            <Plus />
          </button>
          <button
            className="icon"
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => engine.current?.zoom(0.8)}
          >
            <Minus />
          </button>
          <b />
          <button
            className="icon"
            aria-label="Reset camera"
            title="Reset camera (0)"
            onClick={() => engine.current?.reset()}
          >
            <RotateCcw />
          </button>
        </div>
        <button
          className="icon square"
          aria-label={full ? 'Exit expanded view' : 'Expand view'}
          title="Expand or restore (F)"
          onClick={expand}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div className="scene brain-scene" ref={host} data-labels={mode}>
        <canvas
          aria-label="Holographic brain"
          style={{ cursor: preview && mode === 'auto' ? 'pointer' : undefined }}
          onPointerDown={(e) => {
            pressed.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null
            pointAt()
          }}
          onPointerMove={(e) => {
            const start = pressed.current
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 5) pressed.current = null
            if (e.pointerType === 'mouse' && !e.buttons) pointAt(regionAt(e))
          }}
          onPointerLeave={() => pointAt()}
          onPointerCancel={() => {
            pressed.current = null
          }}
          onClick={(e) => {
            const start = pressed.current
            pressed.current = null
            if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 5 || mode !== 'auto')
              return
            const hit = regionAt(e)
            chooseRegion(hit === region ? undefined : hit)
          }}
        />
        <svg className="region-leaders" aria-hidden="true" />
        <svg className="leaders" aria-hidden="true">
          {nodes.map((n) => (
            <path key={n.id} stroke={color(n.id)} opacity={n.id === key ? 0.91 : 0.55} />
          ))}
        </svg>
        <div className="annotations">
          {nodes.map((n) => (
            <button
              key={n.id}
              className={
                'brain-node' +
                (n.disabled ? ' off' : '') +
                (live.lit.has(n.id) && !live.quietNodes?.has(n.id) ? ' active' : '')
              }
              aria-label={n.name}
              aria-description={action(n.id, props.config) + ' · ' + (n.disabled ?? live.status(n.id))}
              aria-current={key === n.id ? 'step' : undefined}
              data-node={n.id}
              data-status={live.status(n.id)}
              onClick={() => onPick(n.id)}
              style={{ '--tint': color(n.id) }}
            >
              <i>
                <StageIcon node={n.id} config={props.config} />
              </i>
              <span>
                {mode === 'auto' ? action(n.id, props.config) + ' · ' : ''}
                {n.name}
              </span>
            </button>
          ))}
        </div>
        <Packet live={live} step={step} tour={tour} />
        {mode === 'auto' && <Regions {...props} live={live} choose={chooseRegion} preview={pointAt} />}
      </div>
      <div className="scene-footer">
        <div className="orbit-help">
          <Mouse size={15} />
          <span>Drag to rotate</span>
          <b />
          Scroll to zoom
        </div>
        <div className="map-actions">
          <button
            className="unfocus label-choice"
            title="Cycle regions, all stage labels and a clear view"
            onClick={() => {
              session.labels = labels === 'auto' ? 'all' : labels === 'all' ? 'none' : 'auto'
              setLabels(session.labels)
              setPreview(undefined)
            }}
          >
            <Tags size={15} />
            {labelText}
          </button>
          <button
            className="unfocus route-button"
            aria-pressed={routeOnly}
            onClick={() => {
              session.routeOnly = !routeOnly
              highlight(!routeOnly)
            }}
          >
            <Route size={15} />
            Highlight route
          </button>
          <button className="pick-layer" onClick={openMap}>
            <Workflow size={16} />
            Map
          </button>
          <button className="pick-layer" onClick={changeView}>
            <Box size={16} />
            Robot view
          </button>
        </div>
      </div>
    </>
  )
}
