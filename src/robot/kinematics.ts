import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import rig from './rig.json' with { type: 'json' }

export type Pose = {
  body: number
  yaw: number
  pitch: number
  roll: number
  x: number
  y: number
  z: number
  left: number
  right: number
}
export const neutral: Pose = { body: 0, yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, left: -10, right: 10 }
export const sleepPose: Pose = {
  ...neutral,
  x: -21,
  y: 1,
  z: -44,
  pitch: 24.4,
  yaw: -0.25,
  left: -174.75,
  right: 174.75,
}
export const rad = Math.PI / 180
export function transform([x, y, z, rx, ry, rz]: number[]) {
  return new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz, 'ZYX')).setPosition(x, y, z)
}
const joints = new Map(
  Object.entries(rig.joints).map(([name, j]) => [name, { link: j.link, origin: transform(j.origin) }]),
)
const joint = (id: string) => joints.get(id)!
const headInverse = joint('head_frame').origin.clone().invert()
const position = (m: Matrix4) => new Vector3().setFromMatrixPosition(m)
const revolve = (m: Matrix4, a: number) => m.clone().multiply(new Matrix4().makeRotationZ(a))

// All translations in the CAD frame are metres. Python's pose commands use mm and degrees.
export function solve(p: Pose, measured?: number[]) {
  const frames: Record<string, Matrix4> = { body_foot_3dprint: new Matrix4() }
  const body = (frames[joint('yaw_body').link] = revolve(joint('yaw_body').origin, p.body * rad))
  const head = (frames.xl_330 = transform([
    p.x / 1000,
    p.y / 1000,
    rig.offset + p.z / 1000,
    p.roll * rad,
    p.pitch * rad,
    (p.body + p.yaw) * rad,
  ]).multiply(headInverse))
  for (const side of ['left', 'right'] as const) {
    const j = joint(side + '_antenna')
    frames[j.link] = head.clone().multiply(revolve(j.origin, p[side] * rad))
  }
  let error = 0
  // Solve each motor in its own XY plane, intersecting the arm circle with
  // the 85 mm sphere around the corresponding platform attachment point.
  const motors = rig.solutions.map((branch, index) => {
    const i = index + 1
    const j = joint('stewart_' + i)
    const base = body.clone().multiply(j.origin)
    const endpoint =
      i === 6 ? position(head) : position(head.clone().multiply(joint('closing_' + i + '_2_frame').origin))
    const arm = position(joint('passive_' + i + '_x').origin)
    const target = endpoint.clone().applyMatrix4(base.clone().invert())
    const radius = Math.hypot(arm.x, arm.y)
    const plane = Math.hypot(target.x, target.y)
    const cos =
      (plane ** 2 + (target.z - arm.z) ** 2 + radius ** 2 - rig.length ** 2) / (2 * radius * plane)
    // Live frames include body yaw at index 0, followed by six Stewart motors.
    const theta = measured
      ? measured[i] * rad
      : Math.atan2(target.y, target.x) -
        Math.atan2(arm.y, arm.x) +
        branch * Math.acos(Math.max(-1, Math.min(1, cos)))
    const motor = (frames[j.link] = revolve(base, theta))
    const start = arm.applyMatrix4(motor)
    const direction = endpoint.clone().sub(start)
    error = Math.max(error, Math.abs(direction.length() - rig.length))
    const rod = joint('passive_' + i + '_z')
    const end = position(joint(i === 6 ? 'passive_7_x' : 'closing_' + i + '_1_frame').origin)
    const q = new Quaternion().setFromUnitVectors(end.normalize(), direction.normalize())
    frames[rod.link] = new Matrix4().makeRotationFromQuaternion(q).setPosition(start)
    return Math.atan2(Math.sin(theta), Math.cos(theta)) / rad
  })
  return { frames, motors, error }
}
