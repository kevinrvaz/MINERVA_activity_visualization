import type * as T from 'three'
import type { NodeId } from '../pipeline/graph'
import type { Layout } from './layout'
import { regionsByNode, type RegionId } from '../pipeline/atlas'

export type Box = { x: number; y: number; w: number; h: number }
const offsets = Array.from({ length: 32 }, (_, i) => {
  const angle = (i / 8) * Math.PI
  return { x: Math.sin(angle), y: -Math.cos(angle), extra: i < 16 ? 0 : 16 }
})

// Prefer a straight line. If another badge sits across it, take the
// shallowest curve that clears the intervening stages.
function leader(x: number, y: number, endX: number, endY: number, badges: { x: number; y: number }[]) {
  const dx = endX - x
  const dy = endY - y
  const length = Math.hypot(dx, dy)
  const straight = ' L ' + endX + ' ' + endY
  if (!badges.length || length < 25) return straight
  for (const bend of [0, 26, -26, 52, -52, 84, -84]) {
    const bx = (-dy * bend) / length,
      by = (dx * bend) / length
    const blocked = badges.some((p) => {
      const t = ((p.x - x) * dx + (p.y - y) * dy) / (length * length)
      if (t <= 0 || t >= 1) return false
      const offset = 2 * t * (1 - t)
      return Math.hypot(x + t * dx + offset * bx - p.x, y + t * dy + offset * by - p.y) < 20
    })
    if (!blocked) return bend ? ` Q ${x + dx / 2 + bx} ${y + dy / 2 + by} ${endX} ${endY}` : straight
  }
  return straight
}

