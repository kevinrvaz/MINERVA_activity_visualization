import * as T from 'three'
import { observe, type Comparison, type Sample } from '../data/transformations'
import type { ExecutionTrace } from '../types'
import type { Cell } from './geometry'

type Mark = { point: T.Vector3; size: T.Vector3; cell: Cell }
export type Side = 'before' | 'after'

// The guides share world coordinates with the pickable tensor samples.
export function makeGuide(group: T.Group, marks: Mark[], trace: ExecutionTrace, token: number) {
  function frame(color: string, side: Side) {
    const outline = new T.LineSegments(
      new T.BufferGeometry(),
      new T.LineBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      }),
    )
    outline.renderOrder = 7
    outline.name = 'comparison-' + side
    outline.visible = false
    const shade = new T.Mesh(
      new T.BoxGeometry(),
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.09,
        depthTest: false,
        depthWrite: false,
      }),
    )
    shade.renderOrder = 6
    outline.add(shade)
    group.add(outline)
    return { outline, shade }
  }
  const before = frame('#65eaff', 'before'),
    after = frame('#ffb36d', 'after')
  function bounds(sample: Sample) {
    const { source } = observe(sample, trace)
    let subset = marks.filter((m) => m.cell.stage === source.stage && m.cell.tensor === source.tensor)
    if (
      trace.tokens.length &&
      ['words', 'ids', 'bars', 'attention', 'image', 'sequence'].includes(source.sketch) &&
      !trace.stages[source.stage].choices
    ) {
      const selected = subset.filter((m) => m.cell.row === token)
      if (selected.length) subset = selected
    }
    const box = new T.Box3()
    const v = new T.Vector3()
    for (const m of subset) {
      box.expandByPoint(v.copy(m.point).addScaledVector(m.size, 0.5))
      box.expandByPoint(v.copy(m.point).addScaledVector(m.size, -0.5))
    }
    return box.expandByScalar(0.103)
  }
  function draw({ outline, shade }: ReturnType<typeof frame>, box: T.Box3, strong = false) {
    if (box.isEmpty()) return
    const points: T.Vector3[] = []
    const size = box.getSize(new T.Vector3())
    box.getCenter(shade.position)
    shade.scale.copy(size)
    shade.material.opacity = strong ? 0.17 : 0.066
    for (let i = 0; i < 8; i++) {
      const a = new T.Vector3(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z,
      )
      for (let axis = 0; axis < 3; axis++) {
        const sign = i & (1 << axis) ? -1 : 1
        const len = Math.min(0.24, size.getComponent(axis) * 0.33)
        points.push(a, a.clone().setComponent(axis, a.getComponent(axis) + len * sign))
      }
    }
    outline.geometry.dispose()
    outline.geometry = new T.BufferGeometry().setFromPoints(points)
    outline.visible = true
  }
  return (pair?: Comparison, side?: Side) => {
    before.outline.visible = after.outline.visible = false
    if (!pair) return
    const a = bounds(pair.before),
      b = bounds(pair.after)
    if (side === 'before' || (!side && !a.intersectsBox(b))) draw(before, a, !!side)
    if (side !== 'before') draw(after, b, !!side)
  }
}
