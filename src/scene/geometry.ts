import * as THREE from 'three'
import { colorOf, isGemma } from '../data/bolt'
import { rng, hash, visibleTensors } from '../engine/math'
import { makeGuide } from './guide'
import type { Comparison } from '../data/transformations'
import type { ExecutionTrace, ModelGraph, Visual, Tensor } from '../types'

const V = THREE.Vector3,
  C = THREE.Color
type Vec = THREE.Vector3
export type Cell = { stage: number; row: number; col: number; tensor: number; value: number; point: Vec }
export type Coordinate = Pick<Cell, 'stage' | 'tensor' | 'row' | 'col'>
type Marker = { point: Vec; size: Vec; color: THREE.Color; cell: Cell }
type Particle = {
  curve: THREE.CubicBezierCurve3
  offset: number
  speed: number
  color: THREE.Color
  stage: number
}
export type Anchor = { base: Vec; top: Vec; center: Vec; height: number }
const rgb = (a: string, b: string, t: number) => new C(a).lerp(new C(b), t)
const pointsMaterial = (glow = false) =>
  new THREE.ShaderMaterial({
    uniforms: { pixel: { value: 1 } },
    vertexShader: `
    attribute float radius;
    attribute vec3 color;
    uniform float pixel;
    varying vec3 tint;
    void main() {
      tint=color; gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
      gl_PointSize=clamp(radius*pixel, 1., 500.);
    }
  `,
    fragmentShader: `
    varying vec3 tint;
    void main() {
      float r=length(gl_PointCoord-.5)*2.;
      if(r>1.)discard;
      float a=${glow ? 'pow(1.-r, 2.8)' : 'smoothstep(1.,0.,r)+.3*(1.-smoothstep(.2,.45,r))'};
      gl_FragColor=vec4(tint, a);
    }
  `,
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
  })
