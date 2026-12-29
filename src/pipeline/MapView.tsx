import { useLayoutEffect, useRef, useState } from 'react'
import {
  Box,
  BrainCircuit,
  Maximize,
  Minimize,
  Minus,
  Mouse,
  Plus,
  RotateCcw,
  Route,
  Workflow,
} from 'lucide-react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { makeRobot } from '../robot/model'
import { makeSymbol, type Symbols } from './symbols'
import { makeFlows } from './flows'
import { connections, type Node, type NodeId, type Config } from './graph'
import { poseAt, type Step } from './tour'
import { activity } from './atlas'
import type { LiveFrame } from '../live/model'

export type MapProps = {
  telemetry?: LiveFrame
  nodes: Node[]
  config: Config
  tour: Step[]
  step: number
  progress: number
  playing: boolean
  speed: number
  reduced: boolean
  robot: boolean
  cutaway: boolean
  full: boolean
  selected?: NodeId
  onPick: (id: NodeId) => void
  openBrain?: () => void
  routeOnly?: boolean
  changeView: () => void
  expand: () => void
}

const mobile: Record<NodeId, [number, number]> = {
  mic: [-3.35, 5.29],
  vad: [0, 5.29],
  turn: [3.35, 5.29],
  camera: [-3.35, 2.89],
  asr: [0, 2.89],
  intent: [3.35, 2.89],
  yunet: [-3.35, 0.38],
  vision: [-0.14, 0.57],
  llm: [3.47, -0.11],
  autonomy: [-3.35, -2.15],
  motion: [0, -2.15],
  tts: [3.35, -2.77],
  memory: [-3.35, -4.94],
  robot: [0, -5.08],
  speaker: [3.35, -5.24],
}
function createView(
  host: HTMLDivElement,
  small: boolean,
  props: React.RefObject<MapProps>,
  onError: () => void,
) {
  const { robot, config, nodes } = props.current
  const labels = Array.from(host.querySelectorAll<HTMLElement>('.node-label'))
  const canvas = host.querySelector('canvas')!
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  if (!gl) return null
  const scene = new T.Scene()
  const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true })
  renderer.setClearColor(0x000000, 0)
  const camera = new T.OrthographicCamera(-9, 9, 5, -5, 0.02, 120)
  const controls = new OrbitControls(camera, canvas)
  const abort = new AbortController()
  const opt = { signal: abort.signal }
  controls.enableDamping = true
  controls.dampingFactor = 0.14
  controls.zoomToCursor = true
  controls.minZoom = 0.55
  controls.maxZoom = 5
  controls.rotateSpeed = 0.62
  controls.maxPolarAngle = Math.PI - 0.04
  controls.minPolarAngle = 0.04
  controls.screenSpacePanning = true
  controls.touches.TWO = T.TOUCH.DOLLY_PAN
  const light = new T.DirectionalLight(0xfff9f0, 2.03)
  light.position.set(4, 6, 6)
  const rim = new T.DirectionalLight(0x99c7ff, 2.55)
  rim.position.set(-5, 4, -3)
  scene.add(new T.HemisphereLight(0xe3edff, 0x8794b0, 1.62), light, rim)
  const layout = nodes.map((n) => (small ? { ...n, x: mobile[n.id][0], y: mobile[n.id][1] } : n))
  const symbols: Symbols = new Map()
  const pickables: T.Mesh[] = []
  const flows = robot ? null : makeFlows(connections(config), layout, small)
  const focus = new T.Group()
  if (flows) {
    scene.add(flows.root)
    for (const n of layout) {
      const symbol = makeSymbol(n)
      symbols.set(n.id, symbol)
      scene.add(symbol.root)
      pickables.push(symbol.hit)
    }
    const robotNode = layout.find((n) => n.id === 'robot')!
    focus.position.set(robotNode.x, robotNode.y - 1.45, robotNode.z)
    if (small) {
      for (const n of layout)
        if (n.id === 'robot' || n.id === 'llm') symbols.get(n.id)!.root.scale.setScalar(0.79)
      focus.position.y = robotNode.y - 1.13
    }
  } else {
    focus.position.y = -2.74
    for (const r of [1.61, 1.94, 2.38, 3.14]) {
      const ring = new T.Mesh(
        new T.RingGeometry(r - 0.008, r, 128),
        new T.MeshBasicMaterial({
          color: '#69ecd0',
          side: T.DoubleSide,
          opacity: r === 1.94 ? 0.58 : 0.22,
          transparent: true,
        }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = -2.74
      scene.add(ring)
    }
    const grid = new T.GridHelper(8, 20, 0x3a6b79, 0x253744)
    grid.position.y = -2.75
    grid.material.transparent = true
    grid.material.opacity = 0.46
    scene.add(grid)
  }
  scene.add(focus)
  focus.rotation.set(robot ? 0 : 0.17, robot ? -0.29 : -0.43, 0)
  focus.scale.setScalar(robot ? 13.16 : small ? 6.52 : 9.03)
  let disposed = false,
    dirty = true
  let rig: Awaited<ReturnType<typeof makeRobot>> | undefined
  makeRobot(robot)
    .then((loaded) => {
      if (disposed) {
        loaded.dispose()
        return
      }
      rig = loaded
      focus.add(loaded.model)
      canvas.dataset.ready = 'true'
      dirty = true
      request()
    })
    .catch(() => {
      if (!disposed) onError()
    })
  let width = 0,
    height = 0,
    unit = 1
  let hover: NodeId | undefined
  let id = 0,
    t = 0,
    last = 0,
    paused = false
  let prev: MapProps | undefined
  let route = new Set<string>()
  let routeNodes = new Set<NodeId>()
  const pointer = new T.Vector2()
  const caster = new T.Raycaster()
  let down: [number, number] | null = null
  function pick(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    pointer.set((2 * (e.clientX - rect.left)) / width - 1, 1 - (2 * (e.clientY - rect.top)) / height)
    caster.setFromCamera(pointer, camera)
    return caster.intersectObjects(pickables, false)[0]?.object.userData.node as NodeId | undefined
  }
  function setHover(n?: NodeId) {
    if (n === hover) return
    hover = n
    canvas.style.cursor = n ? 'pointer' : ''
    dirty = true
    request()
  }
  for (const el of labels) {
    el.addEventListener('pointerenter', () => setHover(el.dataset.node as NodeId), opt)
    el.addEventListener('pointerleave', () => setHover(), opt)
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      down = e.isPrimary ? [e.clientX, e.clientY] : null
      setHover()
    },
    opt,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (down && Math.hypot(down[0] - e.clientX, down[1] - e.clientY) > 5) down = null
      if (!e.buttons && !robot) setHover(pick(e))
    },
    opt,
  )
  canvas.addEventListener('pointerleave', () => setHover(), opt)
  canvas.addEventListener(
    'pointercancel',
    () => {
      down = null
    },
    opt,
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (down && e.button === 0 && !robot) {
        const hit = pick(e)
        if (hit) props.current.onPick(hit)
      }
      down = null
    },
    opt,
  )
  function placeLabels() {
    const p = new T.Vector3()
    const taken: number[][] = []
    const order = labels.map((l, i) => ({ l, n: layout[i] }))
    const active = props.current.selected ?? props.current.tour[props.current.step].node
    order.sort((a, b) => Number(b.n.id === active) - Number(a.n.id === active))
    order.forEach(({ l, n }) => {
      const factor = small && (n.id === 'llm' || n.id === 'robot') ? 0.79 : 1
      p.set(n.x, n.y - factor * (n.height * 0.5 + 0.072), n.z).project(camera)
      const w = l.offsetWidth,
        h = l.offsetHeight
      const x = ((1 + p.x) * width) / 2
      const y = ((1 - p.y) * height) / 2 + h * 0.5 + 2
      const xx = Math.min(width - w / 2 - 1, Math.max(w / 2 + 1, x))
      const hide =
        x < 0 ||
        x > width ||
        y < 0 ||
        y > height + h / 2 ||
        taken.some(([tx, ty, tw]) => Math.abs(ty - y) < h * 0.89 && Math.abs(tx - xx) < (w + tw) * 0.485)
      if (!hide) taken.push([xx, y, w])
      l.style.visibility = hide ? 'hidden' : 'visible'
      l.style.transform = 'translate3d(' + xx + 'px,' + y + 'px,0) translate(-50%,-50%)'
    })
  }
  const reset = () => {
    controls.reset()
    camera.position.set(0, robot ? 6 : 0, 35)
    controls.target.set(0, 0, 0)
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.update()
    dirty = true
    request()
  }
  const zoom = (by: number) => {
    camera.zoom = T.MathUtils.clamp(camera.zoom * by, controls.minZoom, controls.maxZoom)
    camera.updateProjectionMatrix()
    dirty = true
    request()
  }
  const rotate = () => {
    camera.position
      .sub(controls.target)
      .applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 6)
      .add(controls.target)
    controls.update()
    request()
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        document.querySelector('dialog[open]') ||
        (e.target as HTMLElement)?.matches('input,textarea,select')
      )
        return
      if (e.key === '0') reset()
      if (e.key.toLowerCase() === 'r') rotate()
      if (e.key === '=' || e.key === '+') zoom(1.22)
      if (e.key === '-') zoom(0.82)
    },
    opt,
  )
  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    unit = robot
      ? Math.min(width / 5.9, height / 6.25)
      : small
        ? Math.min(width / 10.02, height / 14.42)
        : Math.min(width / 17.7, height / 9.98)
    renderer.setPixelRatio(Math.min(1.8, window.devicePixelRatio))
    renderer.setSize(width, height, false)
    camera.right = width / (2 * unit)
    camera.left = -camera.right
    camera.top = height / (2 * unit)
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    dirty = true
    request()
  }
  function request() {
    if (!id && !disposed) id = requestAnimationFrame(frame)
  }
  let rigPose = ''
  function frame(now: number) {
    id = 0
    if (!width || !height || disposed) return
    const p = props.current
    if (p.telemetry || (prev?.playing !== p.playing && prev)) paused = !p.playing
    const anim = !robot && !p.reduced && !paused && !document.hidden
    controls.enableDamping = !p.reduced
    if (controls.update()) dirty = true
    if (anim) request()
    if (!dirty && prev === p && (!anim || now - last < 32)) return
    const dt = Math.min((now - last) / 1000, 0.075)
    last = now
    const current = p.tour[p.step]
    camera.updateMatrixWorld()
    const px = unit * camera.zoom * renderer.getPixelRatio()
    const routingChanged = p.telemetry
      ? p.telemetry.signature !== prev?.telemetry?.signature
      : prev?.tour !== p.tour
    if (routingChanged) {
      route = new Set(p.tour.flatMap((s) => s.links))
      routeNodes = new Set(p.tour.flatMap((s) => [...activity(s).lit]))
    }
    if (
      dirty ||
      prev?.step !== p.step ||
      routingChanged ||
      prev?.selected !== p.selected ||
      prev?.routeOnly !== p.routeOnly
    ) {
      const selected = hover ?? p.selected
      const live = activity(current, p.telemetry)
      flows?.highlight(current.links, route, selected, p.routeOnly, p.telemetry?.quietLinks)
      for (const n of layout)
        symbols
          .get(n.id)
          ?.update(
            live.lit.has(n.id) && !live.quietNodes?.has(n.id),
            selected === n.id,
            !!n.disabled || (!!p.routeOnly && !routeNodes.has(n.id)),
            px,
          )
      placeLabels()
    }
    if (anim) t += dt * (p.playing ? p.speed : 0.4)
    flows?.tick(t, px)
    if (rig) {
      const measurement = p.telemetry?.measured
      rig.model.visible = !p.telemetry || !!measurement
      const pose = p.telemetry ? current.to : poseAt(current, p.reduced ? 1 : p.progress, config)
      const key = JSON.stringify([pose, measurement?.joints, p.cutaway])
      if (key !== rigPose) {
        rigPose = key
        rig.pose(pose, measurement?.joints)
        rig.cutaway(robot && p.cutaway)
      }
    }
    renderer.render(scene, camera)
    prev = p
    dirty = false
  }
  controls.addEventListener('change', () => {
    dirty = true
    request()
  })
  document.addEventListener('visibilitychange', request, opt)
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  reset()
  return {
    request,
    reset,
    zoom,
    dispose() {
      disposed = true
      abort.abort()
      cancelAnimationFrame(id)
      observer.disconnect()
      controls.dispose()
      if (rig) {
        focus.remove(rig.model)
        rig.dispose()
      }
      scene.traverse((obj) => {
        if (obj instanceof T.InstancedMesh) obj.dispose()
        if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) {
          obj.geometry.dispose()
          obj.material.dispose()
        }
      })
      renderer.dispose()
      delete canvas.dataset.ready
    },
  }
}
export function MapView(props: MapProps) {
  const { nodes, robot, onPick, expand, changeView, full } = props
  const ref = useRef<HTMLDivElement>(null)
  const engine = useRef<ReturnType<typeof createView>>(null)
  const current = useRef(props)
  const [routeOnly, setRouteOnly] = useState(false)
  current.current = { ...props, routeOnly }
  const [failed, fail] = useState(false)
  const [lostRobot, missing] = useState(false)
  const [small, setSmall] = useState(window.innerWidth < 590)
  useLayoutEffect(() => {
    const query = window.matchMedia('(max-width:589px)')
    const update = () => setSmall(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useLayoutEffect(() => {
    if (failed) return
    const host = ref.current!
    const canvas = host.querySelector('canvas')!
    missing(false)
    const lost = () => fail(true)
    canvas.addEventListener('webglcontextlost', lost)
    try {
      engine.current = createView(host, small, current, () => missing(true))
      if (!engine.current) fail(true)
    } catch (error) {
      console.warn('Cannot start the 3D viewport', error)
      fail(true)
    }
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      engine.current?.dispose()
      engine.current = null
    }
  }, [nodes, robot, small, failed])
  useLayoutEffect(() => {
    engine.current?.request()
  })
  const step = props.tour[props.step]
  const live = activity(step, props.telemetry)
  const key = props.selected ?? (props.telemetry ? props.telemetry.subject : step.node)
  return (
    <>
      <div className="viewport-tools">
        {!failed && (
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
        )}
        <button
          className="icon square"
          aria-label={full ? 'Exit expanded view' : 'Expand view'}
          title="Expand or restore (F)"
          onClick={expand}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div className={'scene pipeline-scene' + (robot ? ' robot-scene' : '')} ref={ref}>
        {failed ? (
          <div className="fallback">
            <p>2D pipeline · WebGL2 unavailable</p>
            <div>
              {nodes.map((n) => (
                <button
                  key={n.id}
                  style={{ '--tint': n.color }}
                  aria-current={n.id === key ? 'step' : undefined}
                  onClick={() => onPick(n.id)}
                >
                  {n.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <canvas aria-label={robot ? 'Articulated Reachy Mini' : 'Interactive 3D pipeline'} />
            {!robot && (
              <div className="annotations">
                {nodes.map((n) => (
                  <button
                    key={n.id}
                    data-node={n.id}
                    style={{ '--tint': n.color }}
                    aria-label={n.name}
                    aria-current={key === n.id ? 'step' : undefined}
                    title={n.disabled ?? (n.model ? 'Explore ' + n.name : 'Inspect ' + n.name)}
                    className={
                      'scene-label node-label' +
                      (n.disabled ? ' off' : '') +
                      (live.lit.has(n.id) && !live.quietNodes?.has(n.id) ? ' lit' : '')
                    }
                    onClick={() => onPick(n.id)}
                  >
                    <i />
                    {n.name}
                  </button>
                ))}
              </div>
            )}
            {robot && props.telemetry && !props.telemetry.measured && !lostRobot && (
              <span className="loading" role="status">
                Waiting for motor telemetry
              </span>
            )}
            {lostRobot && (
              <span className="model-error" role="alert">
                Couldn’t load Reachy’s meshes. Reload to retry.
              </span>
            )}
          </>
        )}
      </div>
      <div className="scene-footer">
        {failed ? (
          <span />
        ) : (
          <div className="orbit-help">
            <Mouse size={15} />
            <span>Drag to rotate</span>
            <b />
            Scroll to zoom
          </div>
        )}
        <div className="map-actions">
          {!robot && (
            <button
              className="unfocus route-button"
              aria-pressed={routeOnly}
              title={props.telemetry ? 'Dim inactive paths' : 'Dim paths outside the current scenario'}
              onClick={() => setRouteOnly(!routeOnly)}
            >
              <Route size={15} />
              Highlight route
            </button>
          )}
          {!robot && props.openBrain && (
            <button className="pick-layer" onClick={props.openBrain}>
              <BrainCircuit size={16} />
              Brain
            </button>
          )}
          <button className="pick-layer" onClick={changeView}>
            {robot ? <Workflow size={16} /> : <Box size={16} />}
            {robot ? 'Pipeline' : 'Robot view'}
          </button>
        </div>
      </div>
    </>
  )
}
