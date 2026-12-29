import * as T from 'three'
import { hash, rng } from '../engine/math'
import type { Edge, NodeId } from '../pipeline/graph'
import { payload, regionsByNode, type Activity, type RegionId } from '../pipeline/atlas'
import type { Layout } from './layout'
import { Afterglow } from './afterglow'
import { type Clock, type Spectrum, Filaments, aqua, ice, blue, between, flare } from './light'
import { axis, basis } from './surface'

const V = T.Vector3
export function connect(edges: Edge[], plan: Layout, time: Clock, scale: Clock) {
  const root = new T.Group()
  root.renderOrder = 3
  const { positions, rest, offsets } = plan
  const group = new Filaments()
  const fringe = new Filaments()
  const colors = new Map<NodeId, Spectrum>()
  for (const [id, region] of regionsByNode) colors.set(id, new T.Color(region.color).toArray() as Spectrum)
  const paths = edges.map(({ from, to, label }, index) => {
    const key = from + '>' + to
    const feedback = payload[key].feedback
    // Build the bundle once in its resting pose, even if a route change
    // happens while a section is already raised.
    const a = rest.get(from)!,
      b = rest.get(to)!
    const start = offsets.get(regionsByNode.get(from)!.id)!
    const end = offsets.get(regionsByNode.get(to)!.id)!
    group.slot = fringe.slot = index
    const length = a.distanceTo(b)
    const local = start === end
    const long = length > 3.7
    const r = rng(hash(label))
    const dir = b.clone().sub(a).normalize()
    const [x, y] = basis(dir)
    const mid = a.clone().lerp(b, 0.5)
    const arch =
      from === 'mic' && to === 'vad'
        ? new V(-0.05, -0.36, 0.3)
        : from === 'vad' && to === 'turn'
          ? new V(-0.16, -0.39, 0.12)
          : from === 'speaker' && to === 'mic'
            ? new V(-0.45, -3.3, -0.4)
            : from === 'motion' && to === 'camera'
              ? new V(0.28, 1.85, -0.57)
              : axis(r).multiplyScalar(Math.min(1.52, length * 0.34))
    const ctrl1 = mid.clone().lerp(a, 0.34).addScaledVector(arch, 0.93)
    const ctrl2 = mid.clone().lerp(b, 0.34).addScaledVector(arch, 1.18)
    ctrl1.z -= local ? 0.18 : 0.58
    ctrl2.z += local ? 0.18 : 0.56
    const path = new T.CubicBezierCurve3(a, ctrl1, ctrl2, b)
    // Match the offset interpolation used by the filament vertex shader.
    const pointAt = (t: number, out: T.Vector3) =>
      path
        .getPoint(t, out)
        .addScaledVector(start, 1 - t)
        .addScaledVector(end, t)
    const n = long ? 22 : 15,
      pieces = long ? 56 : 36
    for (let j = 0; j < n; j++) {
      const core = j < (long ? 6 : 5)
      const bundle = core ? group : fringe
      const spread = feedback ? 0.19 : core ? 0.35 : 1
      const hue = r()
      const c1 = between(between(aqua, blue, hue), colors.get(from)!, 0.52)
      const c2 = between(between(ice, blue, hue), colors.get(to)!, 0.52)
      const shift = (r() - 0.5) * (long ? 0.65 : 0.33) * spread,
        z = (r() - 0.5) * 0.64 * spread,
        offset = r(),
        speed = (1.3 + 0.86 * r()) / Math.max(1.7, length)
      const phase = r() * Math.PI * 2
      let p = a
      for (let k = 1; k <= pieces; k++) {
        const u = k / pieces,
          w = Math.sin(u * Math.PI)
        const v = path
          .getPoint(u)
          .addScaledVector(
            x,
            w * (shift + spread * (0.05 * Math.sin(u * 15 + phase) + 0.045 * (r() - 0.5))),
          )
          .addScaledVector(y, w * (z + spread * (0.087 * Math.cos(u * 9 + phase) + 0.01 * (r() - 0.5))))
        const color = between(c1, c2, u)
        const value = (0.028 + 0.13 * r() ** 3) * (j === 0 ? 2 : 1)
        // Omit the same sections on every strand for legible feedback dashes.
        if (!feedback || (k - 1) % 5 < 3) {
          bundle.line(p, v, color, value, (k - 1) / pieces, u, offset, speed)
          if (r() < 0.21) bundle.point(v, color, 0.39 + r() * 0.68, 1 + 2.1 * r(), offset, u, speed)
        }
        p = v
      }
    }
    const spark = flare(ice, 1.24, 1.75, time, 0.47)
    spark.material.uniforms.hot.value = 1
    root.add(spark)
    return {
      from,
      to,
      key,
      local,
      start,
      end,
      pointAt,
      spark,
      progress: 0,
      light: new Afterglow(7.5),
      outer: new Afterglow(7.5),
    }
  })
  const starts = paths.map((p) => p.start)
  const ends = paths.map((p) => p.end)
  for (const batch of [group, fringe]) {
    const bundle = batch.build(time, scale, 0, starts, ends)
    bundle.renderOrder = root.renderOrder
    root.add(bundle)
  }
  const sites = Array.from(positions, ([id, p]) => {
    const glow = flare(colors.get(id)!, 1.94, 0.3, time, 0.63)
    glow.position.copy(p)
    root.add(glow)
    return { id, p, glow, light: new Afterglow(1.45) }
  })
  let carrier: (typeof paths)[number] | undefined
  const point = new V(),
    ahead = new V(),
    behind = new V()
  let offset = 0
  return {
    root,
    highlight(
      live: Activity,
      route: Set<string>,
      now: number,
      immediate: boolean,
      selected?: NodeId,
      focused = false,
      region?: RegionId,
    ) {
      const member = (id: NodeId) => regionsByNode.get(id)!.id === region
      carrier = paths.find((p) => p.key === live.primary)
      for (const { key, from, to, local, light, outer } of paths) {
        const on = live.links.has(key)
        const inspected = selected === from || selected === to
        let idle = local ? 1.3 : 0.37
        if (region) idle = member(from) || member(to) ? (local ? 2.65 : 0.86) : 0.04
        if (focused) idle = route.has(key) ? 0.98 : 0.008
        if (inspected) idle = Math.max(idle, 2.1)
        light.set(on, idle, now, immediate, live.quietLinks?.has(key) ? 0.22 : 1)
        outer.set(on && live.role(key) === 'primary', idle, now, immediate)
      }
      for (const { id, light } of sites) {
        light.set(
          live.lit.has(id),
          selected === id ? 1.45 : member(id) ? 0.95 : region ? 0.014 : 0.105,
          now,
          immediate,
          live.quietNodes?.has(id) ? 0.28 : 1,
        )
      }
    },
    signalPosition(camera: T.Camera) {
      if (!carrier) return
      point.copy(carrier.spark.position).project(camera)
      // Project the tangent too. Turning the sphere can reverse the apparent
      // direction of the same signal, especially on short feedback paths.
      carrier.pointAt(Math.min(1, offset + 0.015), ahead).project(camera)
      const delta = ahead.sub(carrier.pointAt(Math.max(0, offset - 0.015), behind).project(camera))
      return { point, delta }
    },
    tick(now: number, progress: number, reduced: boolean) {
      let changing = false
      offset = reduced ? 0.55 : progress > 0 ? progress : (time.value * 0.37) % 1
      paths.forEach((path, i) => {
        const { spark, light, outer } = path
        const sample = light.sample(now)
        const halo = outer.sample(now)
        changing ||= sample.changing || halo.changing
        group.weights[i] = sample.power
        group.hot[i] = sample.hot
        fringe.weights[i] = halo.power
        fringe.hot[i] = halo.hot
        spark.visible = sample.level > 0
        spark.material.uniforms.power.value = 0.48 * sample.level + 1.27 * halo.level
        // A fading pulse stays at the same point along a moving connection.
        if (light.active) path.progress = offset
        if (spark.visible) path.pointAt(path.progress, spark.position)
      })
      for (const { p, glow, light } of sites) {
        glow.position.copy(p)
        const sample = light.sample(now)
        changing ||= sample.changing
        glow.material.uniforms.hot.value = sample.hot
        glow.material.uniforms.power.value = sample.power
      }
      return changing
    },
  }
}
