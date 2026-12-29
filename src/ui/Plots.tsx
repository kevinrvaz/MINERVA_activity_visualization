import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pageStart } from '../engine/paging'
import { fixed, percent } from '../engine/math'
import type { Tensor, StageTrace } from '../types'

export type Index = { row: number; col: number }
export function Heatmap({
  tensor,
  selected,
  choose,
}: {
  tensor: Tensor
  selected?: Index
  choose?: (cell: Index) => void
}) {
  const rows = tensor.values.length,
    cols = tensor.values[0].length
  const [offset, setOffset] = useState({ row: 0, col: 0 })
  const [hover, setHover] = useState<Index>()
  const max = Math.max(...tensor.values.map((row) => Math.max(...row.map(Math.abs))), 1e-9)
  const r = pageStart(offset.row, rows, 12),
    c = pageStart(offset.col, cols, 16)
  const grid = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<Index | null>(null)
  function focusCell(row: number, col: number) {
    const button = grid.current?.querySelector<HTMLButtonElement>(
      '[data-coordinate="' + row + '-' + col + '"]',
    )
    button?.focus()
    return !!button
  }
  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    const { row, col } = pendingFocus.current
    pendingFocus.current = null
    focusCell(row, col)
  }, [r, c])
  useEffect(() => {
    setHover(undefined)
    if (selected)
      setOffset({ row: pageStart(selected.row, rows, 12), col: pageStart(selected.col, cols, 16) })
  }, [selected?.row, selected?.col, rows, cols])
  const tab =
    selected && selected.row >= r && selected.row < r + 12 && selected.col >= c && selected.col < c + 16
      ? selected
      : { row: r, col: c }
  function navigate(event: React.KeyboardEvent<HTMLButtonElement>, row: number, col: number) {
    const dir: Record<string, number[]> = {
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
    }
    const d = dir[event.key]
    if (!d) return
    event.preventDefault()
    row += d[0]
    col += d[1]
    if (row < 0 || col < 0 || row >= rows || col >= cols) return
    // Enter can arrive before the next animation frame. Move focus in this
    // event, or in the layout effect when a different page must mount first.
    if (focusCell(row, col)) return
    pendingFocus.current = { row, col }
    setOffset({ row: pageStart(row, rows, 12), col: pageStart(col, cols, 16) })
  }
  function pager(kind: 'row' | 'col', len: number, n: number) {
    if (len <= n) return null
    const start = kind === 'row' ? r : c
    return (
      <div className="pager">
        <button
          aria-label={'Previous ' + kind + ' page'}
          disabled={start === 0}
          onClick={() => setOffset({ ...offset, [kind]: Math.max(0, start - n) })}
        >
          ‹
        </button>
        {kind} {start}–{Math.min(len - 1, start + n - 1)}
        <button
          aria-label={'Next ' + kind + ' page'}
          disabled={start + n >= len}
          onClick={() => setOffset({ ...offset, [kind]: start + n })}
        >
          ›
        </button>
      </div>
    )
  }
  const selection =
    selected && selected.row >= r && selected.row < r + 12 && selected.col >= c && selected.col < c + 16
      ? selected
      : undefined
  const active = hover ?? selection
  const v = active ? tensor.values[active.row]?.[active.col] : undefined
  return (
    <div className="heatmap">
      <div
        ref={grid}
        className="heat-grid"
        style={{ '--cols': Math.min(16, cols - c) }}
        onMouseLeave={() => setHover(undefined)}
      >
        {tensor.values.slice(r, r + 12).map((arr, a) =>
          arr.slice(c, c + 16).map((val, b) => {
            const row = r + a,
              col = c + b
            return (
              <button
                key={row + '-' + col}
                data-coordinate={row + '-' + col}
                tabIndex={tab.row === row && tab.col === col ? 0 : -1}
                onKeyDown={(e) => navigate(e, row, col)}
                onBlur={() => setHover(undefined)}
                aria-label={tensor.label + ' [' + row + ', ' + col + '] ' + fixed(val)}
                className={row === selected?.row && col === selected.col ? 'picked' : ''}
                style={{
                  '--heat': val < 0 ? '#ad89ff' : '#55ecca',
                  '--v': 0.08 + 0.92 * Math.abs(val / max),
                }}
                onFocus={() => setHover({ row, col })}
                onMouseEnter={() => setHover({ row, col })}
                onClick={() => {
                  setHover({ row, col })
                  choose?.({ row, col })
                }}
              />
            )
          }),
        )}
      </div>
      <div className="heat-foot">
        <span className="scale">
          − <i /> +
        </span>
        <span>
          {v !== undefined ? '[' + active?.row + ', ' + active?.col + '] ' + fixed(v) : 'Hover for values'}
        </span>
      </div>
      <div className="pagers">
        {pager('row', rows, 12)}
        {pager('col', cols, 16)}
      </div>
    </div>
  )
}
export function Bars({ values }: { values: number[] }) {
  const [tip, setTip] = useState(-1)
  const max = Math.max(...values.map(Math.abs), 1e-5)
  return (
    <div className="bars" onMouseLeave={() => setTip(-1)}>
      {values.map((v, i) => (
        <div
          key={i}
          onMouseEnter={() => setTip(i)}
          style={{ '--height': Math.max(3, Math.abs(v / max) * 48) + '%' }}
          className={v < 0 ? 'neg' : ''}
        >
          <b />
        </div>
      ))}
      {tip !== -1 && values[tip] !== undefined && (
        <output>
          [{tip}] {fixed(values[tip])}
        </output>
      )}
    </div>
  )
}
export function Choices({
  data,
  pick,
  action = 'Append',
}: {
  data: StageTrace
  pick?: (word: string) => void
  action?: string
}) {
  return (
    <div className="choices">
      {data.choices?.map(({ value, name }, i) => (
        <button
          key={i}
          disabled={!pick}
          onClick={() => pick?.(name)}
          title={pick ? action + ' ' + name : undefined}
        >
          <span>{name}</span>
          <b>
            <i style={{ width: percent(value) }} />
          </b>
          <span>{percent(value)}</span>
        </button>
      ))}
    </div>
  )
}
export function Stats({ tensor }: { tensor: Tensor }) {
  const v = tensor.values.flat()
  return (
    <dl className="stats">
      {[
        ['Min', tensor.min ?? Math.min(...v)],
        ['Mean', tensor.mean ?? v.reduce((a, b) => a + b, 0) / v.length],
        ['Max', tensor.max ?? Math.max(...v)],
      ].map(([k, value]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{fixed(Number(value))}</dd>
        </div>
      ))}
    </dl>
  )
}
