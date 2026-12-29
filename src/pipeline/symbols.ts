import * as T from 'three'
import { hash, rng } from '../engine/math'
import type { Node, NodeId } from './graph'

const V = T.Vector3,
  C = T.Color
const tau = 2 * Math.PI
const basic = (color: T.ColorRepresentation, opacity = 1) =>
  new T.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 })
export function line(points: T.Vector3[], color: T.ColorRepresentation, opacity = 1) {
  return new T.Line(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  )
}
function ring(radius: number, tint: string, width = 0.014, opacity = 1) {
  return new T.Mesh(new T.TorusGeometry(radius, width, 6, 64), basic(tint, opacity))
}
export function halo(color: string, size: number, intensity: number) {
  const plane = new T.Mesh(
    new T.PlaneGeometry(size, size),
    new T.ShaderMaterial({
      uniforms: { tint: { value: new C(color) }, strength: { value: intensity } },
      vertexShader:
        'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*(modelViewMatrix*vec4(0.,0.,0.,1.)+vec4(position.xy,0.,0.));}',
      fragmentShader:
        'uniform vec3 tint; uniform float strength; varying vec2 vUv; void main(){float fade=max(0.,1.-2.*length(vUv-0.5));gl_FragColor=vec4(tint,strength*fade*fade*fade);}',
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    }),
  )
  plane.renderOrder = 2
  return plane
}
type Item = { p: T.Vector3; s: T.Vector3; c: T.Color; q?: T.Quaternion }
function batch(geometry: T.BufferGeometry, items: Item[], material: T.Material) {
  const mesh = new T.InstancedMesh(geometry, material, items.length)
  items.forEach(({ p, s, c, q }, i) => {
    mesh.setMatrixAt(i, new T.Matrix4().compose(p, q ?? new T.Quaternion(), s))
    mesh.setColorAt(i, c)
  })
  return mesh
}
export function makeSymbol(n: Node) {
  const root = new T.Group()
  root.position.set(n.x, n.y, n.z)
  const random = rng(hash(n.id))
  const color = new C(n.color)
  const boxes: Item[] = [],
    balls: Item[] = []
  const segments: T.Vector3[] = []
  const glows: T.Vector3[] = []
  const symbol = new T.Group()
  root.add(symbol)
  const add = (mesh: T.Object3D, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z)
    symbol.add(mesh)
    return mesh
  }
  const ball = (p: T.Vector3, r = 0.06, col = color) => {
    balls.push({ p, s: new V(r, r, r), c: col.clone().lerp(new C(0xffffff), random() * 0.42 + 0.28) })
    glows.push(p)
  }
  const box = (p: T.Vector3, s: T.Vector3, c: T.Color, q?: T.Quaternion) => boxes.push({ p, s, c, q })
  function neurons(x: number, width: number, height: number, counts: number[]) {
    let prev: T.Vector3[] = []
    for (const [i, count] of counts.entries()) {
      const layer: T.Vector3[] = []
      for (let j = 0; j < count; j++) {
        const p = new V(
          x + width * (i / (counts.length - 1) - 0.5),
          height * (0.5 - j / (count - 1)) * (i === 1 ? 1 : 0.74),
          0.1 * Math.sin(i * 0.5 + j * 0.63),
        )
        ball(p, count >= 9 ? 0.049 : 0.061)
        layer.push(p)
        prev.forEach((a) => {
          if (random() > 0.09) segments.push(a, p)
        })
      }
      prev = layer
    }
  }
  function slab(
    x: number,
    h: number,
    w: number,
    rows: number,
    cols: number,
    tilt = -0.87,
    tint = color,
    z = 0,
  ) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(0.17, tilt, 0.0, 'YXZ'))
    const project = (u: number, v: number) => new V(u, v, 0).applyQuaternion(q).add(new V(x, 0, z))
    const dx = w / cols,
      dy = h / rows
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const brightness = random()
        const c = tint
          .clone()
          .multiplyScalar(0.13 + 0.83 * brightness ** 2)
          .lerp(new C(0xffffff), Math.max(0, brightness - 0.85) * 1.7)
        box(
          project((j + 0.5) * dx - w / 2, (i + 0.5) * dy - h / 2),
          new V(0.87 * dx, 0.85 * dy, 0.041),
          c,
          q,
        )
      }
    const hw = w * 0.512,
      hh = h * 0.511
    add(
      line(
        [project(-hw, -hh), project(hw, -hh), project(hw, hh), project(-hw, hh), project(-hw, -hh)],
        tint,
        0.75,
      ),
    )
  }
  function wave(x: number, w: number, h: number, cols: number) {
    for (let i = 0; i < cols; i++) {
      const t = i / (cols - 1)
      const amp =
        (0.1 + 0.9 * Math.sin(Math.PI * t) ** 0.85) *
        (0.29 + 0.71 * random()) *
        (0.8 + 0.24 * Math.sin(i * 0.67))
      box(
        new V(x + w * (t - 0.5), 0, 0.1 * Math.sin(i * 0.2)),
        new V((0.67 * w) / cols, 0.04 + amp * h, 0.055),
        color.clone().lerp(new C(0xecffff), amp * 0.69),
      )
    }
  }
  const arc = (a: T.Vector3, b: T.Vector3, c: T.Vector3) =>
    add(line(new T.QuadraticBezierCurve3(a, b, c).getPoints(25), color, 0.48))
  const deck = (r: number, y: number, hue: string) => {
    const plate = add(new T.Mesh(new T.CylinderGeometry(r, r, 0.055, 60), basic(hue, 0.19)), 0, y, 0)
    const edge = add(ring(r, hue), 0, y, 0)
    edge.rotation.x = Math.PI / 2
    return plate
  }
  switch (n.id) {
    case 'mic':
      if (n.name === 'Text input')
        for (let i = 0; i < 4; i++)
          box(new V(-0.04, 0.36 - i * 0.238, 0), new V(1.06 - 0.25 * (i % 3), 0.105, 0.08), color)
      else wave(0, 1.46, 1.57, 29)
      break
    case 'speaker':
      wave(0, 1.48, 1.44, 27)
      break
    case 'vad':
      neurons(0, 1.17, 1.41, [5, 8, 5])
      arc(new V(-0.56, 0.51), new V(-0.27, 1.32), new V(0, 0.65))
      break
    case 'turn':
      slab(-0.23, 1.16, 1.05, 9, 8)
      neurons(0.36, 0.48, 0.93, [5, 4, 2])
      break
    case 'asr':
      for (let i = 0; i < 3; i++)
        slab(
          (i - 1) * 0.39,
          1.7 - i * 0.12,
          1.07,
          13,
          7,
          -0.91,
          color.clone().lerp(new C('#697dff'), i * 0.26),
          -0.1 * i,
        )
      break
    case 'intent': {
      const gem = add(
        new T.Mesh(
          new T.OctahedronGeometry(0.5),
          new T.MeshStandardMaterial({
            color: n.color,
            emissive: n.color,
            emissiveIntensity: 0.18,
            flatShading: true,
            roughness: 0.44,
            metalness: 0.3,
          }),
        ),
      )
      gem.rotation.set(0.25, 0.65, 0.05)
      const edges = add(
        new T.LineSegments(
          new T.EdgesGeometry(new T.OctahedronGeometry(0.51)),
          new T.LineBasicMaterial({ color: '#c2ccff' }),
        ),
      )
      edges.rotation.copy(gem.rotation)
      for (let i = 0; i < 3; i++) {
        const p = new V(0.64, (i - 1) * 0.5, 0)
        ball(p, 0.055)
        segments.push(new V(0.26, 0, 0), p)
      }
      break
    }
    case 'llm': {
      for (let i = 0; i < 3; i++)
        slab(-0.89 + i * 0.285, 2.19, 1.24, 16, 8, -0.94, new C('#9080ff').lerp(color, i * 0.48), -0.09 * i)
      for (let i = 0; i < 7; i++)
        arc(
          new V(-1.07 + i * 0.058, 1.09, -0.38),
          new V(-0.55, 1.55 + random() * 0.38, 0),
          new V(-0.12 + i * 0.05, 1.05, 0.3),
        )
      neurons(0.56, 0.99, 2.37, [9, 14, 9])
      for (let j = 0; j < 45; j++)
        segments.push(
          new V(-0.48, random() * 2 - 1, -0.1),
          new V(0.068, (Math.floor(random() * 9) - 4) * 0.219, 0),
        )
      break
    }
    case 'vision':
      slab(-0.39, 1.27, 1.13, 9, 9, -0.8, new C('#62bfff'))
      slab(0.04, 1.29, 1.14, 10, 9)
      slab(0.46, 1.19, 1, 9, 8, -0.87, new C('#9d86f4'))
      break
    case 'yunet':
      for (let i = 0; i < 3; i++)
        slab(
          (i - 1) * 0.437,
          1.19 - i * 0.19,
          1.16 - i * 0.16,
          10 - i * 2,
          9 - i * 2,
          -0.88,
          color.clone().lerp(new C('#91a0ff'), i * 0.25),
        )
      break
    case 'autonomy': {
      const eye = add(ring(0.515, n.color, 0.015))
      eye.scale.y = 0.78
      const orbit = add(ring(0.316, n.color, 0.014, 0.7))
      orbit.scale.y = 0.78
      ball(new V(0.048, 0.024, 0.09), 0.135)
      for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const x = Math.cos(a),
          y = Math.sin(a) * 0.78
        segments.push(new V(x * 0.4, y * 0.4, 0), new V(x * 0.69, y * 0.69, 0))
        ball(new V(x * 0.55, y * 0.55, 0), 0.035)
      }
      symbol.rotation.set(0.1, -0.3, 0.21)
      break
    }
    case 'tts':
      neurons(-0.24, 1, 1.38, [6, 9, 5])
      wave(0.545, 0.54, 1.18, 11)
      break
    case 'memory':
      for (const y of [-0.3, 0, 0.3]) {
        deck(0.49, y, n.color)
        for (let i = 0; i < 5; i++) ball(new V(0.49 * Math.sin(i), y, 0.49 * Math.cos(i)), 0.029)
      }
      symbol.rotation.x = 0.35
      break
    case 'camera': {
      const body = add(
        new T.Mesh(
          new T.BoxGeometry(1.27, 0.87, 0.44),
          new T.MeshStandardMaterial({ color: '#21516b', roughness: 0.34, metalness: 0.4 }),
        ),
      )
      body.add(
        new T.LineSegments(
          new T.EdgesGeometry(new T.BoxGeometry(1.28, 0.88, 0.45)),
          new T.LineBasicMaterial({ color: n.color }),
        ),
      )
      const lens = add(
        new T.Mesh(new T.CylinderGeometry(0.36, 0.39, 0.36, 50), basic('#123047')),
        0,
        0,
        0.39,
      )
      lens.rotation.x = Math.PI / 2
      for (const [r, z] of [
        [0.382, 0.28],
        [0.367, 0.45],
        [0.362, 0.57],
        [0.246, 0.59],
      ])
        add(ring(r, n.color, 0.012), 0, 0, z)
      add(
        new T.Mesh(
          new T.SphereGeometry(0.218, 32, 16),
          new T.MeshPhongMaterial({ color: '#277c9e', shininess: 120, specular: '#cffaff' }),
        ),
        0,
        0,
        0.535,
      )
      ball(new V(-0.465, 0.287, 0.238), 0.054)
      symbol.rotation.set(0.22, 0.46, 0)
      break
    }
    case 'motion':
      deck(0.64, -0.412, n.color)
      deck(0.46, 0.441, n.color)
      for (let i = 0; i < 6; i++) {
        const point = (angle: number, y: number, r: number) =>
          new V(Math.cos(angle) * r, y, Math.sin(angle) * r)
        const a = point((tau * i) / 6, -0.412, 0.61),
          b = point((tau * (i + (i % 2 === 0 ? 0.81 : -0.81))) / 6, 0.44, 0.46)
        ball(a, 0.068)
        ball(b, 0.061)
        const rod = add(
          new T.Mesh(new T.CylinderGeometry(0.019, 0.019, a.distanceTo(b), 8), basic('#ffc58c')),
        )
        rod.position.lerpVectors(a, b, 0.5)
        rod.quaternion.setFromUnitVectors(new V(0, 1, 0), b.clone().sub(a).normalize())
      }
      symbol.rotation.set(0.38, 0.21, -0.09)
      break
    case 'robot':
      for (const r of [0.88, 1, 1.24]) {
        const disk = add(ring(r, n.color, 0.009, r === 1 ? 0.76 : 0.33), 0, -1.46, 0)
        disk.rotation.x = Math.PI * 0.426
      }
      break
  }
  if (segments.length)
    add(
      new T.LineSegments(
        new T.BufferGeometry().setFromPoints(segments),
        new T.LineBasicMaterial({ color, transparent: true, opacity: 0.42, depthWrite: false }),
      ),
    )
  if (boxes.length) add(batch(new T.BoxGeometry(), boxes, new T.MeshBasicMaterial()))
  if (balls.length) add(batch(new T.SphereGeometry(1, 10, 8), balls, new T.MeshBasicMaterial()))
  if (glows.length) {
    const sparks = new T.Points(
      new T.BufferGeometry().setFromPoints(glows),
      new T.ShaderMaterial({
        uniforms: { color: { value: color }, pointSize: { value: 22 } },
        vertexShader:
          'uniform float pointSize; void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=pointSize;}',
        fragmentShader:
          'uniform vec3 color;void main(){float r=max(0.,1.-2.*length(gl_PointCoord-.5));gl_FragColor=vec4(color,.69*r*r*r);}',
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    add(sparks)
  }
  const aura = halo(n.color, n.height * 2.0, 0.15)
  root.add(aura)
  const hit = new T.Mesh(
    new T.BoxGeometry(n.id === 'llm' ? 2.45 : n.id === 'robot' ? 2.32 : 1.65, n.height + 0.18, 1.1),
    basic(n.color, 0),
  )
  hit.userData.node = n.id
  root.add(hit)
  const materials = new Map<T.Material, number>()
  symbol.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points)
      materials.set(obj.material, obj.material.opacity)
  })
  function update(active: boolean, hovered: boolean, dim: boolean, px: number) {
    const alpha = dim ? 0.42 : 1
    for (const [m, v] of materials) {
      if (m instanceof T.ShaderMaterial) {
        m.uniforms.pointSize.value = Math.max(8, px * 0.52)
      } else {
        m.opacity = v * alpha
        m.transparent = m.opacity < 1
      }
    }
    aura.material.uniforms.strength.value = hovered ? 0.57 : active ? 0.38 : dim ? 0.035 : 0.105
    symbol.scale.setScalar(hovered ? 1.055 : 1)
  }
  return { root, hit, update }
}
export type Symbols = Map<NodeId, ReturnType<typeof makeSymbol>>
