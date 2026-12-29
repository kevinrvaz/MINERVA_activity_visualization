import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Focus, RotateCcw, Sigma } from 'lucide-react'
import { ObservedCall, type LiveInspection } from '../live/Calls'
import { models, stacks } from '../data/models'
import { hasRecording } from '../data/cache'
import { colorOf, isGemma, layerInfo } from '../data/bolt'
import { recording } from '../engine/traces'
import { visibleTensors, words } from '../engine/math'
import {
  defaults,
  type Mode,
  type ExecutionTrace,
  type Settings,
  type WorkerResponse,
  type VisionSelection,
} from '../types'
import type { NetworkId, NodeId } from '../pipeline/graph'
import { regionsByNode } from '../pipeline/atlas'
import type { Cell, Coordinate } from '../scene/geometry'
import Viewport from '../scene/Viewport'
import type { View } from '../pipeline/tour'
import { sampleFrame } from './frames'
import { Frame } from './Signal'
import { Header } from './Shell'
import { Dialog } from './Dialog'
import { Player } from './Player'
import { Next, Progress, StepList, usePlayback, useShortcuts } from './Playback'
import { Range } from './Range'
import { Heatmap, Stats, Choices } from './Plots'
import { Comparison } from './Comparison'
import { comparisonFor, type Sample } from '../data/transformations'
import type { Side } from '../scene/guide'

