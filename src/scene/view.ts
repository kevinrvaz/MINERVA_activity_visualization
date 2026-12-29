import * as THREE from 'three'
import { disposeTree, makeNetwork } from './geometry'
import type { Comparison } from '../data/transformations'
import type { Side } from './guide'
import type { Cell, Coordinate } from './geometry'
import type { ExecutionTrace, ModelGraph } from '../types'
import { makeSheet, type Sheet } from './detail'
import { fixed, visibleTensors } from '../engine/math'

type Interaction = { select: (i: number, cell?: Cell) => void; focus: (v: boolean) => void }
const home = { yaw: -0.52, pitch: 0.225, scale: 1, x: 0, y: 0 }
type CameraState = typeof home
type Pos = { x: number; y: number }
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const dist = (a: Pos, b: Pos) => Math.hypot(a.x - b.x, a.y - b.y)

export class View {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-7.5, 7.5, 4, -4, 0.1, 150)
  private observer: ResizeObserver
  private network?: ReturnType<typeof makeNetwork>
  private data?: ExecutionTrace
  private model?: ModelGraph
  private current: CameraState = { ...home }
  private target: CameraState = { ...home }
  private raf = 0
  private w = 0
  private h = 0
  private scale = 1
  private drag = new Map<number, Pos>()
  private moved = 0
  private selected = 0
  private sheet?: ReturnType<typeof makeSheet>
  private reduced = false
  private playing = false
  private paused = false
  private speed = 1
  private elapsed = 0
  private last = 0
  private dirty = true
  private cursor?: Pos
  private cast = new THREE.Raycaster()
  private coords = new THREE.Vector2()
  private overlay: HTMLElement
  private tooltip: HTMLElement
  private handlers = new AbortController()
  constructor(
    private host: HTMLDivElement,
    private events: Interaction,
  ) {
    const canvas = host.querySelector('canvas')!
    this.overlay = host.querySelector<HTMLElement>('.annotations')!
    this.tooltip = host.querySelector<HTMLElement>('.cell-hint')!
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    })
    if (!gl) throw Error('WebGL2 unavailable')
    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
    this.renderer.setClearColor(0x000000, 0)
    const light = new THREE.DirectionalLight(0xffffff, 2.6)
    light.position.set(-6, 4, 2)
    this.scene.add(new THREE.AmbientLight(0xe4edff, 1.06), light)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(host)
    const opt = { signal: this.handlers.signal }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY })
        this.moved = this.drag.size > 1 ? 99 : 0
        canvas.setPointerCapture(e.pointerId)
        this.hideHint()
      },
      opt,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        const prev = this.drag.get(e.pointerId)
        if (!prev) {
          if (e.pointerType === 'mouse') this.cursor = { x: e.clientX, y: e.clientY }
          this.request()
          return
        }
        const dest = { x: e.clientX, y: e.clientY }
        const dx = dest.x - prev.x,
          dy = dest.y - prev.y
        this.moved += Math.abs(dx) + Math.abs(dy)
        const other = Array.from(this.drag.entries()).find(([id]) => id !== e.pointerId)?.[1]
        if (other) this.zoom(dist(other, dest) / Math.max(1, dist(other, prev)))
        else if (e.shiftKey || e.buttons === 2) {
          this.target.x = clamp(this.target.x - dx / this.scale, -7, 7)
          this.target.y = clamp(this.target.y + dy / this.scale, -4, 4)
        } else {
          this.turn(-dx * 0.006)
          this.target.pitch = clamp(this.target.pitch + dy * 0.006, -1.4, 1.4)
        }
        this.drag.set(e.pointerId, dest)
        this.request()
      },
      opt,
    )
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (this.drag.has(e.pointerId) && this.moved < 5) {
          const hit = this.hit(e.clientX, e.clientY)
          if (hit) {
            this.events.select(hit.stage, hit)
            this.showHint(hit, e.clientX, e.clientY)
          }
        }
        this.drag.delete(e.pointerId)
      },
      opt,
    )
    canvas.addEventListener(
      'dblclick',
      (e) => {
        const hit = this.hit(e.clientX, e.clientY)
        if (hit && !this.sheet) this.events.focus(true)
        else this.reset()
      },
      opt,
    )
    canvas.addEventListener('pointercancel', (e) => this.drag.delete(e.pointerId), opt)
    canvas.addEventListener('pointerleave', () => this.hideHint(), opt)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), opt)
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.0012)))
      },
      { ...opt, passive: false },
    )
    this.resize()
  }
  setData(graph: ModelGraph, trace: ExecutionTrace, token: number, lesson?: Comparison) {
    if (this.network) {
      this.scene.remove(this.network.group)
      disposeTree(this.network.group)
    }
    if (this.model && this.model.id !== graph.id) this.reset()
    this.model = graph
    this.data = trace
    this.network = makeNetwork(graph, trace, token, lesson)
    this.network.group.visible = !this.sheet
    this.scene.add(this.network.group)
    this.hideHint()
    this.dirty = true
    this.request()
  }
  update(stage: number, reduced: boolean, playing: boolean, speed: number) {
    if (this.playing !== playing) this.paused = !playing
    this.selected = stage
    this.reduced = reduced
    this.playing = playing
    this.speed = speed
    this.dirty = true
    this.request()
  }
  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.w = w
    this.h = h
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    this.renderer.setSize(w, h, false)
    this.dirty = true
    this.request()
  }
  private hit(x: number, y: number) {
    const rect = this.host.getBoundingClientRect()
    this.coords.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2)
    this.cast.setFromCamera(this.coords, this.camera)
    return (this.sheet ?? this.network)?.pick(this.cast)
  }
  private hideHint() {
    this.cursor = undefined
    this.tooltip.hidden = true
    if (this.network) this.network.outline.visible = false
    if (this.sheet) this.sheet.outline.visible = false
    this.host.style.cursor = ''
    this.request()
  }
  private showHint(c: Cell, x: number, y: number) {
    if (!this.network || !this.data) return
    const rect = this.host.getBoundingClientRect()
    const data = this.data.stages[c.stage],
      tensor = visibleTensors(data)[c.tensor]
    const label = c.tensor === data.tensors.length ? data.choices?.[c.col]?.name : tensor.label
    this.tooltip.hidden = false
    this.tooltip.textContent = label + ' [' + c.row + ', ' + c.col + ']  ' + fixed(c.value)
    this.tooltip.style.left = clamp(x - rect.left + 14, 4, this.w - this.tooltip.offsetWidth - 4) + 'px'
    this.tooltip.style.top = clamp(y - rect.top - 40, 4, this.h - 34) + 'px'
    const outline = (this.sheet ?? this.network).outline
    outline.visible = true
    outline.position.copy(c.point)
    this.host.style.cursor = 'pointer'
  }
  zoom(factor: number) {
    this.target.scale = clamp(this.target.scale * factor, 0.55, 5)
    this.hideHint()
  }
  reset() {
    this.target = { ...home }
    this.events.focus(false)
    this.hideHint()
  }
  private clearSheet() {
    if (this.sheet) {
      this.scene.remove(this.sheet.group)
      this.sheet.dispose()
      this.sheet = undefined
    }
  }
  setSheet(config?: Sheet) {
    if (!this.network) return
    if (!this.sheet && config) this.target = { ...home, yaw: -0.21, pitch: 0.21, y: 0.1 }
    if (this.sheet && !config) this.target = { ...home }
    this.clearSheet()
    this.network.group.visible = !config
    this.overlay.hidden = !!config
    if (config) {
      this.sheet = makeSheet(config)
      this.scene.add(this.sheet.group)
    }
    this.dirty = true
    this.hideHint()
  }
  mark(c?: Coordinate) {
    const diagram = this.sheet ?? this.network
    diagram?.select(c)
    this.request()
  }
  compare(pair?: Comparison, side?: Side) {
    this.network?.compare(pair, side)
    this.request()
  }
  private turn(amount: number) {
    const next = this.target.yaw + amount
    this.target.yaw = this.sheet ? clamp(next, -1.35, 1.35) : next
  }
  rotate() {
    this.turn(this.sheet && this.target.yaw > 1 ? -2.5 : Math.PI / 4)
    this.request()
  }
  private placeLabels() {
    if (!this.network || this.sheet) return
    const p = new THREE.Vector3()
    const project = (point: THREE.Vector3) => {
      p.copy(point).project(this.camera)
      return { x: ((1 + p.x) * this.w) / 2, y: ((1 - p.y) * this.h) / 2 }
    }
    const { anchors, streamAnchors } = this.network
    const boxes: DOMRect[] = []
    const crowded = Math.abs(Math.cos(this.current.yaw)) < 0.39
    for (const item of this.overlay.querySelectorAll<HTMLElement>('[data-anchor]')) {
      const id = Number(item.dataset.anchor)
      const kind = item.dataset.kind
      const a = anchors[kind === 'token' ? 0 : id]
      if (!a) continue
      let pos: Pos
      let visible = true
      if (kind === 'token') {
        const token = streamAnchors[id]
        if (!token) continue
        pos = project(token)
        if (pos.x > 0) pos.x = Math.max(item.offsetWidth + 2, pos.x - (this.w < 500 ? 4 : 8))
      } else if (kind === 'group') {
        const mid = a.center.clone().lerp(anchors[4].center, 0.5)
        mid.y = 3.05
        pos = project(mid)
        visible = !crowded
        item.style.width =
          Math.max(146, Math.abs(project(a.top).x - project(anchors[4].top).x) + this.scale * 0.92) + 'px'
      } else {
        const bottom = project(a.center.clone().add(new THREE.Vector3(0, this.w < 500 ? -3.15 : -2.95, 0)))
        pos = { x: bottom.x, y: bottom.y }
        const width = item.offsetWidth
        const box = new DOMRect(pos.x - width / 2, pos.y - 11, width, 22)
        visible =
          visible &&
          (!crowded || id === this.selected) &&
          !boxes.some((b) => Math.abs(b.y - box.y) < 21 && b.right > box.x && box.right > b.left)
        if (visible) boxes.push(box)
      }
      if (pos.x < 0 || pos.x > this.w || pos.y < 3 || pos.y > this.h - 5) visible = false
      item.style.visibility = visible ? 'visible' : 'hidden'
      item.style.transform =
        'translate3d(' +
        pos.x +
        'px,' +
        pos.y +
        'px,0) translate(' +
        (kind === 'token' ? '-100%' : '-50%') +
        ',-50%)'
    }
  }
  private request = () => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame)
  }
  private frame = (now: number) => {
    this.raf = 0
    if (!this.network || !this.w || !this.h) return
    const dt = Math.min(0.05, (now - this.last) * 0.001)
    this.last = now
    let moving = false
    for (const key of Object.keys(this.current) as (keyof CameraState)[]) {
      const diff = this.target[key] - this.current[key]
      if (Math.abs(diff) < 0.0002 || this.reduced) this.current[key] = this.target[key]
      else {
        this.current[key] += diff * (1 - Math.exp(-dt * 14))
        moving = true
      }
    }
    if (moving || this.dirty || this.reduced) {
      const { yaw, pitch, x, y, scale } = this.current
      const camera = this.camera
      const px = scale * Math.min(this.w / 14.45, this.h / 7.38)
      this.scale = px
      camera.left = -this.w / px / 2
      camera.right = -camera.left
      camera.top = this.h / px / 2
      camera.bottom = -camera.top
      camera.position.set(
        x + Math.sin(yaw) * Math.cos(pitch) * 35,
        y + Math.sin(pitch) * 35,
        Math.cos(yaw) * Math.cos(pitch) * 35,
      )
      camera.lookAt(x, y, 0)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      this.placeLabels()
      this.dirty = moving
    }
    if (this.cursor) {
      const { x, y } = this.cursor
      this.cursor = undefined
      const c = this.hit(x, y)
      if (c) this.showHint(c, x, y)
      else this.hideHint()
    }
    if (!this.reduced && !this.paused) this.elapsed += dt * (this.playing ? this.speed * 1.75 : 0.55)
    if (!this.sheet)
      this.network.tick(this.elapsed, this.scale * this.renderer.getPixelRatio(), this.selected)
    this.renderer.render(this.scene, this.camera)
    if (moving || (!this.reduced && !this.paused && !this.sheet)) this.request()
  }
  dispose() {
    this.handlers.abort()
    this.observer.disconnect()
    cancelAnimationFrame(this.raf)
    this.clearSheet()
    disposeTree(this.scene)
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
