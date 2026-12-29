import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { rng } from '../engine/math'
import { connections, type NodeId } from '../pipeline/graph'
import { illumination } from './bloom'
import { field } from './field'
import { connect } from './routes'
import { layout } from './layout'
import { layers } from './layers'
import { speakerResponse } from './speech'
import { regionsByNode } from '../pipeline/atlas'
import { Filaments, aqua, blue } from './light'
import { noiseField } from './surface'
import type { BrainProps } from './BrainView'
import { placeLabels, type LabelMode } from './labels'
import { regionLabels } from './regionLabels'

export type BrainSession = {
  labels: LabelMode
  routeOnly: boolean
  fly?: (id: NodeId, done: () => void) => void
  camera?: {
    position: T.Vector3
    target: T.Vector3
    distance: number
    node: NodeId
    time: number
    paused: boolean
  }
  onReturn?: () => void
}

function disposeGroup(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points) {
      o.geometry.dispose()
      o.material.dispose()
    }
  })
}

export function createScene(host: HTMLDivElement, props: React.RefObject<BrainProps>) {
  const canvas = host.querySelector('canvas')!
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  })
  if (!gl) return null
  const renderer = new T.WebGLRenderer({ canvas, context: gl })
  renderer.setClearColor(0, 0)
  const scene = new T.Scene()
  const post = illumination(renderer)
  const time = { value: 0 },
    scale = { value: 1 }
  const noise = noiseField()
  const plan = layout()
  const groups = layers(plan, time, scale)
  const speaker = speakerResponse(time)
  const brain = field(time, scale, noise, groups.response.uniforms)
  brain.root.scale.setScalar(plan.radius)
  scene.add(brain.root, groups.root)
  const camera = new T.PerspectiveCamera(35, 1, 0.05, 108)
  const overlay = regionLabels(host, plan, camera, groups.anchors)
  const { session } = props.current
  const controls = new OrbitControls(camera, canvas)
  controls.zoomToCursor = true
  controls.minDistance = 3
  controls.maxDistance = 56
  controls.dampingFactor = 0.14
  controls.rotateSpeed = 0.61
  controls.screenSpacePanning = true
  controls.touches.TWO = T.TOUCH.DOLLY_PAN
  const events = new AbortController()
  const opt = { signal: events.signal }
  const labels = Array.from(host.querySelectorAll<HTMLElement>('.brain-node'))
  const leaders = Array.from(host.querySelectorAll<SVGPathElement>('.leaders path'))
  const dust = new Filaments(),
    r = rng(72449)
  for (let i = 0; i < 3820; i++) {
    const p = new T.Vector3(25 * r() - 12.5, r() * 18 - 9, 11 * r() - 9.5)
    dust.point(p, r() > 0.6 ? aqua : blue, 0.013 + 0.32 * r() ** 5, 1 + r() ** 4 * 1.7, r(), 0, r() * 0.09)
  }
  scene.add(dust.build(time, scale))
  let id = 0,
    disposed = false,
    dirty = true,
    portrait = false
  let width = 0,
    height = 0,
    distance = 20,
    ratio = 1
  let last = 0,
    pause = false,
    fading = false,
    hover: NodeId | undefined
  let routes: ReturnType<typeof connect> | undefined
  let lastConfig = ''
  let prev: BrainProps | undefined
  let route = new Set<string>()
  let flight: ((now: number) => void) | undefined
  function arrive() {
    const finish = session.onReturn
    session.onReturn = undefined
    finish?.()
  }
  // Dolly the real camera into a stage. Save the view before the trip so a
  // return, including browser Back, lands at the same orbit and pan.
  function move(snapshot: NonNullable<BrainSession['camera']>, returning: boolean, done: () => void) {
    const farTarget = snapshot.target
    const farPosition = snapshot.position
      .clone()
      .sub(farTarget)
      .multiplyScalar(distance / snapshot.distance)
      .add(farTarget)
    const target = plan.positions.get(snapshot.node)!
    const approach = farPosition.clone().sub(farTarget).setLength(4.1)
    const nearPosition = new T.Vector3()
    const duration = returning ? 360 : 440
    const start = performance.now()
    controls.enabled = false
    host.dataset.flight = returning ? 'out' : 'in'
    flight = (now) => {
      const elapsed =
        props.current.reduced || document.hidden ? 1 : T.MathUtils.clamp((now - start) / duration, 0, 1)
      const eased = T.MathUtils.smootherstep(elapsed, 0, 1)
      const f = returning ? 1 - eased : eased
      camera.position.lerpVectors(farPosition, nearPosition.addVectors(approach, target), f)
      controls.target.lerpVectors(farTarget, target, f)
      camera.lookAt(controls.target)
      dirty = true
      if (elapsed < 1) {
        request()
        return
      }
      flight = undefined
      if (returning) {
        controls.enabled = true
        delete host.dataset.flight
        controls.update()
      }
      done()
    }
    flight(start)
    request()
  }
  function fly(node: NodeId, done: () => void) {
    if (flight) return
    const snapshot = {
      position: camera.position.clone(),
      target: controls.target.clone(),
      distance,
      node,
      time: time.value,
      paused: pause,
    }
    session.camera = snapshot
    move(snapshot, false, done)
  }
  function request() {
    if (!disposed && !id) id = requestAnimationFrame(frame)
  }
  function invalidate() {
    dirty = true
    request()
  }
  function reset() {
    controls.enableDamping = false
    controls.reset()
    controls.target.set(0, 0, 0)
    camera.position.set(0, 0, distance)
    controls.update()
    invalidate()
  }
  function zoom(by: number) {
    const v = camera.position.sub(controls.target)
    v.setLength(T.MathUtils.clamp(v.length() / by, controls.minDistance, controls.maxDistance))
    camera.position.add(controls.target)
    controls.update()
    invalidate()
  }
  function rotate() {
    camera.position
      .sub(controls.target)
      .applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 6)
      .add(controls.target)
    controls.update()
    invalidate()
  }
  function resize() {
    const first = !width
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    portrait = width / height < 1.03
    camera.aspect = width / height
    // Reserve space between the permanent labels for the rotating outer shell.
    // Phones put the labels above and below the sphere, wider views on the sides.
    const map = host.querySelector<HTMLElement>('.region-map')
    let fit = 0
    if (map) {
      const compact = map.querySelector<HTMLElement>('.compact-caption')!.clientHeight > 0
      const title = map.querySelector<HTMLElement>('[data-region="understanding"]')!
      const room = compact
        ? map.clientHeight - 2 * title.offsetHeight
        : Math.min(map.clientWidth - 2 * title.offsetWidth, height - (width < 900 ? 164 : 110))
      // Leave room for the lifted bands at home and the engraved rim at
      // one 1.25× zoom step, even when the labels are short.
      const diameter = Math.max(200, Math.min(room, height / 1.25) - 12)
      fit = (2.8 * plan.radius * height) / diameter
    }
    const viewHeight = Math.max(12.25, 14.25 / camera.aspect, fit)
    const before = distance
    distance = viewHeight / (2 * Math.tan((Math.PI * camera.fov) / 360))
    camera.updateProjectionMatrix()
    ratio = Math.min(1.9, window.devicePixelRatio, Math.sqrt(2440000 / (width * height)))
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    post.resize(canvas.width, canvas.height)
    if (first) reset()
    else zoom(before / distance)
    invalidate()
  }
  function frame(now: number) {
    id = 0
    if (!width || !height || disposed) return
    const p = props.current
    if (prev && prev.labels !== p.labels) resize()
    if (prev?.playing && !p.playing) pause = true
    if (p.playing) pause = false
    if (p.telemetry) pause = !p.playing
    const anim = !p.reduced && !pause && !document.hidden
    controls.enableDamping = !p.reduced
    // Only an expanded region is pulled out. Pointer previews light it up
    // without moving the surface away from the cursor.
    const active = p.telemetry?.engaged ?? p.live.region.id
    const moving = groups.move(now, active, p.labels === 'auto' ? p.region : undefined, !prev || p.reduced)
    if (moving) dirty = true
    if (flight) flight(now)
    else if (controls.update()) dirty = true
    if (!dirty && prev === p) {
      if (document.hidden || (!anim && !fading)) return
      if (now - last < 26) return request()
    }
    const dt = Math.min(0.075, (now - last) / 1000)
    last = now
    const step = p.tour[p.step]
    const selected = hover ?? p.selected
    const region =
      p.labels === 'auto'
        ? (p.preview?.id ??
          (hover && regionsByNode.get(hover)!.id) ??
          p.region ??
          (p.selected && regionsByNode.get(p.selected)!.id))
        : undefined
    const member = p.preview?.member ?? hover
    if (anim) time.value += dt * (p.playing ? p.speed : 1)
    const t = time.value
    const configKey = [p.config.mic, p.config.interrupt, p.config.autonomy, p.config.emotions].join('_')
    if (!routes || lastConfig !== configKey) {
      if (routes) {
        scene.remove(routes.root)
        disposeGroup(routes.root)
      }
      lastConfig = configKey
      routes = connect(connections(p.config), plan, time, scale)
      scene.add(routes.root)
      dirty = true
    }
    const newTour = p.telemetry
      ? prev?.telemetry?.data?.session !== p.telemetry.data?.session || !prev
      : prev?.tour !== p.tour
    const changed = newTour || prev?.telemetry?.signature !== p.telemetry?.signature
    // Keep wall-clock fades for scripted scrubbing. A live inspection holds
    // its own clock so newer data cannot alter the highlighted paths.
    const clock = p.telemetry?.time ?? now
    if (changed) route = new Set(p.tour.flatMap((s) => s.links))
    if (
      dirty ||
      prev?.step !== p.step ||
      prev?.selected !== p.selected ||
      prev?.region !== p.region ||
      prev?.preview !== p.preview ||
      changed ||
      prev?.reduced !== p.reduced ||
      prev?.labels !== p.labels ||
      prev?.routeOnly !== p.routeOnly
    ) {
      camera.updateMatrixWorld()
      const k = height / (Math.tan((camera.fov * Math.PI) / 360) * 2 * controls.getDistance())
      scale.value = T.MathUtils.clamp(k / 64, 0.45, 2.7) * ratio
      // Place permanent controls first, then stage previews, then the moving
      // signal. Each layer adds the space it needs to the shared bounds.
      const reserved = overlay.position(width, height, p.labels === 'auto', region, member)
      placeLabels({
        reserved,
        labels,
        leaders,
        plan,
        camera,
        width,
        height,
        k,
        portrait,
        selected,
        region,
        member,
        step,
        mode: p.labels,
      })
      routes.highlight(p.live, route, clock, newTour || p.reduced, member ?? selected, p.routeOnly, region)
    }
    const spotlight = groups.tick(
      dt,
      !prev || p.reduced,
      active,
      region,
      p.labels === 'none',
      !!p.routeOnly,
    )
    // Before playback, preview the waveform on the same clock as the globe.
    // An explicit pause freezes the response at the playhead.
    const preview = !p.playing && !pause && p.progress === 0
    const progress = preview ? t / 4 : p.progress
    groups.orient(camera, p.reduced ? 0 : speaker(step, p.config.gain, progress, p.telemetry))
    const crossfade = groups.response.tick(
      clock,
      p.live.region.id,
      p.config.mic === 'typed' ? undefined : step.request,
      progress,
      p.reduced,
      preview,
      p.telemetry,
    )
    const routesChanging = routes.tick(clock, p.progress, p.reduced)
    // Live transitions advance only on a new timestamp. Camera motion and
    // selections stay interactive while the readings are frozen.
    fading = (!p.telemetry && (routesChanging || crossfade)) || spotlight.changing || moving
    if (p.labels === 'auto') overlay.move(routes.signalPosition(camera))
    if (anim || (fading && !document.hidden)) request()
    brain.tick(t, spotlight.background)
    post.render(scene, camera)
    if (!prev) canvas.dataset.ready = 'true'
    prev = p
    dirty = false
  }
  for (const el of labels) {
    const over = () => {
      hover = el.dataset.node as NodeId
      invalidate()
    }
    const out = () => {
      hover = undefined
      invalidate()
    }
    el.addEventListener('pointerenter', over, opt)
    el.addEventListener('pointerleave', out, opt)
    el.addEventListener('focus', over, opt)
    el.addEventListener('blur', out, opt)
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
      else if (e.key === 'r') rotate()
      else if (e.key === '=' || e.key === '+') zoom(1.22)
      else if (e.key === '-') zoom(1 / 1.22)
    },
    opt,
  )
  document.addEventListener('visibilitychange', invalidate, opt)
  controls.addEventListener('change', invalidate)
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  if (session.camera) {
    const snapshot = session.camera
    session.camera = undefined
    time.value = snapshot.time
    pause = snapshot.paused
    move(snapshot, true, arrive)
  } else arrive()
  document.fonts.ready.then(() => {
    if (!disposed) invalidate()
  })
  return {
    fly,
    pick(x: number, y: number) {
      if (!flight) return groups.pick(camera, x * 2 - 1, 1 - y * 2)
    },
    finishFlight() {
      flight?.(Infinity)
    },
    request,
    reset,
    zoom,
    dispose() {
      disposed = true
      cancelAnimationFrame(id)
      observer.disconnect()
      events.abort()
      controls.dispose()
      disposeGroup(scene)
      noise.dispose()
      post.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      delete canvas.dataset.ready
    },
  }
}
