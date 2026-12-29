import * as T from 'three'
import { rng } from '../engine/math'
import { engravedArc } from './glass'
import { aqua, ice, Filaments, type Clock } from './light'

// A chamfered cross-section with the engraving wrapping around all four faces.
// The last column is distance around the profile in quarter turns.
const profile = [
  [1, -0.68, 0.16],
  [1, 0.68, 0.84],
  [0.68, 1, 1.16],
  [-0.68, 1, 1.84],
  [-1, 0.68, 2.16],
  [-1, -0.68, 2.84],
  [-0.68, -1, 3.16],
  [0.68, -1, 3.84],
  [1, -0.68, 4.16],
]

// Each arc bends in depth between its two tips. Distances are relative to
// the sphere radius, with the slimmer arc on the right.
const orbitRadius = 1.22
const arcs = [
  { width: 0.126, angle: 4.99, span: 1.95, gain: 1.6, bow: -0.08, tilt: -0.06 },
  { width: 0.117, angle: 1.43, span: 1.81, gain: 1.36, bow: 0.09, tilt: 0.05 },
  { width: 0.074, angle: 3.29, span: 1.26, gain: 1.02, bow: 0.04, tilt: -0.1 },
]

function outerArcs(lines: Filaments, time: Clock, speech: Clock) {
  const random = rng(746)
  return arcs.map(({ width, angle, span, gain, bow, tilt }, arc) => {
    const segments = Math.ceil(span * 72)
    const positions: number[] = []
    const uv: number[] = []
    const panels: number[] = []
    const indices: number[] = []
    function slice(u: number, first: boolean, panel = -1) {
      const t = 2 * u - 1
      const a = angle + span * t * 0.5
      const radial = new T.Vector3(-Math.cos(a), -Math.sin(a), 0)
      const p = radial.clone().multiplyScalar(orbitRadius)
      p.z = bow * (1 - t * t) + tilt * t
      // Sweep the section perpendicular to the tangent. The slope is
      // dz/dt divided by the distance travelled around the orbit per dt.
      const slope = (tilt - 2 * bow * t) / (orbitRadius * span * 0.5)
      const axial = new T.Vector3(radial.y * slope, -radial.x * slope, 1).setLength(width * 0.45)
      radial.multiplyScalar(width * 0.5)
      const point = (x: number, y: number) => p.clone().addScaledVector(radial, x).addScaledVector(axial, y)
      let previous: T.Vector3 | undefined
      profile.forEach(([x, y, v], j) => {
        const pos = panel < 0 ? point(x, y) : point(0.5 + 0.5 * x, 0.55 * y)
        const b = panels.length
        positions.push(pos.x, pos.y, pos.z)
        uv.push(u, v)
        panels.push(panel)
        if (!first && j) {
          const a = b - profile.length
          indices.push(a - 1, b - 1, b, a - 1, b, a)
        }
        if (previous && (u === 0 || u === 1)) lines.line(previous, pos, aqua, gain)
        previous = pos
      })
      if (panel >= 0) return
      for (let j = 0; j < 2; j++) {
        const [x, y] = profile[Math.floor(random() * (profile.length - 1))]
        lines.point(point(x, y), ice, gain * random(), 1 + 2.7 * random(), random(), 0, 0.09)
      }
    }
    for (let i = 0; i <= segments; i++) slice(i / segments, i === 0)
    // Each moving strip sits between two engraved joints. Independent end
    // vertices keep the edges crisp as neighbouring strips lift apart.
    for (let j = 0; j < 10; j++) {
      for (let i = 0; i <= 8; i++) {
        slice((j + 0.53 + 0.94 * (i / 8)) / 11, i === 0, arc * 10 + j)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setAttribute('panel', new T.Float32BufferAttribute(panels, 1))
    geometry.setIndex(indices)
    return new T.Mesh(geometry, engravedArc(aqua, lines.strength, gain, time, speech))
  })
}

// The outer shell turns independently of the four selectable sectors. Keep
// its orbit near the sphere's silhouette, with room for the sides to tilt.
export function rim(radius: number, time: Clock, scale: Clock) {
  const lines = new Filaments()
  const speech = { value: 0 }
  const meshes = outerArcs(lines, time, speech)
  const orbit = lines.build(time, scale)
  orbit.add(...meshes)
  const group = new T.Group()
  group.name = 'outer-arcs'
  group.add(orbit)
  const eye = new T.Vector3()
  const forward = new T.Vector3()
  return {
    group,
    update(camera: T.Camera, power: number, level: number) {
      const distance = camera.position.length() / radius
      group.visible = distance > orbitRadius
      if (!group.visible) return
      eye.copy(camera.position).normalize()
      forward.set(0, 0, 1).applyQuaternion(camera.quaternion)
      group.quaternion.setFromUnitVectors(forward, eye).multiply(camera.quaternion)
      // The sphere's silhouette lies in a plane R²/d toward the camera.
      // Following it also keeps the gap open under zoom.
      group.position.copy(eye).multiplyScalar(orbitRadius ** 2 / distance)
      orbit.rotation.set(
        -0.12 * eye.y,
        0.12 * eye.x + 0.05 * Math.sin(time.value * 0.29),
        time.value * 0.043 + 0.68 * (eye.y - eye.x),
      )
      lines.strength.value = power
      // Quiet phonemes still move the engraving. All travel is outward,
      // preserving the gap to the four selectable regions at every zoom.
      speech.value = Math.sqrt(Math.max(0, level - 0.008))
      orbit.scale.setScalar(1 + speech.value * (0.007 + 0.006 * Math.sin(31 * time.value)))
    },
  }
}
