import { ArrowRight, AudioLines, ScanSearch } from 'lucide-react'
import { observe, type Comparison as Pair, type Observation, type Sample } from '../data/transformations'
import { percent } from '../engine/math'
import type { View } from '../pipeline/tour'
import type { ExecutionTrace, Matrix, Settings } from '../types'
import { frameURL } from './frames'
import './comparison.css'

type Props = {
  trace: ExecutionTrace
  pair: Pair
  settings: Settings
  frame?: View
  side?: 'before' | 'after'
  choose: (side?: 'before' | 'after') => void
  inspect: (sample: Sample) => void
}
const sample = (values: number[], limit: number) =>
  Array.from(
    { length: Math.min(limit, values.length) },
    (_, i) => values[Math.floor((i * values.length) / Math.min(limit, values.length))],
  )
const maxAbs = (a: number[]) => Math.max(1e-10, ...a.map(Math.abs))

function Tiles({
  grid,
  spatial = false,
  attention,
  selected,
}: {
  grid: Matrix
  spatial?: boolean
  attention?: boolean
  selected?: number
}) {
  const rows = Math.min(18, grid.length),
    cols = Math.min(attention && selected !== undefined ? 64 : 23, grid[0].length)
  const w = spatial ? 66 : 106
  const strideX = w / cols,
    strideY = 66 / rows
  const scale = maxAbs(grid.flat())
  const y = selected === undefined ? undefined : Math.floor((selected * rows) / grid.length)
  return (
    <g transform={'translate(' + (116 - w) / 2 + ' 2)'}>
      {Array.from({ length: rows }, (_, r) => (
        <g key={r}>
          {Array.from({ length: cols }, (_, c) => {
            const v =
              grid[
                selected !== undefined && r === y ? selected : Math.floor(((r + 0.5) * grid.length) / rows)
              ][Math.floor(((c + 0.5) * grid[0].length) / cols)] / scale
            return (
              <rect
                x={c * strideX}
                y={r * strideY}
                width={strideX - (spatial ? 0.28 : Math.min(strideX * 0.21, 0.85))}
                height={strideY - (spatial ? 0.28 : 0.85)}
                rx={spatial ? 0.1 : 0.6}
                key={c}
                fill={v < 0 ? '#ab95ff' : 'currentColor'}
                opacity={0.055 + 0.945 * Math.sqrt(Math.abs(v))}
              />
            )
          })}
        </g>
      ))}
      {attention && y !== undefined && (
        <rect
          x={-1}
          y={y * strideY - 0.5}
          width={w + 1.6}
          height={strideY}
          stroke="#fff"
          strokeWidth={1}
          fill="none"
        />
      )}
    </g>
  )
}

function Patches({ values }: { values: Matrix }) {
  const side = Math.sqrt(values.length)
  const width = 66 / side
  const max = maxAbs(values.flat())
  return (
    <g transform="translate(25 2)">
      {values.map((v, i) => {
        const cols = 4
        const sx = (width - 2) / cols,
          sy = (width - 2) / Math.ceil(v.length / cols)
        return (
          <g
            key={i}
            transform={'translate(' + (i % side) * width + ' ' + Math.floor(i / side) * width + ')'}
          >
            <rect width={width - 1} height={width - 1} rx={1} opacity={0.1} />
            {v.map((n, j) => (
              <rect
                key={j}
                x={0.5 + (j % cols) * sx}
                y={0.5 + Math.floor(j / cols) * sy}
                width={sx - 0.3}
                height={sy - 0.3}
                fill={n < 0 ? '#ac96ff' : 'currentColor'}
                opacity={0.12 + 0.88 * Math.sqrt(Math.abs(n) / max)}
              />
            ))}
          </g>
        )
      })}
      <path d="M33 0V66M0 33H66" stroke="#081422" strokeWidth="2.2" />
    </g>
  )
}

function Line({ data, dots = false, pitch = false }: { data: number[]; dots?: boolean; pitch?: boolean }) {
  const values = sample(data, 140)
  const max = maxAbs(values)
  const x = (i: number) => 5 + (i * 106) / Math.max(1, values.length - 1)
  const y = (v: number) => (pitch ? 61 - (50 * v) / Math.max(240, max) : 35 - (v * 28) / max)
  return (
    <>
      <path d="M5 35H111" stroke="currentColor" strokeOpacity={0.24} strokeDasharray="2 2" />
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth={dots ? 0.6 : 1.35}
        opacity={dots ? 0.45 : 1}
        points={values.map((v, i) => x(i) + ',' + y(v)).join(' ')}
      />
      {dots && values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={1.25} />)}
      {pitch && (
        <text x={58} y={67} textAnchor="middle" fontSize={10}>
          {Math.round(Math.min(...values))} – {Math.round(Math.max(...values))} Hz
        </text>
      )}
    </>
  )
}

