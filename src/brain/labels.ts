import type * as T from 'three'
import type { NodeId } from '../pipeline/graph'
import type { Step } from '../pipeline/tour'
import type { Layout } from './layout'
import type { Box } from './regionLabels'
import { regionsByNode, type RegionId } from '../pipeline/atlas'

export type LabelMode = 'auto' | 'all' | 'none'
const offsets: Record<NodeId, [number, number]> = {
  mic: [-1.35, 0.4],
  vad: [-2.45, -0.66],
  turn: [-1.91, 0.15],
  asr: [-1.84, 0.9],
  camera: [-1.49, -0.61],
  yunet: [-1.45, -1.25],
  intent: [-2.5, 0.42],
  vision: [-1.44, -1.78],
  llm: [3.49, -0.24],
  memory: [-1.95, 0.95],
  autonomy: [1.75, -0.73],
  motion: [1.52, 0.56],
  tts: [1.97, 1.03],
  speaker: [1.57, 0.73],
  robot: [1.65, -0.66],
}
type Input = {
  reserved: Box[]
  labels: HTMLElement[]
  leaders: SVGPathElement[]
  camera: T.Camera
  plan: Layout
  width: number
  height: number
  k: number
  portrait: boolean
  selected?: NodeId
  region?: RegionId
  member?: NodeId
  step: Step
  mode: LabelMode
}
export function placeLabels({
  reserved,
  labels,
  leaders,
  camera,
  plan,
  width,
  height,
  k,
  portrait,
  selected,
  region,
  member,
  step,
  mode,
}: Input) {
  const endpoints =
    step.links.length <= 2 ? new Set(step.links.flatMap((k) => k.split('>'))) : new Set<string>()
  const queue = labels.map((el, i) => {
    const id = el.dataset.node as NodeId
    const v = plan.positions.get(id)!.clone().project(camera)
    const x = Math.round((v.x + 1) * width * 0.5),
      y = Math.round((1 - v.y) * height * 0.5)
    const off = v.z > 1 || v.z < -1 || x < 0 || x > width || y < 0 || y > height
    const highlight = region === regionsByNode.get(id)!.id
    el.toggleAttribute('data-highlight', highlight)
    el.toggleAttribute('data-pointed', highlight && member === id)
    const priority =
      selected === id || member === id
        ? 6
        : highlight
          ? 5
          : step.node === id
            ? 4
            : step.active.includes(id) || endpoints.has(id)
              ? 3
              : 1
    return { el, id, x, y, off, highlight, priority, path: leaders[i], tag: el.querySelector('span')! }
  })
  // When the view turns edge-on, shrink nearby badges back to dots instead
  // of detaching the controls from their 3D sites. Pointing at a row or a
  // marker always brings its own icon to the front.
  const badges = queue.filter((p) => p.highlight && !p.off)
  for (const p of badges) {
    const gap = Math.min(...badges.filter((q) => q !== p).map((q) => Math.hypot(p.x - q.x, p.y - q.y)))
    const size = p.id === member ? 26 : Math.min(26, Math.floor(gap) - 3)
    p.el.toggleAttribute('data-crowded', size < 16)
    p.el.style.setProperty('--badge-size', size + 'px')
  }
  const taken: number[][] = []
  const left = width < 590 ? 10 : 21
  const top = width < 590 ? 73 : width < 850 ? 88 : 113
  const bottom = height - (width < 590 ? 64 : 70)
  for (const { id, x, y, off, el, tag, path, priority } of queue.sort((a, b) => b.priority - a.priority)) {
    el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)'
    el.style.visibility = off || mode === 'none' ? 'hidden' : 'visible'
    el.style.zIndex = String(priority)
    const visible = !off && (mode === 'all' || (mode === 'auto' && selected === id))
    path.style.visibility = 'hidden'
    tag.style.visibility = 'hidden'
    if (!visible) continue
    const w = tag.offsetWidth,
      h = tag.offsetHeight
    let [dx, dy] = offsets[id]
    if (portrait) {
      if (id === 'llm') {
        dx = 1.46
        dy = -1.56
      }
      if (id === 'asr') {
        dx = -1.3
        dy = 1.64
      }
      if (id === 'mic') {
        dx = -0.36
        dy = -2.65
      }
    }
    const step = Math.min(k, 82)
    let tx = x + dx * step - (dx < 0 ? w : 0)
    let ty = y + dy * step
    tx = Math.min(width - w - left, Math.max(left, tx))
    const hits = (a: number, b: number) =>
      taken.some(([px, py, pw]) => b < py + h + 5 && b > py - h - 5 && a < px + pw + 6 && a > px - w - 6) ||
      queue.some((v) => v.x > a - 10 && v.x < a + w + 10 && Math.abs(v.y - b) < h * 0.5 + 10)
    ty = Math.min(bottom, Math.max(top, ty))
    let found = false
    if (mode === 'auto') {
      // Only one preview is visible here. Find a nearby gap even after
      // orbiting, when its usual side of the sphere may be occupied.
      let best = Infinity
      for (const start of [x - w / 2, x - w - 23, x + 23, x - w * 0.25, x - w * 0.75, tx]) {
        const a = Math.max(left, Math.min(width - left - w, start))
        for (let b = top; b <= bottom; b += 7) {
          const distance = (x - a - w / 2) ** 2 + (y - b) ** 2
          if (distance >= best || (x > a - 16 && x < a + w + 16 && Math.abs(y - b) < h / 2 + 16)) continue
          if (
            reserved.some(
              (rect) =>
                a < rect.x + rect.w + 6 &&
                a + w > rect.x - 6 &&
                b - h / 2 < rect.y + rect.h + 6 &&
                b + h / 2 > rect.y - 6,
            )
          )
            continue
          const cost = distance + (hits(a, b) ? 180 ** 2 : 0)
          if (cost >= best) continue
          tx = a
          ty = b
          best = cost
          found = true
        }
      }
      if (!found) continue
      reserved.push({ x: tx, y: ty - h / 2, w, h })
    } else {
      // In All labels mode, tightly grouped sites can fill a whole column.
      // Search both sides of the preferred position before dropping a name.
      let best = Infinity
      const idealX = tx,
        idealY = ty
      for (const start of [idealX, idealX - w - 9, idealX + w + 9, left, width - left - w]) {
        const a = Math.max(left, Math.min(width - left - w, start))
        for (let b = top; b <= bottom; b += 6) {
          const cost = (a - idealX) ** 2 + (b - idealY) ** 2
          if (cost >= best || hits(a, b)) continue
          best = cost
          tx = a
          ty = b
          found = true
        }
      }
    }
    if (!found && priority < 3) continue
    taken.push([tx, ty, w])
    tag.style.transform = 'translate3d(' + Math.round(tx - x) + 'px,' + Math.round(ty - y - h / 2) + 'px,0)'
    tag.style.visibility = 'visible'
    const cx = Math.max(tx, Math.min(x, tx + w))
    const pivot = cx + Math.sign(x - cx) * Math.min(Math.abs(x - cx) * 0.45, 25)
    path.setAttribute('d', 'M ' + x + ' ' + y + ' L ' + pivot + ' ' + ty + ' H ' + cx)
    path.style.visibility = 'visible'
  }
  if (mode === 'auto') {
    for (const point of queue) {
      if (point.off) continue
      const size = point.highlight ? 14 : 7
      reserved.push({ x: point.x - size, y: point.y - size, w: size * 2, h: size * 2 })
    }
  }
}
