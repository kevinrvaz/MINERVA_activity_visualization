import * as T from 'three'
import { hash, rng } from '../engine/math'
import type { Edge, Node, NodeId } from './graph'

const V = T.Vector3
export function makeFlows(edges: Edge[], nodes: Node[], compact: boolean) {
  const root = new T.Group()
  const find = (id: NodeId) => nodes.find((node) => node.id === id)!
  const sparks: { curve: T.CubicBezierCurve3; offset: number; rate: number; edge: number }[] = []
  const colors: number[] = []
  const lines = edges.map(({ from, to, arc, feedback, label }, edge) => {
    const a = find(from),
      b = find(to)
    const start = new V(a.x, a.y, a.z),
      end = new V(b.x, b.y, b.z)
    const c1 = new T.Color(a.color),
      c2 = new T.Color(b.color)
    const random = rng(hash(label))
    const coords: number[] = [],
      shades: number[] = []
    const count = feedback ? 2 : 8
    let tip = new V(),
      tangent = new V()
    for (let i = 0; i < count; i++) {
      const p = start.clone(),
        q = end.clone()
      const vertical = Math.abs(p.y - q.y) > Math.abs(p.x - q.x) * 1.65
      const spread = (n: Node, v: T.Vector3) => {
        const dy = feedback ? 0 : (i + 0.3 + 0.4 * random()) / count - 0.5
        if (vertical) v.x += dy * 0.85
        else v.y += dy * n.height * 0.77
        v.z += random() * 0.32 - 0.21
      }
      spread(a, p)
      spread(b, q)
      const c = p.clone(),
        d = q.clone()
      if (vertical) {
        c.y += (q.y - p.y) * 0.54
        d.y -= (q.y - p.y) * 0.54
        c.x += compact ? 0 : arc
        d.x += compact ? 0 : arc
      } else {
        c.x += (q.x - p.x) * 0.44
        d.x -= (q.x - p.x) * 0.44
        const lift = compact ? 0 : arc
        c.y += lift
        d.y += lift
      }
      if (feedback) {
        c.z -= 1.17
        d.z -= 1.17
        if (!compact && from === 'speaker' && to === 'mic') {
          c.set(2, -5.48, -1.85)
          d.set(-7.65, -5.83, -1.3)
        }
        if (!compact && from === 'motion' && to === 'camera') {
          c.set(2.45, 5.12, -2.12)
          d.set(-5.3, 5.24, -2.13)
        }
        if (!compact && from === 'motion' && to === 'tts') {
          c.set(4.32, 0.5, -1.1)
          d.set(4.16, -2.72, -1.32)
        }
      }
      const curve = new T.CubicBezierCurve3(p, c, d, q)
      const pieces = feedback ? 55 : 26
      let prev = p
      const tint = c1.clone()
      for (let s = 1; s <= pieces; s++) {
        const t = s / pieces,
          point = curve.getPoint(t)
        if (!feedback || s % 3 !== 0) {
          coords.push(...prev.toArray(), ...point.toArray())
          shades.push(...tint.toArray())
          tint.lerpColors(c1, c2, t)
          shades.push(...tint.toArray())
        }
        prev = point
      }
      if (i === Math.floor(count / 2)) {
        tip = curve.getPoint(0.5)
        tangent = curve.getTangent(0.5)
      }
      if (i % 2 === 0 || feedback) {
        sparks.push({
          edge,
          curve,
          offset: random(),
          rate: (0.8 + 0.42 * random()) / Math.max(0.8, curve.getLength() * 0.42),
        })
        colors.push(...c1.clone().lerp(c2, 0.5).lerp(new T.Color('white'), 0.3).toArray())
      }
    }
    const geom = new T.BufferGeometry()
    geom.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
    geom.setAttribute('color', new T.Float32BufferAttribute(shades, 3))
    const line = new T.LineSegments(
      geom,
      new T.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    root.add(line)
    const arrow = new T.Mesh(
      new T.ConeGeometry(0.069, 0.19, 9),
      new T.MeshBasicMaterial({ color: c1.clone().lerp(c2, 0.55), transparent: true, depthWrite: false }),
    )
    arrow.position.copy(tip)
    arrow.quaternion.setFromUnitVectors(new V(0, 1, 0), tangent)
    root.add(arrow)
    return { line, arrow, a, b, key: from + '>' + to, feedback }
  })
  const geometry = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(sparks.length * 3), 3)
  const sizes = new T.BufferAttribute(new Float32Array(sparks.length), 1)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('radius', sizes)
  geometry.setAttribute('tint', new T.Float32BufferAttribute(colors, 3))
  const points = new T.Points(
    geometry,
    new T.ShaderMaterial({
      vertexShader:
        'attribute vec3 tint;attribute float radius; varying vec3 v; void main(){v=tint;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=radius;if(radius<0.1)gl_Position.x=4.*gl_Position.w;}',
      fragmentShader:
        'varying vec3 v; void main(){float r=2.*length(gl_PointCoord-.5);float a=pow(max(0.,1.-r),3.)+.75*(1.-smoothstep(.04,.22,r));gl_FragColor=vec4(v,a);}',
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  points.frustumCulled = false
  root.add(points)
  const point = new V()
  let strength: number[] = []
  function highlight(
    active: string[],
    route: Set<string>,
    focus?: NodeId,
    routeOnly = false,
    quiet?: Set<string>,
  ) {
    strength = lines.map(({ a, b, line, arrow, key, feedback }) => {
      const bright = focus ? focus === a.id || focus === b.id : active.includes(key)
      const dim = !!a.disabled || !!b.disabled
      const normal = route.has(key)
      line.material.opacity = dim
        ? 0.036
        : bright
          ? feedback
            ? 0.74
            : 0.47
          : normal
            ? feedback
              ? 0.28
              : 0.205
            : feedback
              ? 0.045
              : 0.095
      if ((feedback || routeOnly) && !bright && !normal) line.material.opacity = 0
      arrow.visible = !dim && (bright || (normal && !compact && !feedback))
      arrow.material.opacity = bright ? 0.97 : 0.47
      if (!dim && !focus && quiet?.has(key)) {
        line.material.opacity *= 0.46
        arrow.material.opacity *= 0.42
        return 0.48
      }
      return dim ? 0 : bright ? 1 : normal ? 0.56 : feedback || routeOnly ? 0 : 0.26
    })
  }
  function tick(t: number, px: number) {
    sparks.forEach(({ curve, offset, rate, edge }, i) => {
      curve.getPoint((t * rate + offset) % 1, point)
      positions.setXYZ(i, point.x, point.y, point.z)
      sizes.setX(i, Math.min(38, px * 0.44) * strength[edge])
    })
    positions.needsUpdate = sizes.needsUpdate = true
  }
  return { root, highlight, tick }
}
