import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Focus,
  Maximize,
  Minimize,
  Minus,
  Mouse,
  Plus,
  RotateCcw,
  Scan,
  ChevronDown,
  Box,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { colorOf, isGemma } from '../data/bolt'
import { pageStart } from '../engine/paging'
import { visibleTensors } from '../engine/math'
import { View } from './view'
import type { Cell, Coordinate } from './geometry'
import type { ExecutionTrace, ModelGraph, Settings } from '../types'
import type { Comparison } from '../data/transformations'
import type { Side } from './guide'

export interface ViewportProps {
  comparison?: Comparison
  highlight?: Side
  graph: ModelGraph
  trace: ExecutionTrace
  stage: number
  settings: Settings
  select: (i: number, cell?: Cell) => void
  setToken: (i: number) => void
  layers: () => void
  reduced: boolean
  playing: boolean
  speed: number
  tensorIndex: number
  setTensorIndex: (i: number) => void
  focused: boolean
  setFocused: (v: boolean) => void
  cell?: Coordinate
  setCanRender: (v: boolean) => void
  full: boolean
  setFull: (full: boolean) => void
}
function NoGL({ graph, trace, select, stage }: ViewportProps) {
  return (
    <div className="nogl">
      <p>2D view · WebGL2 unavailable</p>
      <div>
        {graph.stages.map((s, i) => {
          const data = trace.stages[i].tensors[0].values.flat()
          return (
            <button
              key={i}
              className={stage === i ? 'current' : ''}
              style={{ '--tint': colorOf(graph, i) }}
              onClick={() => select(i)}
            >
              <span>
                {Array.from({ length: 50 }, (_, j) => (
                  <i key={j} style={{ opacity: 0.25 + 0.75 * Math.abs(Math.sin(data[j % data.length])) }} />
                ))}
              </span>
              {s.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
export default function Viewport(props: ViewportProps) {
  const {
    graph,
    stage,
    trace,
    select,
    settings,
    setToken,
    layers,
    reduced,
    playing,
    speed,
    full,
    setFull,
    tensorIndex,
    setTensorIndex,
    focused,
    setFocused,
    cell,
  } = props
  const ref = useRef<HTMLDivElement>(null),
    view = useRef<View | null>(null)
  const callback = useRef(select)
  callback.current = select
  const [failed, setFailed] = useState(false)
  const [startCell, setStartCell] = useState({ row: 0, col: 0 })
  const [compact, setCompact] = useState(false)
  const rows = compact ? 5 : 6,
    cols = compact ? 4 : 8
  const tensors = useMemo(() => visibleTensors(trace.stages[stage]), [trace, stage])
  const idx = tensors[tensorIndex] ? tensorIndex : 0,
    t = tensors[idx]
  const row = pageStart(startCell.row, t.values.length, rows),
    col = pageStart(startCell.col, t.values[0].length, cols)
  useEffect(() => {
    if (failed) {
      props.setCanRender(false)
      setFocused(false)
    }
  }, [failed, props.setCanRender, setFocused])
  useLayoutEffect(() => {
    if (!failed && ref.current) {
      const host = ref.current
      const resize = () => setCompact(host.clientWidth < 670 || host.clientHeight < 342)
      const observer = new ResizeObserver(resize)
      observer.observe(host)
      resize()
      return () => observer.disconnect()
    }
  }, [failed])
  useLayoutEffect(() => {
    if (focused)
      setStartCell(
        cell?.stage === stage && cell.tensor === idx
          ? { row: cell.row, col: cell.col }
          : { row: 0, col: 0 },
      )
  }, [stage, idx, focused, cell])
  function paging(axis: 'row' | 'col', length: number, start: number, size: number) {
    if (size >= length) return null
    const next = (d: number) => setStartCell({ row, col, [axis]: start + d * size })
    const name = axis === 'col' ? 'columns' : 'rows'
    return (
      <span className="slice-buttons">
        <button disabled={!start} aria-label={'Previous ' + name} onClick={() => next(-1)}>
          <ChevronLeft />
        </button>
        {axis} {start}–{Math.min(length, start + size) - 1}
        <button disabled={start + size >= length} aria-label={'Next ' + name} onClick={() => next(1)}>
          <ChevronRight />
        </button>
      </span>
    )
  }
  useLayoutEffect(() => {
    if (failed) return
    try {
      view.current = new View(ref.current!, {
        select: (i, cell) => callback.current(i, cell),
        focus: setFocused,
      })
    } catch (e) {
      console.warn('Using 2D view.', e)
      setFailed(true)
      return
    }
    const canvas = ref.current!.querySelector('canvas')!
    const lost = () => setFailed(true)
    canvas.addEventListener('webglcontextlost', lost)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      view.current?.dispose()
      view.current = null
    }
  }, [failed])
  useLayoutEffect(() => {
    view.current?.setData(graph, trace, settings.token, props.comparison)
  }, [graph, trace, settings.token, props.comparison])
  useLayoutEffect(() => {
    view.current?.compare(props.comparison, props.highlight)
  }, [props.comparison, props.highlight, trace, settings.token])
  useLayoutEffect(() => {
    view.current?.setSheet(focused ? { data: t, stage, idx, slice: { row, col, rows, cols } } : undefined)
  }, [focused, stage, t, idx, row, col, rows, cols])
  useLayoutEffect(() => {
    view.current?.mark(cell)
  }, [trace, cell, settings.token, focused, idx, row, col, rows, cols, props.comparison])
  useEffect(() => {
    view.current?.update(stage, reduced, playing, speed)
  }, [stage, reduced, playing, speed])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof HTMLElement && e.target.matches('input,textarea,select')) ||
        document.querySelector('dialog[open]')
      )
        return
      const m = view.current
      if (e.key === '+' || e.key === '=') m?.zoom(1.22)
      if (e.key === '-') m?.zoom(1 / 1.22)
      if (e.key === '0') m?.reset()
      if (e.key === 'r') m?.rotate()
      if (e.key === 'f') setFull(!full)
      if (e.key === 'Escape') {
        if (focused) m?.reset()
        else setFull(false)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [full, setFull, focused])
  const start = Math.max(0, Math.min(trace.tokens.length - 7, settings.token - 3))
  return (
    <>
      <div className="viewport-tools">
        {!failed && (
          <div className="camera-controls">
            <button
              className="icon"
              title="Zoom in (+)"
              aria-label="Zoom in"
              onClick={() => view.current?.zoom(1.25)}
            >
              <Plus />
            </button>
            <button
              className="icon"
              title="Zoom out (−)"
              aria-label="Zoom out"
              onClick={() => view.current?.zoom(0.8)}
            >
              <Minus />
            </button>
            <b />
            <button
              className="icon"
              aria-label="Focus selected stage"
              title="Focus selected stage"
              aria-pressed={focused}
              onClick={() => setFocused(!focused)}
            >
              <Focus />
            </button>
            <button
              className="icon"
              aria-label="Reset camera"
              title="Reset camera (0)"
              onClick={() => view.current?.reset()}
            >
              <RotateCcw />
            </button>
          </div>
        )}
        <button
          aria-label={full ? 'Exit expanded view' : 'Expand view'}
          title={full ? 'Exit expanded view (F)' : 'Expand view (F)'}
          className="icon square"
          onClick={() => setFull(!full)}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      {failed ? (
        <NoGL {...props} />
      ) : (
        <div className="scene" ref={ref}>
          <canvas aria-label={focused ? '3D tensor of ' + t.label : '3D network of ' + graph.name} />
          {focused && (
            <>
              <div className="sheet-controls">
                <span>{graph.stages[stage].label}</span>
                <select
                  value={idx}
                  aria-label="Expanded tensor"
                  onChange={(e) => setTensorIndex(Number(e.target.value))}
                >
                  {tensors.map((t, i) => (
                    <option value={i} key={i}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <span>
                  {t.values.length} × {t.values[0].length}
                </span>
              </div>
              <div className="slice-controls">
                {paging('row', t.values.length, row, rows)}
                {paging('col', t.values[0].length, col, cols)}
              </div>
            </>
          )}
          <div className="annotations">
            {isGemma(graph.id) && (
              <button
                data-kind="group"
                data-anchor="2"
                className="block-bracket"
                onClick={layers}
                title="Explore decoder layers"
              >
                Decoder block <strong>×{graph.layers}</strong>
                <ChevronDown size={13} />
              </button>
            )}
            {graph.stages[0].visual === 'tokens' &&
              trace.tokens.slice(start, start + 7).map((tok, i) => (
                <button
                  data-anchor={i}
                  data-kind="token"
                  className={'scene-token ' + (settings.token === i + start ? 'chosen' : '')}
                  key={i}
                  onClick={() => setToken(i + start)}
                  title={tok}
                  aria-label={tok}
                >
                  {i + start < (trace.visualTokens ?? 0) ? (
                    <span className="scene-image-token">
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                        {[0, 1, 2, 3].map((j) => (
                          <rect
                            key={j}
                            x={(j % 2) * 6}
                            y={Math.floor(j / 2) * 6}
                            width={5}
                            height={5}
                            rx="1"
                            fill="currentColor"
                            opacity={j === (i + start) % 4 ? 1 : 0.24}
                          />
                        ))}
                      </svg>
                      {tok[0]}
                      {((i + start) % 4) + 1}
                    </span>
                  ) : (
                    tok
                  )}
                </button>
              ))}
            {graph.stages.map((s, i) => (
              <button
                data-anchor={i}
                key={i}
                aria-current={stage === i ? 'step' : undefined}
                onClick={() => select(i)}
                onDoubleClick={() => setFocused(true)}
                className="scene-label"
                style={{ '--tint': colorOf(graph, i) }}
              >
                <i />
                {s.label}
              </button>
            ))}
          </div>
          <div className="cell-hint" hidden />
        </div>
      )}
      <div className="scene-footer">
        {!focused || failed ? (
          !failed && (
            <div className="orbit-help">
              <Mouse size={15} />
              <span>Drag to rotate</span>
              <b />
              Scroll to zoom
            </div>
          )
        ) : (
          <button className="unfocus" onClick={() => view.current?.reset()}>
            <Scan size={15} />
            Show full network <X size={13} />
          </button>
        )}
        {graph.layers && (
          <button className="pick-layer" onClick={layers}>
            <Box size={16} />
            Layer {String(settings.layer).padStart(2, '0')} <span>/ {graph.layers}</span>
            <ChevronDown size={14} />
          </button>
        )}
      </div>
    </>
  )
}