function Columns({
  data,
  positive = false,
  index,
}: {
  data: number[]
  positive?: boolean
  index?: number
}) {
  const values = sample(data, 32)
  const step = 106 / values.length,
    max = maxAbs(values)
  return (
    <>
      <path d={positive ? 'M4 61 H112' : 'M4 35 H112'} stroke="currentColor" strokeOpacity={0.22} />
      {values.map((v, i) => {
        const h = Math.max(0.8, Math.abs(v / max) * (positive ? 52 : 29))
        return (
          <rect
            key={i}
            x={5 + i * step + 0.5}
            y={positive ? 61 - h : v >= 0 ? 35 - h : 35}
            height={h}
            width={step - 1}
            rx={Math.min((step - 1) / 2, 1.6)}
            opacity={
              index === undefined || Math.floor((index * values.length) / data.length) === i ? 0.96 : 0.4
            }
            fill={v < 0 ? '#ad99ff' : 'currentColor'}
          />
        )
      })}
    </>
  )
}

function Sketch({
  observation,
  trace,
  token,
  frame,
}: {
  observation: Observation
  trace: ExecutionTrace
  token: number
  frame?: View
}) {
  const {
    source,
    tensor: { values },
    data,
  } = observation
  const row = Math.max(0, Math.min(token, values.length - 1))
  const kind = source.sketch
  if (kind === 'image' && frame) {
    const quadrant = trace.visualTokens ? token % 4 : undefined
    return (
      <span className="example-image">
        <img src={frameURL[frame]} alt={frame + ' illustration'} />
        {quadrant !== undefined && (
          <i style={{ left: (quadrant % 2) * 50 + '%', top: Math.floor(quadrant / 2) * 50 + '%' }} />
        )}
      </span>
    )
  }
  if (kind === 'chirp')
    return (
      <div className="demo-chirp">
        <AudioLines size={31} />
        <span>8 s chirp</span>
      </div>
    )
  if (kind === 'pattern')
    return (
      <div className="demo-pattern" title="Illustration of the checkerboard and disk">
        <i />
      </div>
    )
  if (kind === 'words' || kind === 'ids') {
    const start = Math.max(trace.visualTokens ?? 0, Math.min(row - 1, trace.tokens.length - 3))
    return (
      <div className="example-words">
        {trace.tokens.slice(start, start + 3).map((word, i) => (
          <span key={i} className={start + i === row ? 'chosen' : ''}>
            {kind === 'words' ? word : '#' + values[start + i][0]}
          </span>
        ))}
      </div>
    )
  }
  if (kind === 'scores' && data.choices) {
    const ranked = [...data.choices].sort((a, b) => b.value - a.value).slice(0, 3)
    return (
      <div className="example-scores">
        {ranked.map(({ name, value }) => (
          <div key={name}>
            <span>{name}</span>
            <b>{percent(value)}</b>
            <i style={{ width: 100 * value + '%' }} />
          </div>
        ))}
      </div>
    )
  }
  function chart() {
    switch (kind) {
      case 'samples':
      case 'sound':
      case 'wave':
      case 'curve':
        return <Line data={values.flat()} dots={kind === 'samples'} />
      case 'pitch':
        return <Line data={values.map((v) => v[0])} pitch />
      case 'bands':
        return <Tiles grid={values[0].map((_, i) => values.map((v) => v[i])).reverse()} />
      case 'image':
      case 'pixels':
        return <Tiles grid={values} spatial />
      case 'patches':
      case 'pooled':
        return <Patches values={values} />
      case 'duration':
        return <Columns data={values[0]} positive index={token} />
      case 'bars':
        return <Columns data={values[trace.tokens.length && !data.choices ? row : values.length - 1]} />
      case 'sequence':
      case 'attention':
        return <Tiles grid={values} attention selected={trace.tokens.length ? row : undefined} />
      case 'vectors':
        return (
          <g transform="translate(0 4)">
            {values.map((v, i) => (
              <g key={i} transform={'translate(0 ' + i * 16 + ') scale(1 .204)'}>
                <Columns data={v} />
              </g>
            ))}
          </g>
        )
      default:
        return <Tiles grid={values} />
    }
  }
  return (
    <svg viewBox="0 0 116 70" fill="currentColor" aria-hidden="true">
      {chart()}
    </svg>
  )
}

export function Comparison({ trace, pair, settings, frame, side, choose, inspect }: Props) {
  const current = observe(pair[side ?? 'after'], trace)
  const token = Math.max(0, Math.min(settings.token, trace.tokens.length - 1))
  function render(which: 'before' | 'after') {
    const observation = observe(pair[which], trace)
    const name = which === 'before' ? 'Before' : 'After'
    const source = observation.source
    return (
      <button
        className={'comparison-side ' + which}
        aria-pressed={side === which}
        aria-label={name + ' · ' + source.label}
        title={'Highlight ' + source.label.toLowerCase() + ' in the network'}
        onClick={() => choose(side === which ? undefined : which)}
      >
        <span className="comparison-key">
          <i />
          {name}
        </span>
        <span className="comparison-sketch">
          <Sketch observation={observation} trace={trace} token={token} frame={frame} />
        </span>
        <span className="comparison-label">{source.label}</span>
      </button>
    )
  }
  return (
    <div className="comparison" data-stage={pair.after.stage}>
      <div className="comparison-pair">
        {render('before')}
        <ArrowRight className="change-arrow" size={16} />
        {render('after')}
      </div>
      <div className="comparison-meta">
        <span>
          {side ? current.tensor.label : trace.kind === 'recorded' ? 'Recorded sample' : 'Scaled example'}
        </span>
        <button className="inspect-sample" onClick={() => inspect(current.source)}>
          <ScanSearch size={14} /> Inspect values
        </button>
      </div>
    </div>
  )
}