export function makeNetwork(graph: ModelGraph, trace: ExecutionTrace, token = 0, lesson?: Comparison) {
  const group = new THREE.Group()
  const boxes: Marker[] = [],
    spheres: Marker[] = [],
    glows: number[] = [],
    glowColor: number[] = [],
    glowSize: number[] = []
  const particles: Particle[] = [],
    anchors: Anchor[] = []
  const batches = new Map<number, { positions: number[]; colors: number[] }>()
  const pickables: THREE.InstancedMesh[] = []
  const streamAnchors: Vec[] = []
  const rand = rng(hash(graph.id))
  const count = graph.stages.length
  const ports = graph.stages.map(() => ({ incoming: [] as Vec[], outgoing: [] as Vec[] }))
  const gap = 13.5 / (count - 1)
  const at = (i: number) => (i - (count - 1) / 2) * gap
  const color = (i: number) => colorOf(graph, i)
  const isDecoder = isGemma(graph.id)
  const inputs = trace.tokens
  const tokenRows = Math.min(7, inputs.length)
  function glow(point: Vec, col: THREE.Color, size: number, intensity: number) {
    glows.push(...point.toArray())
    glowColor.push(...col.clone().multiplyScalar(intensity).toArray())
    glowSize.push(size)
  }
  function line(a: Vec, b: Vec, c: THREE.Color, d: THREE.Color, alpha: number) {
    let batch = batches.get(alpha)
    if (!batch) {
      batch = { positions: [], colors: [] }
      batches.set(alpha, batch)
    }
    batch.positions.push(a.x, a.y, a.z, b.x, b.y, b.z)
    batch.colors.push(c.r, c.g, c.b, d.r, d.g, d.b)
  }
  function strand(
    a: Vec,
    b: Vec,
    col1: string,
    col2: string,
    opacity: number,
    stage: number,
    arc = 0,
    depth = 0,
    flow = 0,
  ) {
    const dx = (b.x - a.x) * 0.45
    const curve = new THREE.CubicBezierCurve3(
      a,
      new V(a.x + dx, a.y + arc, a.z + depth),
      new V(b.x - dx, b.y + arc, b.z + depth),
      b,
    )
    const segments = arc !== 0 ? 24 : 12
    let prev = a,
      prevColor = new C(col1)
    for (let j = 1; j <= segments; j++) {
      const p = curve.getPoint(j / segments),
        c = rgb(col1, col2, j / segments)
      line(prev, p, prevColor, c, opacity)
      prev = p
      prevColor = c
    }
    for (let j = 0; j < flow; j++)
      particles.push({
        curve,
        color: rgb(col1, col2, 0.5),
        offset: rand(),
        speed: 0.18 + rand() * 0.42,
        stage,
      })
  }
  function cell(
    stage: number,
    point: Vec,
    col: THREE.Color,
    size: Vec,
    t: Tensor,
    r: number,
    c: number,
    round = false,
    tensor = 0,
  ) {
    const row = r % t.values.length,
      cl = c % t.values[row].length
    const mark = {
      point,
      size,
      color: col,
      cell: { stage, row, col: cl, tensor, value: t.values[row][cl], point },
    }
    if (round) spheres.push(mark)
    else boxes.push(mark)
  }
  // Each panel is a slab of separate, pickable tensor samples.
  function slab(
    i: number,
    x: number,
    h: number,
    w: number,
    rows: number,
    cols: number,
    shade: string,
    t: Tensor,
    tIndex = 0,
    z = 0,
    y = 0,
    dim = 1,
  ) {
    const nr = t.values.length,
      nc = t.values[0].length
    const spatial = !graph.prompt && nr > 1 && nc > 1
    const byToken = !!graph.prompt && nr === inputs.length
    const band = Math.max(1, Math.round(rows / nr))
    // Keep at least one row for each piece, including visual prefixes and
    // tokens outside the seven labels currently visible in the scene.
    if (byToken) {
      rows = nr * band
      if (t.label === 'Attention weights') cols = Math.min(32, nc)
    }
    if (spatial) {
      rows = Math.min(16, nr)
      cols = Math.min(16, nc)
      // Square image tensors retain their spatial layout, including after pooling.
      if (nr === nc) w = h
    }
    const dy = h / rows,
      dz = w / cols,
      col = new C(shade)
    const absMax = Math.max(...t.values.map((v) => Math.max(...v.map(Math.abs))), 1e-6)
    const sz = new V(Math.min(0.067, dy * 0.34), dy * 0.8, dz * 0.81)
    const slabPorts: Vec[] = []
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pos = new V(x, y + h / 2 - (r + 0.5) * dy, z - w / 2 + (c + 0.5) * dz)
        slabPorts.push(pos)
        const index = (r * cols + c) % (nr * nc)
        // Keep every token in a contiguous band, even for a short prompt.
        const ri = byToken
          ? Math.floor(r / band)
          : spatial
            ? Math.floor(((r + 0.5) * nr) / rows)
            : Math.floor(index / nc)
        const ci = byToken
          ? Math.floor(((r % band) * cols + c) * Math.max(1, nc / (band * cols))) % nc
          : spatial
            ? Math.floor(((c + 0.5) * nc) / cols)
            : index % nc
        const v = t.values[ri][ci] / absMax
        const strength = (0.18 + 0.66 * Math.sqrt(Math.abs(v)) + 0.12 * rand()) * dim
        const tint = new C(shade)
          .multiplyScalar(strength ** 1.55)
          .lerp(new C('#ffffff'), Math.max(0, strength - 0.76) * 1.8)
        if (v < 0) tint.lerp(new C('#161e41'), 0.33)
        cell(i, pos, tint, sz, t, ri, ci, false, tIndex)
      }
    }
    const port = ports[i]
    if (!port.incoming.length || port.incoming[0].x > x) port.incoming = slabPorts
    if (!port.outgoing.length || port.outgoing[0].x < x) port.outgoing = slabPorts
    const corner = (r: number, c: number, dx = 0) => new V(x + dx, y + h * r * 0.512, z + w * c * 0.516)
    for (const side of [-1, 1]) {
      line(corner(-1, side), corner(1, side), col, col, 0.5)
      line(corner(side, -1), corner(side, 1), col, col, 0.5)
      line(corner(-1, side, 0.12), corner(1, side, 0.12), col, col, 0.2)
      line(corner(side, -1, 0.12), corner(side, 1, 0.12), col, col, 0.2)
      for (const edge of [-1, 1]) line(corner(side, edge), corner(side, edge, 0.12), col, col, 0.5)
    }
    glow(new V(x, y, z), col, Math.max(h, w) * 1.7, 0.19 * dim)
  }
  const heights: Partial<Record<Visual, number>> = {
    tokens: 2.95,
    attention: 3.78,
    dense: 4.14,
    projection: 3.15,
    output: 2.55,
    filter: 3.15,
  }
  const maxT = Math.max(0, inputs.length - tokenRows)
  const tokenStart = Math.min(maxT, Math.max(0, token - Math.floor(tokenRows / 2)))
  const positions = (n: number, h: number, j: number) => (n < 2 ? 0 : h * (0.5 - j / (n - 1)))
  graph.stages.forEach(({ visual }, i) => {
    const x = at(i),
      h = heights[visual] ?? 3.32
    const data = trace.stages[i],
      t = data.tensors[0],
      shade = color(i),
      col = new C(shade)
    const center = new V(x, 0, 0)
    anchors.push({ center, height: h, base: new V(x, -h / 2 - 0.38, 0), top: new V(x, h / 2 + 0.23, 0) })
    const port = ports[i]
    if (visual === 'tokens') {
      port.incoming = port.outgoing = streamAnchors
      for (let j = 0; j < tokenRows; j++) {
        const p = new V(x + 0.29, positions(tokenRows, Math.min(3.15, (tokenRows - 1) * 0.685), j), 0)
        streamAnchors.push(p)
        const source = tokenStart + j < (trace.visualTokens ?? 0) ? 1 : 0
        cell(i, p, col, new V(0.11, 0.11, 0.11), data.tensors[source], tokenStart + j, 0, true, source)
        glow(p, col, 0.65, 0.75)
      }
    } else if (lesson && graph.id === 'kokoro' && visual === 'matrix') {
      slab(i, x - 0.34, h, 1.8, 16, 10, shade, data.tensors[7], 7)
      slab(i, x + 0.34, h, 1.8, 16, 10, shade, t)
    } else if (visual === 'matrix') {
      slab(i, x, h, 2.23, 16, 10, shade, t)
    } else if (visual === 'attention' || visual === 'filter') {
      // Learn exposes the input, weights and result of attention. Inspect
      // keeps the separate query, key and value grids for cell-level work.
      const sheets =
        visual === 'filter'
          ? data.tensors.slice(0, 4).map((_, n) => n)
          : graph.id === 'smart-turn'
            ? [0, 1, 2, 3]
            : lesson && t.label === 'Attention weights'
              ? [5, 0, data.tensors.length > 6 ? 6 : 4]
              : data.tensors.length >= 4
                ? [1, 2, 3]
                : [0, 0, 0]
      const k = sheets.length
      for (let j = k - 1; j >= 0; j--) {
        const xj = x + (j - (k - 1) / 2) * 0.42
        const idx = sheets[j]
        const cm = col
          .clone()
          .lerp(new C('#6744ff'), j * 0.14)
          .getStyle()
        slab(i, xj, h, 1.84, 16, 9, cm, data.tensors[idx], idx, 0, 0, 1 - j * 0.12)
      }
      if (visual === 'attention') {
        for (let j = 0; j < 9; j++) {
          const z = (j - 4) * 0.16,
            val = t.values[j % t.values.length][0]
          strand(
            new V(x - 0.42, h * 0.51, z),
            new V(x + 0.42, h * 0.51, z),
            shade,
            '#ad8bff',
            0.35,
            i,
            0.25 + 0.44 * rand() + 0.08 * Math.abs(val),
            0,
            1,
          )
        }
      }
    } else if (visual === 'dense' || visual === 'memory') {
      const dense = visual === 'dense'
      const layers = dense ? [8, 15, 8] : [8]
      const prev: Vec[] = []
      layers.forEach((num, k) => {
        const current: Vec[] = []
        for (let j = 0; j < num; j++) {
          const y = positions(num, dense && k !== 1 ? h * 0.68 : h * 0.94, j)
          const p = new V(x + (k - (layers.length - 1) / 2) * 0.84, y, 0)
          const size = (dense ? 0.152 : 0.2) * (k === 1 ? 0.88 : 1)
          const lastBlock =
            graph.id === 'vision' && lesson?.before.stage === i && lesson.before.tensor === 3
          const tIndex = (isDecoder || graph.id === 'vision') && dense ? [1, 0, lastBlock ? 3 : 2][k] : 0
          const source = data.tensors[tIndex]
          const index = Math.floor(((j + 0.5) * source.values[0].length) / num)
          const r =
            graph.id === 'silero' ? source.values.length - 1 : Math.min(token, source.values.length - 1)
          const c = index % source.values[0].length
          const intensity = Math.min(1, Math.abs(source.values[r][c]))
          const tint = col.clone().lerp(new C('#ffffff'), 0.25 + 0.38 * intensity)
          cell(i, p, tint, new V(size, size, size), source, r, c, true, tIndex)
          glow(p, col, size * 4.6, 0.48 + intensity * 0.4)
          current.push(p)
          prev.forEach((a) => {
            const on = rand() < 0.24
            line(a, p, col, tint, on ? 0.32 : 0.13)
            if (on && rand() < 0.37) strand(a, p, shade, shade, 0.2, i, 0, 0, 1)
          })
        }
        if (k === 0) port.incoming = current
        if (k === layers.length - 1) port.outgoing = current
        prev.splice(0, prev.length, ...current)
      })
      if (visual === 'memory') strand(prev[0], prev[prev.length - 1], shade, shade, 0.5, i, 0.1, 1.93, 4)
      if (lesson && graph.id === 'kokoro' && visual === 'memory') {
        const duration = data.tensors[1]
        const units = duration.values[0]
        units.forEach((length, j) => {
          const p = new V(x + 0.5, positions(units.length, h * 0.84, j), 0)
          const size = new V(0.11 * length, Math.min(0.096, (h * 0.6) / units.length), 0.08)
          cell(i, p, col, size, duration, 0, j, false, 1)
        })
      }
      glow(center, col, 5, 0.105)
    } else if (visual === 'output') {
      const tensors = visibleTensors(data),
        idx = data.choices ? tensors.length - 1 : 0
      const scores = tensors[idx],
        values = scores.values.flat(),
        max = Math.max(...values, 1e-8)
      const n = data.choices?.length ?? Math.min(7, values.length)
      // The small set of displayed candidates is derived from the full row
      // of logits at the last position. Make that row separately pickable.
      if (lesson && data.tensors[1]?.label === 'Logits') {
        const raw = data.tensors[1]
        const row = raw.values.at(-1)!
        const range = Math.max(...row.map(Math.abs), 1e-8)
        row.forEach((value, j) => {
          const length = Math.max(0.02, (0.29 * Math.abs(value)) / range)
          const p = new V(x - 0.93 + (Math.sign(value) * length) / 2, positions(row.length, h, j), 0)
          const size = new V(length, Math.min(0.09, (h * 0.72) / row.length), 0.06)
          cell(i, p, value < 0 ? new C('#ad99ff') : col, size, raw, raw.values.length - 1, j, false, 1)
        })
      }
      for (let j = 0; j < n; j++) {
        const y = positions(n, Math.min(n * 0.64, h), j),
          v = values[j]
        const size = 0.14 + 0.11 * Math.min(1, Math.abs(v) * 5)
        const p = new V(x - 0.24, y, 0)
        port.incoming.push(p)
        cell(
          i,
          p,
          col.clone().lerp(new C('#ffffce'), 0.5),
          new V(size, size, size),
          scores,
          Math.floor(j / scores.values[0].length),
          j,
          true,
          idx,
        )
        glow(p, col, 0.87, v === max ? 1 : 0.46)
        if (data.choices) {
          const len = Math.max(0.025, v / max) * 0.72
          cell(
            i,
            new V(x - 0.02 + len / 2, y, 0),
            col.clone().multiplyScalar(0.45 + (0.55 * v) / max),
            new V(len, 0.075, 0.075),
            scores,
            0,
            j,
            false,
            idx,
          )
          port.outgoing.push(new V(x - 0.02 + len, y, 0))
        } else port.outgoing.push(p)
      }
    } else if (visual === 'wave') {
      const values = t.values.flat(),
        count = Math.min(30, values.length)
      for (let n = 0; n < count; n++) {
        const idx = Math.floor((n * values.length) / count)
        const size = 0.16 + Math.min(1, Math.abs(values[idx])) * 2.7
        const pos = new V(x + ((n - (count - 1) / 2) * 1.6) / count, 0, 0)
        cell(i, pos, col, new V(1.14 / count, size, 0.06), t, Math.floor(idx / t.values[0].length), idx)
        port.incoming.push(pos)
        port.outgoing.push(pos)
      }
      glow(center, col, 4, 0.14)
    } else if (lesson && graph.id === 'cohere' && visual === 'projection') {
      // The rounded weights feed the acoustic projection for the decoder.
      for (const [j, idx] of [1, 0, 2].entries()) {
        slab(i, x + (j - 1) * 0.42, h, 1.8, 12, 8, shade, data.tensors[idx], idx)
      }
    } else if (visual === 'projection') {
      slab(i, x - 0.16, h, 2.05, 14, 9, shade, t)
      slab(
        i,
        x + 0.22,
        h * 0.77,
        1.55,
        11,
        7,
        shade,
        data.tensors[1] ?? t,
        data.tensors[1] ? 1 : 0,
        0,
        0.04,
        0.85,
      )
    } else {
      slab(i, x, h * 0.89, 2.55, 14, 14, shade, t)
    }
  })
  function portAt(list: Vec[], f: number) {
    return list[Math.min(list.length - 1, Math.max(0, Math.floor(f * list.length)))]
  }
  for (let i = 0; i < count - 1; i++) {
    const left = graph.stages[i].visual
    const from = ports[i].outgoing,
      to = ports[i + 1].incoming
    const rows = left === 'tokens' ? tokenRows : Math.min(20, Math.max(from.length, to.length))
    for (let j = 0; j < rows; j++) {
      for (let k = 0; k < (left === 'tokens' ? 7 : 2); k++) {
        const f = (j + rand()) / rows
        const a = portAt(from, f),
          b = portAt(
            to,
            left === 'tokens' ? (tokenStart + j + rand()) / inputs.length : f + 0.22 * (rand() - 0.5),
          )
        const highlight = left === 'tokens' && token === j + tokenStart
        strand(
          a,
          b,
          color(i),
          color(i + 1),
          highlight ? 0.64 : rand() < 0.26 ? 0.35 : 0.16,
          i,
          rand() * 0.23 - 0.115,
          0,
          rand() < 0.69 ? 1 : 0,
        )
      }
    }
  }
  if (isDecoder) {
    for (let k = 0; k < 3; k++) {
      strand(
        new V(at(1), -1.45, k * 0.16),
        new V(at(4), -1.34, k * 0.16),
        color(1),
        color(4),
        0.25,
        1,
        -1.07 - k * 0.08,
        0.6,
        3,
      )
    }
  }
  for (const [alpha, batch] of batches) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(batch.colors, 3))
    group.add(
      new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({
          transparent: true,
          depthWrite: false,
          vertexColors: true,
          opacity: alpha,
          blending: THREE.AdditiveBlending,
        }),
      ),
    )
  }
  function install(shape: THREE.BufferGeometry, markers: Marker[]) {
    if (!markers.length) {
      shape.dispose()
      return
    }
    const m = new THREE.InstancedMesh(shape, new THREE.MeshLambertMaterial(), markers.length)
    const trans = new THREE.Matrix4(),
      q = new THREE.Quaternion()
    markers.forEach((marker, j) => {
      m.setMatrixAt(j, trans.compose(marker.point, q, marker.size))
      m.setColorAt(j, marker.color)
    })
    m.userData.markers = markers
    group.add(m)
    pickables.push(m)
  }
  install(new THREE.BoxGeometry(), boxes)
  install(new THREE.SphereGeometry(0.5, 14, 10), spheres)
  const cloud = (points: number[], colors: number[], sizes: number[], glow: boolean) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('radius', new THREE.Float32BufferAttribute(sizes, 1))
    const sprite = new THREE.Points(geometry, pointsMaterial(glow))
    sprite.frustumCulled = false
    group.add(sprite)
    return sprite
  }
  const luminous = cloud(glows, glowColor, glowSize, true)
  const sparks = cloud(
    new Array(particles.length * 3).fill(0),
    particles.flatMap((p) => p.color.toArray()),
    particles.map(() => 0.055 + rand() * 0.064),
    false,
  )
  const sparkPosition = sparks.geometry.getAttribute('position')
  const halo = cloud([0, 0, 0], [0, 0, 0], [5], true)
  let glowStage = -1
  const point = new V()
  function tick(seconds: number, pixel: number, selected: number) {
    if (selected !== glowStage) {
      glowStage = selected
      halo.position.copy(anchors[selected].center)
      const c = new C(color(selected)).multiplyScalar(0.1)
      halo.geometry.attributes.color.setXYZ(0, c.r, c.g, c.b)
      halo.geometry.attributes.color.needsUpdate = true
    }
    halo.material.uniforms.pixel.value = pixel
    luminous.material.uniforms.pixel.value = pixel
    sparks.material.uniforms.pixel.value = pixel
    particles.forEach((p, j) => {
      const elapsed = (seconds * p.speed + p.offset) % 1
      p.curve.getPoint(elapsed, point)
      sparkPosition.setXYZ(j, point.x, point.y, point.z)
      sparks.geometry.attributes.radius.setX(j, p.stage === selected ? 0.121 : 0.077)
    })
    sparks.geometry.attributes.radius.needsUpdate = true
    sparkPosition.needsUpdate = true
  }
  const pick = (caster: THREE.Raycaster): Cell | undefined => {
    const hit = caster.intersectObjects(pickables, false)[0]
    if (hit?.instanceId !== undefined) return hit.object.userData.markers[hit.instanceId].cell
  }
  const outline = new THREE.Mesh(
    new THREE.SphereGeometry(0.145, 10, 8),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      depthTest: false,
      transparent: true,
      opacity: 0.86,
    }),
  )
  outline.visible = false
  outline.renderOrder = 10
  group.add(outline)
  // Keep a linked selection visible after the mouse leaves the plot. An
  // attention matrix entry refers to the query and key rows in the Q/K/V stack.
  const selectedCells = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xe1fff8, transparent: true, opacity: 0.86, depthTest: false }),
  )
  selectedCells.visible = false
  selectedCells.renderOrder = 8
  group.add(selectedCells)
  function select(index?: Coordinate) {
    selectedCells.visible = false
    if (!index) return
    const { stage, tensor, row, col } = index
    const attention = trace.stages[stage].tensors[0].label === 'Attention weights' && tensor === 0
    const kernel = trace.stages[stage].tensors[0].label === 'Filter response' && tensor === 0
    const selected = [...boxes, ...spheres].filter(({ cell: c }) => {
      if (kernel && c.stage === 0) return Math.abs(c.row - row) <= 1 && Math.abs(c.col - col) <= 1
      if (c.stage !== stage) return false
      if (attention && c.tensor === 1) return c.row === row
      if (attention && (c.tensor === 2 || c.tensor === 3)) return c.row === col
      return c.row === row && c.col === col && c.tensor === tensor
    })
    if (!selected.length) return
    const points: Vec[] = []
    const bounds: { point: Vec; size: Vec }[] = []
    if (attention) {
      for (const t of [1, 2, 3]) {
        const rowCells = selected.filter((m) => m.cell.tensor === t)
        if (!rowCells.length) continue
        const box = new THREE.Box3().setFromPoints(rowCells.map((m) => m.point))
        bounds.push({ point: box.getCenter(new V()), size: box.getSize(new V()).add(rowCells[0].size) })
      }
    }
    for (const { point, size } of bounds.length ? bounds : selected.slice(0, 150)) {
      const half = size.clone().multiplyScalar(0.525).addScalar(0.006)
      const corner = (n: number) =>
        new V(
          point.x + half.x * (n & 1 ? 1 : -1),
          point.y + half.y * (n & 2 ? 1 : -1),
          point.z + half.z * (n & 4 ? 1 : -1),
        )
      for (let i = 0; i < 8; i++)
        for (const bit of [1, 2, 4]) {
          if (!(i & bit)) points.push(corner(i), corner(i | bit))
        }
    }
    selectedCells.geometry.dispose()
    selectedCells.geometry = new THREE.BufferGeometry().setFromPoints(points)
    selectedCells.visible = true
  }
  const compare = makeGuide(group, [...boxes, ...spheres], trace, token)
  return { group, tick, pick, outline, anchors, streamAnchors, tokenStart, select, compare }
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose()
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
      else obj.material.dispose()
    }
  })
}
