import { useState, useEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, ChevronDown, ChevronRight, Workflow } from 'lucide-react'
import {
  initial,
  nodes,
  asrName,
  llmName,
  type Config,
  type NetworkId,
  type NodeId,
} from './pipeline/graph'
import { makeTour, scenarios, voiceRequired, type Scenario } from './pipeline/tour'
import { BrainView } from './brain/BrainView'
import type { BrainSession } from './brain/scene'
import { modelNode, type RegionId } from './pipeline/atlas'
import { MapView } from './pipeline/MapView'
import { Dialog } from './ui/Dialog'
import { Header, Help, Library } from './ui/Shell'
import { Experiment, Inspect, Learn, RobotPanel } from './ui/PipelinePanel'
import { Player } from './ui/Player'
import { Next, Progress, StepList, usePlayback, useShortcuts } from './ui/Playback'
import { Network } from './ui/Network'
import { models } from './data/models'
import type { Mode, VisionSelection } from './types'
import './styles.css'
import './minerva.css'
import { useStream } from './live/stream'
import { LiveHeading, LiveBar } from './live/Controls'
import { LivePanel } from './live/LivePanel'
import './live/live.css'

type Popup = 'help' | 'library' | 'steps' | 'scenarios' | null
function route(): NetworkId | 'robot' | 'pipeline' {
  const id = location.hash.replace(/^#(network\/)?/, '')
  if (Object.hasOwn(models, id)) return id as NetworkId
  return id === 'robot' ? 'robot' : 'pipeline'
}

function App() {
  const [view, setView] = useState(route)
  const [diagram, showDiagram] = useState(() => location.hash === '#map')
  const [presentation, setPresentation] = useState(() => location.hash === '#presentation')
  const stream = useStream()
  const telemetry = stream?.frame
  const [operationId, focusCall] = useState<number>()
  const [settings, configure] = useState(initial)
  const config = telemetry?.data?.config ?? settings
  const [scenario, setScenario] = useState<Scenario>(scenarios[0])
  const [mode, modeTo] = useState<Mode>('Learn')
  const [popup, show] = useState<Popup>(null)
  const [full, expand] = useState(false)
  const [selected, select] = useState<NodeId>()
  const [region, chooseRegion] = useState<RegionId>()
  const session = useRef<BrainSession>({ labels: 'auto', routeOnly: false }).current
  const trip = useRef<{
    mode: Mode
    full: boolean
    selected?: NodeId
    resume: boolean
    scroll: number
    panel: number
    node: NodeId
    model: NetworkId
    focus?: string
  } | null>(null)
  const beforeLibrary = useRef(false)
  const [travelling, setTravelling] = useState(false)
  const restored = useRef<typeof trip.current>(null)
  const [visionSelection, setVisionSelection] = useState<VisionSelection>()
  const [cutaway, setCutaway] = useState(false)
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const graph = useMemo(() => nodes(config), [config])
  const tour = useMemo(() => telemetry?.tour ?? makeTour(scenario, config), [scenario, config, telemetry])
  const play = usePlayback(tour.length, 4000)
  const { step, progress, speed } = play
  const playing = stream ? !stream.paused && !!telemetry?.data : play.playing
  const stepInfo = tour[step]
  const robot = view === 'robot'
  const network = view !== 'pipeline' && !robot
  const brain = !robot && !diagram
  // Browser Back/Forward and a bookmarked network can bypass navigate().
  useEffect(() => {
    if (network && telemetry?.data) stream?.pause()
  }, [network, !!telemetry?.data])
  const current = graph.find((n) => n.id === (selected ?? stepInfo.node))!
  const nav = tour.map((s) => ({ label: s.label, color: graph.find((n) => n.id === s.node)!.color }))
  const scroll = useRef<HTMLDivElement>(null)
  function present(next: boolean) {
    setPresentation(next)
    history.replaceState(null, '', next ? '#presentation' : '#pipeline')
    if (next) window.scrollTo(0, 0)
  }
  function diagramTo(map: boolean) {
    history.replaceState(null, '', map ? '#map' : '#pipeline')
    showDiagram(map)
    select(undefined)
  }
  function dialog(p: Popup) {
    if (p === 'library') beforeLibrary.current = restored.current?.resume ?? playing
    if (restored.current) restored.current.resume = false
    play.play(false)
    show(p)
  }
  function changeMode(m: Mode) {
    play.play(false)
    expand(false)
    modeTo(m)
    if (stream || m !== 'Inspect') select(undefined)
    if (robot && m !== 'Learn') location.hash = 'pipeline'
  }
  function navigate(
    where: 'pipeline' | 'robot' | NetworkId,
    origin?: NodeId,
    vision?: VisionSelection,
    call?: number,
  ) {
    if (travelling) return
    setVisionSelection(vision)
    if (where !== 'pipeline' && where !== 'robot' && !robot && !network) {
      stream?.pause()
      focusCall(call)
      const node = origin ?? modelNode(where)
      const el = document.activeElement as HTMLElement | null
      const focus = el?.dataset.member
        ? '[data-member="' + node + '"]'
        : el?.dataset.node
          ? '.brain-node[data-node="' + node + '"]'
          : popup === 'library'
            ? '.library-open'
            : '.open-net'
      const entry = {
        mode,
        full,
        selected,
        resume: !stream && (popup === 'library' ? beforeLibrary.current : playing),
        scroll: window.scrollY,
        panel: scroll.current?.scrollTop ?? 0,
        node,
        model: where,
        focus,
      }
      trip.current = entry
      dialog(null)
      setTravelling(true)
      const open = () => {
        if (trip.current !== entry) return
        location.hash = 'network/' + where
        window.scrollTo(0, 0)
      }
      if (session.fly) session.fly(node, open)
      else open()
      return
    }
    if (network && trip.current) {
      dialog(null)
      if (where === 'pipeline') {
        history.back()
        return
      }
      if (where !== 'robot') {
        history.replaceState(null, '', '#network/' + where)
        setView(where)
        window.scrollTo(0, 0)
        return
      }
    }
    dialog(null)
    expand(false)
    modeTo('Learn')
    select(undefined)
    if (where === 'pipeline' && diagram) location.hash = 'map'
    else if (where === 'pipeline' || where === 'robot') location.hash = where
    else location.hash = 'network/' + where
    if (window.innerWidth <= 900) window.scrollTo(0, 0)
  }
  useEffect(() => {
    const update = () => {
      const locationView = route()
      const entry = trip.current
      const returning = !!entry && locationView === 'pipeline'
      setTravelling(returning)
      setView(locationView)
      setPresentation(location.hash === '#presentation')
      if (locationView === 'pipeline') showDiagram(location.hash === '#map')
      if (locationView === 'pipeline' || locationView === 'robot') setVisionSelection(undefined)
      play.play(false)
      show(null)
      if (returning) {
        trip.current = null
        restored.current = entry
        modeTo(entry.mode)
        expand(entry.full)
        select(entry.selected)
        const finish = () => {
          setTravelling(false)
        }
        if (session.camera) session.onReturn = finish
        else finish()
        return
      }
      expand(false)
      select(undefined)
      if (locationView !== 'pipeline') modeTo('Learn')
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [step, mode, selected])
  // Wait until the return flight is complete and controls are interactive.
  // Reduced motion and the 2D fallback arrive without a camera animation.
  useEffect(() => {
    const entry = restored.current
    if (!entry || travelling || view !== 'pipeline') return
    restored.current = null
    window.scrollTo(0, entry.scroll)
    if (scroll.current) scroll.current.scrollTop = entry.panel
    if (entry.focus) document.querySelector<HTMLElement>(entry.focus)?.focus({ preventScroll: true })
    play.play(entry.resume)
  }, [travelling, view])
  function seek(n: number, fraction = 0) {
    if (stream) return
    // Manual navigation during the zoom out takes precedence over restoring
    // playback and focus from the stage that was open before the trip.
    if (restored.current) {
      restored.current.resume = false
      restored.current.panel = 0
      restored.current.focus = undefined
    }
    select(undefined)
    play.seek(n, fraction)
  }
  function choose(s: Scenario) {
    if (voiceRequired(s.id) && config.mic === 'typed') configure({ ...config, mic: 'reachy' })
    setScenario(s)
    seek(0)
    show(null)
    if (mode !== 'Experiment') changeMode('Learn')
  }
  function change(c: Config) {
    if (c.mic === 'typed' && voiceRequired(scenario.id)) setScenario(scenarios[0])
    configure(c)
    seek(0)
  }
  function inspect(id?: NodeId, call?: number) {
    if (id) stream?.pause()
    focusCall(call)
    changeMode('Inspect')
    select(id)
  }
  function pick(id: NodeId) {
    const node = graph.find((n) => n.id === id)!
    if (id === 'robot') navigate('robot')
    else if (node.model && (stream || mode !== 'Inspect') && id !== 'intent') navigate(node.model, id)
    else inspect(id)
  }
  function goLive() {
    if (!stream) return
    stream.goLive()
    focusCall(undefined)
    select(undefined)
    if (network) {
      if (trip.current) Object.assign(trip.current, { selected: undefined, mode: 'Learn', panel: 0 })
      navigate('pipeline')
    }
    if (selected) modeTo('Learn')
  }
  function toggle() {
    if (stream) {
      if (stream.paused) goLive()
      else stream.pause()
      return
    }
    select(undefined)
    if (mode === 'Experiment') modeTo('Learn')
    if (restored.current) {
      restored.current.resume = !restored.current.resume
      return
    }
    play.toggle()
  }
  function escape() {
    if (presentation) present(false)
    else if (brain && region) chooseRegion(undefined)
    else if (full) expand(false)
    else if (robot) navigate('pipeline')
    else changeMode('Learn')
  }
  const help = () => dialog('help'),
    library = () => dialog('library')
  useShortcuts(
    {
      seek,
      toggle,
      present: brain ? () => present(!presentation) : undefined,
      expand: () => (presentation ? present(false) : expand(!full)),
      help,
      library,
      escape,
      step,
      count: tour.length,
    },
    !network && !trip.current,
  )
  const modal =
    popup === 'help' ? (
      <Help live={!!stream} {...{ reduced, setReduced }} close={() => show(null)} />
    ) : popup === 'library' ? (
      <Library
        live={!!stream}
        active={network ? view : undefined}
        pick={navigate}
        close={() => show(null)}
      />
    ) : null
  const frames = stepInfo.views.length ? stepInfo.views : tour.find((s) => s.node === 'vision')?.views
  const captured =
    stepInfo.views.length > 0 && ['vision', 'llm', 'tts', 'speaker', 'memory'].includes(stepInfo.node)
  if (network)
    return (
      <>
        <Network
          key={view}
          id={view}
          fromMap={diagram}
          origin={trip.current?.model === view ? trip.current.node : modelNode(view)}
          frames={frames}
          captured={captured}
          decoderId={config.llm}
          visionSelection={visionSelection}
          open={(model, vision) => navigate(model, undefined, vision)}
          inspection={stream ? { stream, operationId, goLive } : undefined}
          request={stream ? (models[view].prompt ?? 'Hello, MINERVA') : stepInfo.request}
          reply={stream ? '' : stepInfo.reply}
          machine={config.voice === 'machine'}
          {...{ help, library, reduced }}
          home={() => navigate('pipeline')}
          blocked={!!popup}
        />
        {modal}
      </>
    )
  const stageProps = {
    telemetry,
    nodes: graph,
    config,
    tour,
    step,
    progress,
    playing,
    speed,
    reduced,
    robot,
    cutaway,
    full,
    selected,
    onPick: pick,
    changeView: () => navigate(robot ? 'pipeline' : 'robot'),
    expand: () => expand(!full),
  }
  return (
    <div
      className={
        'app map-app' +
        (stream ? ' live-app' : '') +
        (brain ? ' brain-app' : '') +
        (presentation ? ' presentation' : '') +
        (full ? ' expanded' : '') +
        (reduced ? ' reduced' : '')
      }
      inert={travelling}
    >
      <Header
        live={!!stream}
        mode={mode}
        setMode={changeMode}
        home={() => navigate('pipeline')}
        {...{ help, library }}
      />
      <main>
        <section className="stage-area" aria-label="Pipeline visualization">
          <div className="stage-window">
            <div className="background-grid" />
            {stream ? (
              <LiveHeading {...{ stream, robot }} />
            ) : (
              <div className="model-heading">
                <h1>
                  <button onClick={() => dialog('scenarios')} title="Choose a scenario">
                    {robot ? 'Reachy Mini' : scenario.title}
                    <ChevronDown />
                  </button>
                </h1>
                <div className="model-meta">
                  {robot ? (
                    <>
                      <span>{scenario.title}</span>
                      <i />
                      <span>9 motors</span>
                    </>
                  ) : (
                    <>
                      <span>Reachy Mini</span>
                      <i />
                      <span>{config.mic === 'typed' ? 'Text' : asrName(config)}</span>
                      <i />
                      <span>{llmName(config)}</span>
                    </>
                  )}
                  <button className="badge" onClick={help} title="About this scripted walkthrough">
                    <b />
                    Scripted
                  </button>
                </div>
              </div>
            )}
            {brain ? (
              <BrainView
                {...stageProps}
                {...{ presentation, present, toggle }}
                {...{ region, chooseRegion, session }}
                openMap={() => diagramTo(true)}
              />
            ) : (
              <MapView {...stageProps} openBrain={() => diagramTo(false)} />
            )}
          </div>
          {stream ? (
            <LiveBar {...{ stream, toggle }} />
          ) : (
            <Player graph={{ stages: nav }} {...play} toggle={toggle} seek={seek} />
          )}
        </section>
        {!full && !presentation && (
          <aside className="panel" aria-label="Pipeline details">
            <div ref={scroll} className="panel-scroll">
              {!stream && mode === 'Learn' && (
                <Progress
                  steps={nav}
                  {...{ step, seek }}
                  open={() => dialog('steps')}
                  title={robot ? 'Robot motion' : 'Walkthrough'}
                />
              )}
              {robot ? (
                <RobotPanel
                  telemetry={telemetry}
                  step={stepInfo}
                  progress={reduced ? 1 : progress}
                  {...{ config, cutaway, setCutaway }}
                />
              ) : stream ? (
                <LivePanel
                  {...{ stream, mode, graph, inspect, operationId }}
                  selected={selected ? current : undefined}
                  open={(id, origin, call) => navigate(id, origin, undefined, call)}
                  setMode={changeMode}
                  robot={() => navigate('robot')}
                />
              ) : mode === 'Experiment' ? (
                <Experiment {...{ scenario, config, choose, change }} />
              ) : mode === 'Inspect' ? (
                <Inspect
                  node={current}
                  step={stepInfo}
                  nodes={graph}
                  {...{ config, progress }}
                  open={(model) => navigate(model, current.id)}
                  select={inspect}
                  back={() => changeMode('Learn')}
                />
              ) : (
                <Learn
                  node={current}
                  step={stepInfo}
                  {...{ config, progress }}
                  open={(model) => navigate(model, current.id)}
                  about={help}
                  inspect={() => inspect(current.id)}
                />
              )}
            </div>
            {stream ? null : mode === 'Learn' ? (
              <Next steps={nav} {...{ step, seek }} />
            ) : (
              <div className="panel-bottom">
                <button
                  className="primary"
                  onClick={() => {
                    changeMode('Learn')
                    if (mode === 'Experiment') {
                      seek(0)
                      play.play(true)
                    }
                  }}
                >
                  <Workflow size={16} />
                  {mode === 'Experiment' ? 'Play scenario' : 'Back to walkthrough'}
                </button>
              </div>
            )}
          </aside>
        )}
      </main>
      {modal}
      {popup === 'steps' && (
        <Dialog title="Walkthrough stages" close={() => show(null)}>
          <StepList
            steps={nav}
            step={step}
            seek={(i) => {
              seek(i)
              show(null)
            }}
          />
        </Dialog>
      )}
      {popup === 'scenarios' && (
        <Dialog title="Choose a scenario" wide close={() => show(null)}>
          <div className="scenario-list">
            {scenarios.map((s) => (
              <button key={s.id} className={s === scenario ? 'selected' : ''} onClick={() => choose(s)}>
                <span>
                  <strong>{s.title}</strong>
                  <small>{s.request}</small>
                </span>
                {s === scenario ? <Check size={16} /> : <ChevronRight size={16} />}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