// Region names remain fixed in screen space. Their leaders, stage markers and
// the packet on the main signal all project the same world-space coordinates.
export function regionLabels(
  host: HTMLDivElement,
  plan: Layout,
  camera: T.Camera,
  anchors: Map<RegionId, T.Vector3>,
) {
  const layer = host.querySelector<SVGSVGElement>('.region-leaders')!
  const packet = host.querySelector<HTMLElement>('.signal-packet')!
  const lines = new Map<HTMLElement, SVGPathElement>()
  let blocked: Box[] = []
  let lastOffset = offsets[0]
  let w = 0,
    h = 0
  function position(width: number, height: number, enabled: boolean, focus?: RegionId, member?: NodeId) {
    w = width
    h = height
    const bounds = host.getBoundingClientRect()
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { x: r.left - bounds.left, y: r.top - bounds.top, w: r.width, h: r.height }
    }
    const items = enabled
      ? Array.from(host.querySelectorAll<HTMLElement>('.region-title,.members button'))
      : []
    for (const [el, line] of lines) {
      if (!items.includes(el)) {
        line.remove()
        lines.delete(el)
      }
    }
    if (focus) host.dataset.highlight = focus
    else delete host.dataset.highlight
    if (!enabled) return []
    const compact = host.querySelector('.compact-caption')!.clientHeight > 0
    const list = host.querySelector<HTMLElement>('.members')
    if (list && compact) {
      const id = list.parentElement!.querySelector<HTMLElement>('.region-title')!.dataset.region as RegionId
      list.dataset.dock =
        id === 'understanding'
          ? 'bottom'
          : plan.centers.get(id)!.clone().project(camera).x > 0
            ? 'left'
            : 'right'
    }
    blocked = Array.from(
      host.parentElement!.querySelectorAll(
        '.region,.region-caption,.members,.model-heading,.viewport-tools,.scene-footer,.compact-caption',
      ),
    )
      .filter((el) => getComputedStyle(el).visibility !== 'hidden')
      .map(rect)
      .filter((b) => b.w > 0)
    for (const el of items) {
      let line = lines.get(el)
      if (!line) {
        line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        lines.set(el, line)
        layer.append(line)
      }
      const id = (el.dataset.member ?? el.dataset.anchor) as NodeId
      const { id: region, members } = regionsByNode.get(id)!
      const b = rect(el)
      const detail = !!el.dataset.member
      const chosen = focus === region
      if (detail) el.toggleAttribute('data-pointed', chosen && id === member)
      else el.parentElement!.toggleAttribute('data-highlight', chosen)
      const cx = b.x + (compact ? b.w * 0.5 : b.x < width / 2 ? b.w : 0)
      const cy = b.y + (compact ? (b.y < height / 2 ? b.h : 0) : b.h * 0.5)
      const node = (detail ? plan.positions.get(id)! : anchors.get(region)!).clone()
      if (!detail && region === 'understanding') {
        // The core stays spherical at every orbit. Attach the label to its
        // visible edge toward the control, including the top row on phones.
        const projected = plan.centers.get(region)!.clone().project(camera)
        const radius = node.length()
        node
          .set(cx - ((1 + projected.x) * width) / 2, ((1 - projected.y) * height) / 2 - cy, 0)
          .transformDirection(camera.matrixWorld)
          .multiplyScalar(radius)
      }
      node.project(camera)
      const x = Math.round(((node.x + 1) * width) / 2),
        y = Math.round(((1 - node.y) * height) / 2)
      line.style.visibility =
        node.z > 1 ||
        node.z < -1 ||
        x < 0 ||
        y < 0 ||
        x > width ||
        y > height ||
        (detail ? compact : !compact && !!el.closest('.open'))
          ? 'hidden'
          : 'visible'
      const active = detail ? el.classList.contains('carrying') : !!el.closest('.lit')
      line.style.stroke = active ? '#ffb371' : getComputedStyle(el).getPropertyValue('--tint')
      const highlight = chosen && (!detail || !member || id === member)
      line.style.opacity = highlight ? '1' : focus ? '0.24' : active ? '0.95' : '0.66'
      line.style.strokeWidth = highlight ? (id === member ? '2.5' : '1.7') : '1'
      line.classList.toggle('highlight', highlight)
      if (compact) {
        const knee = cy + Math.sign(y - cy) * Math.min(16, Math.abs(y - cy) * 0.35)
        line.setAttribute('d', 'M ' + cx + ' ' + cy + ' V ' + knee + ' L ' + x + ' ' + y)
      } else {
        const knee = cx + Math.sign(x - cx) * Math.min(39, Math.abs(x - cx) * 0.35)
        const badges = detail
          ? members
              .filter((m) => m !== id)
              .map((m) => {
                const v = plan.positions.get(m)!.clone().project(camera)
                return { x: ((1 + v.x) * width) / 2, y: ((1 - v.y) * height) / 2 }
              })
          : []
        line.setAttribute('d', 'M ' + cx + ' ' + cy + ' H ' + knee + leader(knee, cy, x, y, badges))
      }
    }
    return blocked
  }
  function move(projected?: { point: T.Vector3; delta: T.Vector3 }) {
    const point = projected?.point
    if (!point || point.z > 1 || point.z < -1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) {
      packet.style.visibility = 'hidden'
      return
    }
    const x = ((point.x + 1) * w) / 2,
      y = ((1 - point.y) * h) / 2
    const pw = packet.offsetWidth,
      ph = packet.offsetHeight
    // Search around the pulse rather than jumping from above to below it
    // whenever a marker crosses the label. Prefer small, continuous shifts.
    let nearest: { left: number; top: number; score: number; offset: typeof lastOffset } | undefined
    for (const offset of offsets) {
      const left = Math.max(6, Math.min(w - pw - 6, x + offset.x * (pw / 2 + 24 + offset.extra) - pw / 2))
      const top = y + offset.y * (ph / 2 + 23 + offset.extra) - ph / 2
      const score =
        (offset.x - lastOffset.x) ** 2 +
        (offset.y - lastOffset.y) ** 2 +
        0.1 * Math.abs(offset.x) +
        offset.extra * 0.025
      if (
        (nearest && nearest.score <= score) ||
        (Math.abs(left + pw / 2 - x) < pw / 2 + 7 && Math.abs(top + ph / 2 - y) < ph / 2 + 7) ||
        top < 6 ||
        top + ph > h - 6 ||
        blocked.some(
          (b) => left < b.x + b.w + 7 && left + pw > b.x - 7 && top < b.y + b.h + 7 && top + ph > b.y - 7,
        )
      )
        continue
      nearest = { left, top, offset, score }
    }
    if (nearest) {
      const { left, top, offset } = nearest
      lastOffset = offset
      packet.style.visibility = 'visible'
      const { delta } = projected
      packet.style.setProperty('--direction', Math.atan2(-delta.y * h, delta.x * w) + 'rad')
      packet.style.transform = 'translate3d(' + Math.round(left) + 'px,' + Math.round(top) + 'px,0)'
      return
    }
    packet.style.visibility = 'hidden'
  }
  return { position, move }
}
