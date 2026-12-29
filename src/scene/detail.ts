import * as THREE from 'three'
import type { Tensor } from '../types'
import { disposeTree } from './geometry'
import type { Cell, Coordinate } from './geometry'

export type Slice = { row: number; col: number; rows: number; cols: number }
export type Sheet = { stage: number; idx: number; data: Tensor; slice: Slice }
function texture(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * 144)
  canvas.height = Math.ceil(height * 144)
  const ctx = canvas.getContext('2d')!
  ctx.scale(canvas.width / width, canvas.height / height)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return { ctx, map }
}
const numberLabel = (v: number) => {
  if (Number.isInteger(v) && Math.abs(v) < 1e6) return String(v)
  if (Math.abs(v) > 999 || Math.abs(v) < 0.001) return v.toExponential(1)
  return v.toFixed(3)
}

// A slice uses a single texture atlas for the numbers. Each face has its own
// z coordinate, so measured magnitudes remain visible when the board rotates.
export function makeSheet({ data, idx, stage, slice }: Sheet) {
  const group = new THREE.Group()
  const { row, col } = slice
  const nr = Math.min(slice.rows, data.values.length - row),
    nc = Math.min(slice.cols, data.values[0].length - col)
  const dx = Math.min(3.35, 11 / nc),
    dy = Math.min(1.15, 4.12 / nr)
  const width = dx * nc,
    height = dy * nr,
    x0 = -width / 2,
    y0 = height / 2 - 0.17
  const base = texture(width + 1.36, height + 1.05)
  const ctx = base.ctx
  ctx.fillStyle = '#111c2b'
  ctx.fillRect(0, 0, width + 1.36, height + 1.05)
  ctx.lineWidth = 0.025
  ctx.strokeStyle = '#374862'
  ctx.strokeRect(0.01, 0.01, width + 1.34, height + 1.03)
  ctx.font = slice.cols === 4 ? '600 .32px monospace' : '500 .204px monospace'
  ctx.fillStyle = '#aabbd1'
  for (let r = 0; r < nr; r++) ctx.fillText(String(row + r), 0.33, 0.695 + (r + 0.5) * dy)
  for (let c = 0; c < nc; c++) ctx.fillText(String(col + c), 0.68 + (c + 0.5) * dx, 0.29)
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(width + 1.36, height + 1.05, 0.1),
    new THREE.MeshBasicMaterial({ map: base.map }),
  )
  plate.position.z = -0.051
  group.add(plate)
  const faces = texture(width, height),
    paint = faces.ctx
  const max = Math.max(1e-10, ...data.values.map((x) => Math.max(...x.map(Math.abs))))
  const points: number[] = [],
    uv: number[] = [],
    triangles: number[] = [],
    cells: Cell[] = []
  const cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), nr * nc)
  const transform = new THREE.Matrix4()
  const rotation = new THREE.Quaternion()
  const sx = dx - 0.074,
    sy = dy - 0.074
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const v = data.values[row + r][col + c]
      const magnitude = Math.sqrt(Math.abs(v) / max)
      const tx = c * dx,
        ty = r * dy
      const z = 0.06 + 0.48 * magnitude
      const x = x0 + tx + dx / 2,
        y = y0 - ty - dy / 2
      const i = r * nc + c
      const hue = new THREE.Color(v < 0 ? '#af91fe' : '#56e8c9')
      const faceColor = new THREE.Color('#202e44').lerp(hue, magnitude ** 1.6 * 0.85)
      cubes.setColorAt(i, faceColor.clone().multiplyScalar(0.35))
      cubes.setMatrixAt(
        i,
        transform.compose(new THREE.Vector3(x, y, z / 2 - 0.002), rotation, new THREE.Vector3(sx, sy, z)),
      )
      paint.fillStyle = faceColor.getStyle()
      paint.fillRect(tx, ty, dx, dy)
      const label = numberLabel(v)
      paint.fillStyle = magnitude > 0.49 ? (v < 0 ? '#100b24' : '#061e1d') : '#f0f5ff'
      paint.font =
        '600 ' +
        Math.min(slice.cols === 4 ? 0.442 : 0.295, dx / (Math.max(5, label.length) * 0.73)) +
        'px monospace'
      paint.fillText(label, tx + dx / 2, ty + dy / 2)
      const left = x - sx / 2,
        right = x + sx / 2,
        top = y + sy / 2,
        bottom = y - sy / 2
      points.push(left, top, z, left, bottom, z, right, bottom, z, right, top, z)
      const u1 = (c + 0.025) / nc,
        u2 = (c + 0.975) / nc,
        v1 = 1 - (r + 0.025) / nr,
        v2 = 1 - (r + 0.975) / nr
      uv.push(u1, v1, u1, v2, u2, v2, u2, v1)
      const offset = 4 * i
      triangles.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3)
      cells.push({
        stage,
        row: row + r,
        col: col + c,
        tensor: idx,
        value: v,
        point: new THREE.Vector3(x, y, z),
      })
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(triangles)
  const front = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: faces.map }))
  const edge = new THREE.EdgesGeometry(new THREE.PlaneGeometry(sx + 0.022, sy + 0.022))
  const outline = new THREE.LineSegments(
    edge,
    new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }),
  )
  outline.visible = false
  outline.renderOrder = 10
  const selected = outline.clone()
  selected.material = outline.material.clone()
  selected.material.color.set('#ffe292')
  selected.visible = false
  group.add(cubes, front, outline, selected)
  function select(c?: Coordinate) {
    selected.visible = false
    if (!c || c.stage !== stage || c.tensor !== idx) return
    const target = cells.find((t) => t.row === c.row && t.col === c.col)
    if (target) {
      selected.position.copy(target.point)
      selected.visible = true
    }
  }
  function pick(caster: THREE.Raycaster): Cell | undefined {
    const hit = caster.intersectObjects<THREE.Object3D>([front, cubes, plate], false)[0]
    if (!hit) return
    if (hit.instanceId !== undefined) return cells[hit.instanceId]
    if (hit.object === front && hit.faceIndex != null) return cells[Math.floor(hit.faceIndex / 2)]
    const c = Math.floor((hit.point.x - x0) / dx),
      r = Math.floor((y0 - hit.point.y) / dy)
    if (r >= 0 && r < nr && c >= 0 && c < nc) return cells[r * nc + c]
  }
  function dispose() {
    disposeTree(group)
    base.map.dispose()
    faces.map.dispose()
  }
  return { group, pick, outline, dispose, select }
}
