import { MathUtils, Vector3 } from 'three'
import { atlas, type RegionId } from '../pipeline/atlas'
import type { NodeId } from '../pipeline/graph'

export type OuterRegion = Exclude<RegionId, 'understanding' | 'memory'>
const radians = Math.PI / 180

// Four openings around one spherical shell. The two wider gaps leave a
// sightline to the decision core on the right and to memory below it.
function sector(bearing: number, span: number, slope: number) {
  const angle = bearing * radians
  const inclination = (a: number) => slope * (1 + 0.69 * Math.sin(a - angle))
  return { angle, span: span * radians, inclination }
}
export const sectors = {
  vision: sector(126, 54, -0.31),
  hearing: sector(189, 56, 0.33),
  movement: sector(53, 72, 0.27),
  speech: sector(301, 78, -0.24),
} satisfies Record<OuterRegion, ReturnType<typeof sector>>

export function spherical(a: number, r: number, latitude: number) {
  return new Vector3(
    r * Math.cos(latitude) * Math.cos(a),
    r * Math.cos(latitude) * Math.sin(a),
    r * Math.sin(latitude),
  )
}
export const memoryAngle = 232 * radians
export const memoryRadius = 0.423
export function memoryTrack(angle: number, radius: number) {
  return spherical(angle, radius, 0.46 * Math.sin(angle + 1.14))
}

// Reserve travel on either side of each section, between Memory and the rim.
export const innerRadius = 0.576
export const outerRadius = 0.965

// Bearing in degrees and fractional distance across the section.
const sites = {
  camera: [123, 0.69],
  vision: [113, 0.18],
  yunet: [143, 0.44],
  mic: [177, 0.64],
  vad: [168, 0.18],
  turn: [197, 0.61],
  asr: [193, 0.14],
  autonomy: [58, 0.69],
  motion: [69, 0.16],
  robot: [38, 0.55],
  tts: [293, 0.18],
  speaker: [306, 0.67],
}

export function layout() {
  const radius = 3.65
  const positions = new Map<NodeId, Vector3>([
    ['intent', new Vector3(-0.17, 0.044, 0.051)],
    ['llm', new Vector3(0.17, -0.044, -0.051)],
    ['memory', memoryTrack(memoryAngle, memoryRadius)],
  ])
  const centers = new Map<RegionId, Vector3>([
    ['understanding', new Vector3()],
    ['memory', positions.get('memory')!.clone().multiplyScalar(radius)],
  ])
  const offsets = new Map<RegionId, Vector3>()
  const motions = atlas.flatMap((region) => {
    const offset = new Vector3()
    offsets.set(region.id, offset)
    if (region.id === 'understanding' || region.id === 'memory') return []
    const { id } = region
    const { angle, inclination } = sectors[id]
    const tilt = inclination(angle)
    const radial = spherical(angle, 1, tilt)
    const center = radial.clone().multiplyScalar(0.75 * radius)
    centers.set(id, center.clone())
    for (const member of region.members) {
      const [degrees, fraction] = sites[member]
      const a = degrees * radians
      const r = MathUtils.lerp(innerRadius, outerRadius, fraction)
      positions.set(member, spherical(a, r, inclination(a)))
    }
    // Pull the cartridge out and above its seat on selection. The inward
    // travel is independent so an open section still reacts to playback.
    const lift = spherical(angle, 0.095, tilt + Math.PI / 2)
      .addScaledVector(radial, 0.081)
      .multiplyScalar(radius)
    // The front pair have farther to travel because Memory tilts away
    // from them. Keep the back pair clear of its near edge.
    const dock = radial.multiplyScalar(-(0.064 + 0.14 * Math.max(0, tilt)) * radius)
    return [
      {
        id,
        members: region.members,
        center,
        offset,
        lift,
        dock,
        from: new Vector3(),
        target: new Vector3(),
        start: -Infinity,
      },
    ]
  })
  for (const p of positions.values()) p.multiplyScalar(radius)
  const rest = new Map(Array.from(positions, ([id, p]) => [id, p.clone()]))
  const next = new Vector3()
  function move(
    now: number,
    current: RegionId | ReadonlySet<RegionId>,
    selected?: RegionId,
    immediate = false,
  ) {
    let changed = false
    for (const m of motions) {
      next.setScalar(0)
      if (typeof current === 'string' ? m.id === current : current.has(m.id)) next.add(m.dock)
      if (m.id === selected) next.add(m.lift)
      if (!m.target.equals(next)) {
        m.from.copy(m.offset)
        m.target.copy(next)
        m.start = now
      }
      if (m.offset.equals(m.target)) continue
      const t = immediate ? 1 : MathUtils.smoothstep(now - m.start, 0, 380)
      if (t === 1) m.offset.copy(m.target)
      else m.offset.lerpVectors(m.from, m.target, t)
      centers.get(m.id)!.addVectors(m.center, m.offset)
      for (const node of m.members) positions.get(node)!.addVectors(rest.get(node)!, m.offset)
      changed = true
    }
    return changed
  }
  return { radius, positions, centers, rest, offsets, move }
}
export type Layout = ReturnType<typeof layout>
