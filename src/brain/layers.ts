import * as T from 'three'
import { hash, rng } from '../engine/math'
import { atlas, type RegionId } from '../pipeline/atlas'
import {
  type Layout,
  type OuterRegion,
  sectors,
  spherical,
  memoryAngle,
  memoryTrack,
  memoryRadius,
  innerRadius,
  outerRadius,
} from './layout'
import { band, glass, type GlassShape } from './glass'
import { rim } from './rim'
import { wispResponse } from './wisps'
import { Filaments, blue, between, ice, flare, type Clock, type Spectrum } from './light'
import type { Random } from './surface'

type Track = (angle: number, radius: number) => T.Vector3
type Layer = { shape: GlassShape; face: T.BufferGeometry; anchor: T.Vector3 }

// Fine registration marks and points follow each orbit's outer edge.
function trace(
  batch: Filaments,
  track: Track,
  radius: number,
  angle: number,
  span: number,
  tint: Spectrum,
  random: Random,
  gain: number,
) {
  const start = angle - span / 2
  const glow = between(tint, ice, 0.31)
  const n = Math.ceil(span * radius * 38)
  for (let i = 0; i <= n; i++) {
    const a = start + (span * i) / n
    const major = i % 7 === 0 || i === n
    const p = track(a, radius)
    batch.line(p, track(a, radius - (major ? 0.017 : 0.007)), glow, gain * (major ? 0.88 : 0.36))
    if (major) {
      batch.point(p, glow, gain * 1.4, 2 + random() * 1.6, random(), 0, 0.12)
      batch.point(p, tint, gain * 0.16, 10, random(), 0, 0.13)
    }
  }
}

function core(): Layer {
  const radius = 0.3
  return { shape: 'core', face: new T.SphereGeometry(radius, 96, 64), anchor: new T.Vector3(radius, 0, 0) }
}

function memory(batch: Filaments, tint: Spectrum, random: Random): Layer {
  const track = memoryTrack
  const r = memoryRadius
  trace(batch, track, r, memoryAngle, 1.74, tint, random, 1.54)
  trace(batch, track, r, memoryAngle + Math.PI, 1.98, tint, random, 0.74)
  return {
    shape: 'ring',
    face: band(track, r - 0.02, r + 0.02, 0.038),
    anchor: track(memoryAngle, r),
  }
}

function sector(batch: Filaments, id: OuterRegion, tint: Spectrum, random: Random): Layer {
  const { angle, span, inclination } = sectors[id]
  const track: Track = (a, r) => spherical(a, r, inclination(a))
  const shade = between(blue, tint, 0.73)
  trace(batch, track, outerRadius - 0.015, angle, span * 0.96, tint, random, 2.25)
  trace(batch, track, innerRadius + 0.017, angle - 0.025, span * 0.85, tint, random, 1.46)
  for (let i = 0; i < 42; i++) {
    const a = angle + (random() - 0.5) * span * 0.89
    const r = T.MathUtils.lerp(innerRadius, outerRadius - 0.038, random())
    const d = (0.025 + random() * 0.137) * (r > 0.78 ? -1 : 1)
    const phase = random()
    const p = track(a, r),
      q = track(a, r + d)
    batch.line(p, q, shade, 0.09 + 0.28 * random(), 0, 0.43, phase, 0.07)
    const end = track(a + 0.02, r + d + 0.015)
    batch.line(q, end, tint, 0.32)
    batch.point(end, tint, 1.3, 2 + random(), phase)
  }
  const face = band(track, innerRadius, outerRadius, 0.046, angle, span)
  return { shape: 'sector', face, anchor: track(angle, outerRadius - 0.015) }
}

export function layers(plan: Layout, time: Clock, scale: Clock) {
  const root = new T.Group()
  root.renderOrder = 1
  root.scale.setScalar(plan.radius)
  let rimPower = 1
  const outer = rim(plan.radius, time, scale)
  const response = wispResponse(plan.centers.get('hearing')!)
  const banks = new Filaments()
  const anchors = new Map<RegionId, T.Vector3>()
  const meshes: T.Mesh[] = []
  const regions = atlas.map(({ id, color }, index) => {
    banks.slot = index
    const tint = new T.Color(color).toArray() as Spectrum
    const random = rng(hash(id))
    const pieces =
      id === 'understanding'
        ? core()
        : id === 'memory'
          ? memory(banks, tint, random)
          : sector(banks, id, tint, random)
    const power = { value: 0 }
    const mesh = new T.Mesh(pieces.face, glass(tint, time, power, pieces.shape, response.uniforms))
    mesh.name = id
    meshes.push(mesh)
    root.add(mesh)
    const anchor = pieces.anchor.multiplyScalar(plan.radius)
    anchors.set(id, anchor.clone())
    return { id, power, anchor, mesh, offset: plan.offsets.get(id)! }
  })
  const wires = banks.build(
    time,
    scale,
    0,
    meshes.map((mesh) => mesh.position),
  )
  wires.renderOrder = 2
  const hub = flare(ice, 0.74, 0.4, time, 0.74)
  wires.add(hub)
  root.add(wires, outer.group)
  const ray = new T.Raycaster()
  const cursor = new T.Vector2()
  let background = 1
  return {
    root,
    anchors,
    response,
    move(now: number, current: RegionId | ReadonlySet<RegionId>, selected?: RegionId, immediate = false) {
      if (!plan.move(now, current, selected, immediate)) return false
      for (const { id, anchor, mesh, offset } of regions) {
        mesh.position.copy(offset).divideScalar(plan.radius)
        anchors.get(id)!.addVectors(anchor, offset)
      }
      return true
    },
    orient(camera: T.Camera, speech = 0) {
      outer.update(camera, rimPower, speech)
    },
    pick(camera: T.Camera, x: number, y: number) {
      ray.setFromCamera(cursor.set(x, y), camera)
      return ray.intersectObjects(meshes, false)[0]?.object.name as RegionId | undefined
    },
    tick(
      dt: number,
      immediate: boolean,
      current: RegionId | ReadonlySet<RegionId>,
      focus: RegionId | undefined,
      clear: boolean,
      routeOnly: boolean,
    ) {
      let changing = false
      const approach = (value: number, target: number) => {
        if (immediate || Math.abs(value - target) < 0.004) return target
        changing = true
        return T.MathUtils.lerp(value, target, 1 - Math.exp(-dt * 19))
      }
      regions.forEach(({ id, power }, i) => {
        const on = typeof current === 'string' ? id === current : current.has(id)
        let target = on ? 1.55 : 0.76
        if (clear) target = 0.65
        if (routeOnly) target = 0.13
        if (focus) target = focus === id ? 3.22 : 0.134
        banks.weights[i] = approach(banks.weights[i], target)
        power.value = banks.weights[i] * (id === 'understanding' ? 0.47 : 0.8)
        if (id === 'understanding') hub.material.uniforms.power.value = banks.weights[i] * 0.48
      })
      rimPower = approach(rimPower, focus || routeOnly ? 0.3 : 1.37)
      background = approach(background, focus ? 0.144 : routeOnly ? 0.23 : 0.49)
      return { background, changing }
    },
  }
}