function useTrace(id: NetworkId, settings: Settings, views?: View[]) {
  const [trace, setTrace] = useState<ExecutionTrace>()
  const [error, setError] = useState('')
  const worker = useRef<Worker | null>(null)
  const sequence = useRef(0)
  useEffect(() => {
    if (hasRecording(id)) {
      let current = true
      recording(id)
        .then((data) => {
          if (current) setTrace(data)
        })
        .catch((e) => {
          if (current) setError(e.message)
        })
      return () => {
        current = false
      }
    }
    const w = new Worker(new URL('../engine/simulator.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onerror = () => setError('The simulation worker could not start. Reload the page to retry.')
    w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.key !== sequence.current) return
      setError(data.error ?? '')
      if (data.trace) setTrace(data.trace)
    }
    return () => w.terminate()
  }, [id])
  useEffect(() => {
    if (hasRecording(id)) return
    const key = ++sequence.current
    let current = true
    const delay = setTimeout(async () => {
      try {
        const frames =
          settings.includeFrames && views ? await Promise.all(views.map(sampleFrame)) : undefined
        if (current)
          worker.current?.postMessage({ key, graph: models[id], settings: { ...settings, frames } })
      } catch {
        if (current)
          setError(
            'The example images could not be sampled. Turn off illustrations in Experiment to use a generated input.',
          )
      }
    }, 24)
    return () => {
      current = false
      clearTimeout(delay)
    }
  }, [id, settings, views])
  return { trace, error }
}
type Props = {
  inspection?: LiveInspection
  id: NetworkId
  origin: NodeId
  fromMap: boolean
  frames?: View[]
  captured: boolean
  decoderId: NetworkId
  visionSelection?: VisionSelection
  open: (id: NetworkId, vision: VisionSelection) => void
  request: string
  reply: string
  machine: boolean
  home: () => void
  library: () => void
  help: () => void
  reduced: boolean
  blocked: boolean
}
export function Network({
  inspection,
  id,
  origin,
  fromMap,
  frames,
  captured,
  decoderId,
  visionSelection,
  open,
  request,
  reply,
  machine,
  home,
  library,
  help,
  reduced,
  blocked,
}: Props) {
  const graph = models[id]
  const illustration = frames?.length && (id === 'vision' || isGemma(id))
  const initial = useMemo(() => {
    const includeFrames = !!illustration && (id === 'vision' || captured || !!visionSelection)
    // A later word can attend to earlier pieces. A visual handoff instead
    // starts on the first row from the camera view the visitor selected.
    const word = Math.max(
      0,
      words(request).findLastIndex((piece) => /[\p{L}\p{N}]/u.test(piece)),
    )
    return {
      ...defaults(graph),
      includeFrames,
      token: isGemma(id) ? (includeFrames ? (visionSelection?.frameIndex ?? 0) * 4 : word) : 0,
      visionGain: visionSelection?.gain,
      prompt: id === 'kokoro' ? reply || graph.prompt! : request,
      machine,
    }
  }, [graph, illustration, id, request, reply, captured, visionSelection, machine])
  const [mode, setMode] = useState<Mode>('Learn')
  const [settings, setSettings] = useState<Settings>(initial)
  const [focused, setFocused] = useState(false)
  const [full, setFull] = useState(false)
  const [canRender, setCanRender] = useState(true)
  const [popup, show] = useState<'layers' | 'steps' | null>(null)
  const [highlight, setHighlight] = useState<Side>()
  const [tensorIndex, setIndex] = useState(0)
  const [cell, setCell] = useState<Coordinate>()
  const { trace, error } = useTrace(id, settings, frames)
  const play = usePlayback(graph.stages.length, 4500)
  const { step: stage, speed, playing } = play
  const scroll = useRef<HTMLDivElement>(null)
  const st = graph.stages[stage]
  const comparison = useMemo(
    () => (mode === 'Learn' ? comparisonFor(id, stage, settings.token, trace) : undefined),
    [mode, id, stage, settings.token, trace],
  )
  const data = trace?.stages[stage]
  const tensors = data ? visibleTensors(data) : []
  const selected = tensors[tensorIndex] ? tensorIndex : 0
  const t = tensors[selected]
  const active =
    cell &&
    cell.stage === stage &&
    cell.tensor === selected &&
    t?.values[cell.row]?.[cell.col] !== undefined
      ? cell
      : undefined
  const allStacks = stacks[id] ?? []
  const decoder = allStacks.length > 1 && stage >= 4
  const stack = allStacks[decoder ? 1 : 0]
  const layer = decoder ? settings.decoderLayer : settings.layer
  const head = decoder ? settings.decoderHead : settings.head
  const nav = graph.stages.map((s, i) => ({ label: s.label, color: colorOf(graph, i) }))
  const recorded = hasRecording(id)
  function seek(i: number, fraction = 0) {
    play.seek(i, fraction)
    setHighlight(undefined)
    setCell(undefined)
    setIndex(0)
  }
  function inspectSample(sample: Sample) {
    seek(sample.stage)
    setIndex(sample.tensor)
    if (trace) {
      const data = trace.stages[sample.stage]
      const { values } = visibleTensors(data)[sample.tensor]
      // Reveal the same position even on later pages of the heatmap.
      const tokenRow =
        trace.tokens.length &&
        !data.choices &&
        ['words', 'ids', 'bars', 'image', 'sequence', 'attention'].includes(sample.sketch)
      if (tokenRow || ['scores', 'bars', 'duration'].includes(sample.sketch)) {
        const row = tokenRow ? Math.min(settings.token, values.length - 1) : values.length - 1
        const col =
          sample.sketch === 'duration'
            ? Math.min(settings.token, values[row].length - 1)
            : sample.sketch === 'attention' || sample.sketch === 'scores'
              ? values[row].indexOf(Math.max(...values[row]))
              : 0
        setCell({ stage: sample.stage, tensor: sample.tensor, row, col })
      }
    }
    modeTo('Inspect')
    setFocused(false)
  }
  function modeTo(m: Mode) {
    setHighlight(undefined)
    play.play(false)
    setMode(m)
    setFull(false)
  }
  function patch(p: Partial<Settings>) {
    play.play(false)
    setSettings((prev) => ({ ...prev, ...p }))
    setCell(undefined)
  }
  function select(i: number, c?: Cell) {
    seek(i)
    if (c) {
      setCell(c)
      setIndex(c.tensor)
      setFull(false)
      setMode('Inspect')
    }
  }
  function setTensorIndex(i: number) {
    play.play(false)
    setIndex(i)
    setCell(undefined)
  }
  function inspectLayer(n: number) {
    patch(decoder ? { decoderLayer: n } : { layer: n })
  }
  function layers() {
    play.play(false)
    show('layers')
  }
  function escape() {
    if (!focused && !full) home()
  }
  useEffect(() => {
    if (blocked) play.play(false)
  }, [blocked])
  useEffect(() => {
    // Autoplay advances independently. Preserve a cell picked in the same event as a stage change.
    if (playing) {
      setHighlight(undefined)
      setIndex(0)
      setCell(undefined)
    }
    scroll.current?.scrollTo(0, 0)
  }, [stage])
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [mode])
  useEffect(() => {
    const item = scroll.current?.querySelector<HTMLElement>('.token-options .selected')
    if (!item) return
    const list = item.parentElement!
    const top = item.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0 || top + item.offsetHeight > list.clientHeight) {
      list.scrollTop += top - (list.clientHeight - item.offsetHeight) / 2
    }
  }, [settings.token, trace, mode, stage, full])
  useShortcuts({ seek, toggle: play.toggle, step: stage, count: nav.length, escape, help, library })
  const info = layerInfo(id, layer)
  const controls = stack && (
    <div className="layer-controls">
      <button onClick={layers}>
        <span>
          {stack.label} · Layer {layer} of {stack.layers}
        </span>
        {isGemma(id) && info.type}
        <ChevronRight size={14} />
      </button>
      <Range name="Layer" min={1} max={stack.layers} step={1} value={layer} onChange={inspectLayer} />
      <Range
        name="Attention head"
        min={1}
        max={stack.heads}
        step={1}
        value={head + 1}
        onChange={(n) => patch(decoder ? { decoderHead: n - 1 } : { head: n - 1 })}
      />
      {isGemma(id) && (
        <small>
          {info.shared
            ? 'Reuses keys and values from layer ' + info.source + '.'
            : 'Computes its own keys and values.'}{' '}
          {info.full
            ? 'All previous tokens are visible.'
            : 'The demo window spans ' + settings.window + ' tokens.'}
        </small>
      )}
    </div>
  )
  const heading = mode === 'Learn' ? 'Walkthrough' : mode === 'Inspect' ? 'Inspector' : 'Experiment'
  const experiment = mode === 'Experiment'
  return (
    <div className={'app network-app' + (full ? ' expanded' : '') + (reduced ? ' reduced' : '')}>
      <Header {...{ mode, setMode: modeTo, home, help, library }} />
      <main>
        <section className="stage-area" aria-label="Network visualization">
          <div className="stage-window">
            <div className="background-grid" />
            <div className="model-heading">
              <div className="network-trail" role="navigation" aria-label="Network location">
                <button
                  onClick={home}
                  className="return-pipeline"
                  aria-label="Pipeline"
                  aria-keyshortcuts="Escape"
                  aria-description={fromMap ? 'Return to the map' : 'Return to the brain'}
                  title={fromMap ? 'Return to the map (Esc)' : 'Return to the brain (Esc)'}
                >
                  <ChevronLeft size={14} /> {fromMap ? 'Map' : 'Brain'}
                </button>
                <ChevronRight size={12} />
                <span>{regionsByNode.get(origin)!.label}</span>
                <ChevronRight size={12} />
                <span>{graph.name}</span>
                <ChevronRight size={12} />
                <span aria-current="step">{st.label}</span>
              </div>
              <h1>
                <button onClick={library}>
                  {graph.name}
                  <ChevronDown />
                </button>
              </h1>
              <div className="model-meta">
                <span>{graph.maker}</span>
                <i />
                <span>
                  {stack ? stack.layers + ' ' + stack.label.toLowerCase() + ' layers' : graph.family}
                </span>
                <button className="badge" onClick={help}>
                  <b />
                  {recorded ? (inspection ? 'Recorded example' : 'Recorded') : 'Simulation'}
                </button>
              </div>
            </div>
            {trace && (
              <Viewport
                {...{
                  trace,
                  graph,
                  comparison,
                  highlight,
                  settings,
                  stage,
                  speed,
                  reduced,
                  playing,
                  select,
                  full,
                  setFull,
                  focused,
                  setFocused,
                  setTensorIndex,
                  setCanRender,
                  layers,
                }}
                setToken={(token) => patch({ token })}
                tensorIndex={selected}
                cell={active}
              />
            )}
            {(!trace || error) && (
              <div className="loading" role={error ? 'alert' : 'status'}>
                {error || 'Preparing network…'}
              </div>
            )}
          </div>
          <Player graph={graph} {...play} seek={seek} />
        </section>
        {!full && (
          <aside className="panel" aria-label="Network details">
            <div className="panel-scroll" ref={scroll}>
              {inspection && <ObservedCall {...{ inspection, origin, id }} />}
              <Progress
                steps={nav}
                step={stage}
                seek={seek}
                open={() => {
                  play.play(false)
                  show('steps')
                }}
                title={heading}
              />
              <h2>{comparison?.title ?? st.title}</h2>
              <p className="explanation">{comparison?.lesson ?? st.description}</p>
              {trace && comparison && (
                <Comparison
                  key={stage}
                  trace={trace}
                  settings={settings}
                  frame={
                    settings.includeFrames
                      ? frames?.[isGemma(id) ? Math.floor(settings.token / 4) : settings.frameIndex]
                      : undefined
                  }
                  pair={comparison}
                  side={highlight}
                  choose={(side) => {
                    play.play(false)
                    setHighlight(side)
                  }}
                  inspect={inspectSample}
                />
              )}
              {illustration && experiment && (
                <label className="switch-row">
                  Use scenario illustrations
                  <input
                    role="switch"
                    type="checkbox"
                    checked={settings.includeFrames}
                    onChange={(e) => patch({ includeFrames: e.target.checked, token: 0 })}
                  />
                </label>
              )}
              {trace && data && t && (
                <>
                  {id === 'vision' && settings.includeFrames && frames && (
                    <>
                      <div className="section-label">
                        Encoder input <small>{captured ? 'Illustration' : 'Scenario preview'}</small>
                      </div>
                      <div className="frames choose-frame">
                        {frames.map((view, i) => (
                          <button
                            key={view}
                            aria-label={'Encode ' + view.toLowerCase() + ' view'}
                            aria-pressed={settings.frameIndex === i}
                            onClick={() => patch({ frameIndex: i })}
                          >
                            <Frame view={view} />
                          </button>
                        ))}
                      </div>
                      {stage === graph.stages.length - 1 && (
                        <button
                          className="outlined wide"
                          onClick={() =>
                            open(decoderId, { frameIndex: settings.frameIndex, gain: settings.gain })
                          }
                        >
                          Follow into {models[decoderId].name}
                          <ChevronRight size={16} />
                        </button>
                      )}
                    </>
                  )}
                  {!!trace.visualTokens && stage < 2 && (
                    <p className="record-note">
                      {trace.visualTokens} visual tokens from {frames?.join(' → ')} precede the text. Each
                      view contributes four projected vectors.{' '}
                      {!captured && 'These are preview images from the scenario.'}
                    </p>
                  )}
                  {recorded && (
                    <p className="record-note">
                      {trace.input}. Sampled ONNX values from a separate test input.
                    </p>
                  )}
                  {experiment && !recorded && (
                    <>
                      {graph.prompt ? (
                        <label className="prompt">
                          <span className="section-label">Input text</span>
                          <textarea
                            value={settings.prompt}
                            maxLength={384}
                            onChange={(e) => patch({ prompt: e.target.value, token: 0 })}
                          />
                          <small>Up to 48 demo tokens.</small>
                        </label>
                      ) : (
                        !settings.includeFrames && (
                          <Range
                            name={id === 'vision' ? 'Object X' : 'Tone frequency'}
                            min={0.05}
                            max={1}
                            step={0.05}
                            value={settings.x}
                            onChange={(x) => patch({ x })}
                          />
                        )
                      )}
                      {!graph.prompt && !settings.includeFrames && (
                        <Range
                          name={id === 'vision' ? 'Object Y' : 'Envelope phase'}
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={settings.y}
                          onChange={(y) => patch({ y })}
                        />
                      )}
                      <Range
                        name={isGemma(id) ? 'Attention gain' : 'Signal gain'}
                        min={0.1}
                        max={2}
                        step={0.1}
                        value={settings.gain}
                        onChange={(gain) => patch({ gain })}
                      />
                      {isGemma(id) && (
                        <Range
                          name="Local window"
                          min={1}
                          max={32}
                          step={1}
                          value={settings.window}
                          onChange={(window) => patch({ window })}
                        />
                      )}
                      {id === 'kokoro' && (
                        <label className="switch-row">
                          Machine pitch
                          <input
                            role="switch"
                            type="checkbox"
                            checked={settings.machine}
                            onChange={(e) => patch({ machine: e.target.checked })}
                          />
                        </label>
                      )}
                      {id !== 'vision' && id !== 'silero' && (
                        <Range
                          name="Temperature"
                          min={0.2}
                          max={2}
                          step={0.1}
                          value={settings.temperature}
                          onChange={(temperature) => patch({ temperature })}
                        />
                      )}
                      <button
                        className="subtle reset-experiment"
                        onClick={() => {
                          patch(initial)
                          seek(0)
                          setFocused(false)
                        }}
                      >
                        <RotateCcw size={13} /> Reset experiment
                      </button>
                    </>
                  )}
                  {experiment && recorded && (
                    <p className="subnote">
                      This recording is fixed. Switch tensors below to compare measurements from the same
                      inference.
                    </p>
                  )}
                  {trace.tokens.length > 0 &&
                    (stage < 2 ||
                      mode === 'Inspect' ||
                      (comparison && stage < graph.stages.length - 1)) && (
                      <>
                        <div className="section-label">
                          Tokens <small>{trace.tokens.length} total</small>
                        </div>
                        <div className="token-options">
                          {trace.tokens.map((s, i) => (
                            <button
                              key={i}
                              aria-pressed={settings.token === i}
                              className={settings.token === i ? 'selected' : ''}
                              onClick={() => patch({ token: i })}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  {stack && mode !== 'Learn' && controls}
                  {data.choices && !comparison && <Choices data={data} />}
                  {comparison && id === 'vision' && <p className="subnote">{data.detail}</p>}
                  <details key={mode + '-' + stage} className="values-detail" open={!comparison}>
                    <summary>
                      Tensor values <ChevronDown size={15} />
                    </summary>
                    <div className="section-label">
                      Tensor<span className="minor shape">{t.shape.join(' × ')}</span>
                    </div>
                    <select
                      className="tensor-dropdown"
                      aria-label="Tensor"
                      value={selected}
                      onChange={(e) => setTensorIndex(Number(e.target.value))}
                    >
                      {tensors.map((t, i) => (
                        <option key={i} value={i}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <Heatmap
                      key={stage + '-' + selected}
                      tensor={t}
                      selected={active}
                      choose={(pos) => {
                        play.play(false)
                        setCell({ stage, tensor: selected, ...pos })
                      }}
                    />
                    {active && (
                      <div className="value">
                        [{active.row}, {active.col}] = {t.values[active.row][active.col].toPrecision(7)}
                      </div>
                    )}
                    {(!comparison || id !== 'vision') && <p className="subnote">{data.detail}</p>}
                    {mode === 'Inspect' && <Stats tensor={t} />}
                    {canRender && (
                      <button
                        className="outlined wide tensor-view"
                        onClick={() => {
                          play.play(false)
                          setFocused(!focused)
                          if (!focused && window.innerWidth <= 900) window.scrollTo(0, 0)
                        }}
                      >
                        <Focus size={15} />
                        {focused ? 'Exit 3D tensor' : 'Open 3D tensor'}
                        <ChevronRight size={16} />
                      </button>
                    )}
                  </details>
                  <details className="equation">
                    <summary>
                      <Sigma size={16} />
                      View equation
                      <ChevronDown size={15} />
                    </summary>
                    <pre>{st.math}</pre>
                    <span>Shape · {st.shape}</span>
                  </details>
                  {mode === 'Inspect' && (
                    <>
                      <div className="section-label">Full model specifications</div>
                      <dl className="facts">
                        {graph.facts.map(([k, v]) => (
                          <div key={k}>
                            <dt>{k}</dt>
                            <dd>{v}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="subnote">
                        {recorded
                          ? 'Grid coordinates index the sample. Statistics describe the full tensor.'
                          : 'Grid values come from a deterministic, scaled calculation with generated weights. Rankings are illustrative.'}
                      </p>
                      {graph.source && (
                        <a href={graph.source} target="_blank" rel="noreferrer">
                          Model reference <ChevronRight size={13} />
                        </a>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
            <Next steps={nav} step={stage} seek={seek} />
          </aside>
        )}
      </main>
      {popup === 'steps' && (
        <Dialog title="Network stages" close={() => show(null)}>
          <StepList
            steps={nav}
            step={stage}
            seek={(i) => {
              seek(i)
              show(null)
            }}
          />
        </Dialog>
      )}
      {popup === 'layers' && stack && (
        <Dialog title={stack.label + ' layers'} close={() => show(null)}>
          <div className="layer-dialog">
            <p>
              {isGemma(id)
                ? 'Each row ends with full attention. A highlighted source shows where a later layer reads shared keys and values.'
                : 'Select a block to inspect its computed features.'}
            </p>
            <div
              className="layers-grid"
              style={{ '--n': stack.layers === 42 ? 6 : stack.layers % 4 === 0 ? 4 : 6 }}
            >
              {Array.from({ length: stack.layers }, (_, index) => {
                const n = index + 1
                const full = isGemma(id) && layerInfo(id, n).full
                return (
                  <button
                    key={n}
                    title={'Layer ' + n}
                    aria-label={'Layer ' + n}
                    onClick={() => inspectLayer(n)}
                    className={
                      (full ? 'k1' : 'k0') +
                      (n === layer ? ' active' : isGemma(id) && info.source === n ? ' source' : '')
                    }
                  >
                    {n}
                  </button>
                )
              })}
            </div>
            <h3>
              Layer {layer} · {isGemma(id) ? info.type : stack.label}
            </h3>
            <p>
              {isGemma(id) && info.shared ? 'Shared keys and values from layer ' + info.source + '. ' : ''}
              {stack.heads} attention heads
            </p>
            <button
              className="primary"
              onClick={() => {
                show(null)
                modeTo('Inspect')
                seek(stack.stage)
              }}
            >
              Inspect layer {layer}
              <ChevronRight />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
