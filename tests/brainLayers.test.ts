import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, PerspectiveCamera, Ray, Vector3 } from 'three'
import { activity, atlas } from '../src/pipeline/atlas'
import { connections, initial } from '../src/pipeline/graph'
import { makeTour, scenarios } from '../src/pipeline/tour'
import { layout } from '../src/brain/layout'
import { layers } from '../src/brain/layers'
import { connect } from '../src/brain/routes'
import { wispResponse } from '../src/brain/wisps'
import { speakerResponse } from '../src/brain/speech'
import { demoPlayback, demoSignal } from '../src/engine/math'

test('scripted vibration follows the playback chart through interruptions and ignores synthesis', () => {
  const sample = speakerResponse({ value: 0 })
  const scan = makeTour(scenarios[0], initial)
  const playback = scan.find((s) => s.node === 'speaker')!
  assert.equal(playback.activity, 'rest')
  for (const step of scan) {
    if (step !== playback) assert.equal(sample(step, 0, 0.5), 0, step.label)
  }
  for (const gain of [0, 6]) {
    const levels = demoPlayback(playback.reply, gain)
    assert.equal(sample(playback, gain, 0.5), levels[48])
    assert.equal(sample(playback, gain, 1.5), levels[48])
    assert.equal(sample(playback, gain, 0), 0)
    assert.ok(levels[48] > 0)
  }
  const interrupt = scenarios.find((s) => s.id === 'interrupt')!
  const tour = makeTour(interrupt, { ...initial, interrupt: true })
  const overlap = tour.find((s) => s.node === 'mic' && s.active.includes('speaker'))!
  assert.ok(sample(overlap, 0, 0.5) > 0)
  assert.equal(
    sample(
      tour.find((s) => s.label === 'Cancel')!,
      0,
      0.5,
    ),
    0,
  )
  const finish = makeTour(interrupt, { ...initial, interrupt: false })
  assert.ok(
    sample(
      finish.find((s) => s.label === 'Finish speaking')!,
      0,
      0.5,
    ) > 0,
  )
})

test('Reasoning occupies the core, inside Memory and the four outer regions', () => {
  const { positions, centers, radius } = layout()
  assert.equal(centers.get('understanding')!.length(), 0)
  assert.equal(centers.size, 6)
  assert.equal(positions.size, 15)
  for (const { id, members } of atlas) {
    const center = centers.get(id)!
    for (const node of members) {
      const p = positions.get(node)!
      const orbit = p.length() / radius
      if (id === 'understanding') assert.ok(orbit < 0.29, node)
      else if (id === 'memory') assert.ok(orbit > 0.34 && orbit < 0.5)
      else assert.ok(orbit > 0.5 && orbit < 1, node)
      assert.ok(p.distanceTo(center) / radius < 0.3, node + ' is near its region')
    }
  }
})

test('the four sections clear Memory when active and the moving rim when lifted', () => {
  const plan = layout()
  const time = { value: 0 }
  const model = layers(plan, time, { value: 1 })
  const camera = new PerspectiveCamera(35, 1.4, 0.05, 108)
  const shell = model.root.getObjectByName('outer-arcs')!
  const arcs: Mesh[] = []
  shell.traverse((object) => {
    if (object instanceof Mesh) arcs.push(object)
  })
  assert.equal(arcs.length, 3)
  const p = new Vector3()
  const memory = model.root.getObjectByName('memory') as Mesh
  memory.geometry.computeBoundingSphere()
  const ring = memory.geometry.boundingSphere!.radius
  let edge = 0
  for (const name of ['hearing', 'vision', 'movement', 'speech'] as const) {
    const surface = model.root.getObjectByName(name) as Mesh
    const vertices = surface.geometry.getAttribute('position')
    model.move(0, name, undefined, true)
    for (let i = 0; i < vertices.count; i++) {
      const r = p.fromBufferAttribute(vertices, i).add(surface.position).length()
      assert.ok(r > ring + 0.018, name + ' clears Memory')
    }
    model.move(0, 'understanding', name, true)
    for (let i = 0; i < vertices.count; i++) {
      const r = p.fromBufferAttribute(vertices, i).add(surface.position).length()
      edge = Math.max(edge, r * plan.radius)
    }
  }
  // A sightline to any rim vertex must miss the sphere enclosing the
  // sections, even if the rim itself is physically well outside it.
  const ray = new Ray(camera.position)
  const center = new Vector3()
  for (const direction of [
    [0, 0, 1],
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0.35, 0.4],
    [0, 0, -1],
  ]) {
    for (const distance of [3.7, 5.3, 12]) {
      camera.position.fromArray(direction).setLength(distance * plan.radius)
      camera.lookAt(center)
      for (time.value of [0, 5, 15, 44, 90, 145]) {
        model.orient(camera)
        model.root.updateMatrixWorld()
        assert.ok(shell.visible)
        let nearest = Infinity
        for (const arc of arcs) {
          const vertices = arc.geometry.getAttribute('position')
          for (let i = 0; i < vertices.count; i++) {
            p.fromBufferAttribute(vertices, i).applyMatrix4(arc.matrixWorld)
            ray.direction.subVectors(p, camera.position).normalize()
            nearest = Math.min(nearest, ray.distanceToPoint(center))
          }
        }
        assert.ok(
          nearest > edge + 0.02 * plan.radius,
          `clearance at ${direction}, ${distance}, ${time.value}`,
        )
      }
    }
  }
})

test('selection lifts only the four outer sections and activity independently slides them inward', () => {
  const plan = layout()
  const model = layers(plan, { value: 0 }, { value: 1 })
  const camera = new PerspectiveCamera(35, 1.4, 0.05, 108)
  camera.position.z = 19
  camera.updateMatrixWorld()
  for (const { id, members } of atlas) {
    model.move(0, 'understanding', undefined, true)
    const center = plan.centers.get(id)!
    const home = center.clone()
    const anchor = model.anchors.get(id)!.clone()
    const mesh = model.root.getObjectByName(id)!
    model.move(0, 'understanding', id, true)
    if (id === 'memory' || id === 'understanding') {
      model.move(0, id, id, true)
      assert.ok(center.equals(home) && mesh.position.length() === 0)
      continue
    }
    const raised = center.clone()
    assert.ok(raised.length() > home.length() && raised.z > home.z, id)
    model.move(0, id, id, true)
    assert.ok(center.length() < raised.length(), id)
    model.move(0, id, undefined, true)
    assert.ok(center.length() < home.length(), id)
    model.root.updateMatrixWorld()
    const offset = mesh.position.clone().multiplyScalar(plan.radius)
    assert.ok(anchor.add(offset).distanceTo(model.anchors.get(id)!) < 1e-6)
    for (const member of members) {
      const moved = plan.positions.get(member)!
      assert.ok(plan.rest.get(member)!.clone().add(offset).distanceTo(moved) < 1e-6)
      const site = moved.clone().project(camera)
      assert.equal(model.pick(camera, site.x, site.y), id, member)
    }
  }
})

test('interrupting a lift continues from the current pose and finishes while playback is paused', () => {
  const plan = layout()
  const p = plan.positions.get('camera')!
  const rest = p.clone()
  plan.move(0, 'memory', 'vision')
  plan.move(170, 'memory', 'vision')
  const half = p.clone()
  assert.ok(half.length() > rest.length())
  plan.move(170, 'vision')
  assert.deepEqual(p, half)
  plan.move(800, 'vision')
  assert.ok(p.length() < rest.length())
  assert.equal(plan.move(900, 'vision'), false)
  plan.move(900, 'memory', undefined, true)
  assert.deepEqual(p, rest)
})

test('the signal follows both moving ends of the motion-to-camera connection', () => {
  const plan = layout()
  const step = makeTour(scenarios[0], initial).find((s) => s.links.includes('motion>camera'))!
  const camera = new PerspectiveCamera(35, 1.4, 0.05, 108)
  camera.position.z = 19
  camera.updateMatrixWorld()
  // Creating a new route while a section is open must not apply its lift twice.
  plan.move(0, 'movement', 'vision', true)
  const routes = connect(connections(initial), plan, { value: 0 }, { value: 1 })
  routes.highlight(activity(step), new Set(), 0, true)
  for (const now of [0, 180, 500]) {
    plan.move(now, 'vision', 'movement')
    for (const [progress, node] of [
      [0, 'motion'],
      [1, 'camera'],
    ] as const) {
      routes.tick(now, progress, false)
      const dot = routes.signalPosition(camera)!.point
      assert.ok(dot.distanceTo(plan.positions.get(node)!.clone().project(camera)) < 1e-6, node)
    }
  }
})

test('the rendered layers can be picked at each region and stage in the home view', () => {
  const plan = layout()
  const model = layers(plan, { value: 0 }, { value: 1 })
  model.root.updateMatrixWorld()
  const camera = new PerspectiveCamera(35, 1.4, 0.05, 108)
  camera.position.z = 17.2
  camera.updateMatrixWorld()
  for (const { id, members } of atlas) {
    const center = plan.centers.get(id)!.clone().project(camera)
    assert.equal(model.pick(camera, center.x, center.y), id)
    for (const m of members) {
      const p = plan.positions.get(m)!.clone().project(camera)
      assert.equal(model.pick(camera, p.x, p.y), id, m)
    }
  }
  assert.equal(model.pick(camera, 0.96, 0.96), undefined)
})

test('the sections and Memory have selectable side walls when viewed edge-on', () => {
  const plan = layout()
  const model = layers(plan, { value: 0 }, { value: 1 })
  model.root.updateMatrixWorld()
  const camera = new PerspectiveCamera(35, 1.4, 0.05, 108)
  camera.up.set(0, 0, 1)
  for (const [id, center] of plan.centers) {
    if (id === 'understanding') continue
    // Look along the section's radius, directly into its outer wall.
    camera.position.copy(center).setLength(plan.radius * 5.3)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
    for (const offset of [-0.015, 0.015]) {
      const p = center
        .clone()
        .addScaledVector(up, offset * plan.radius)
        .project(camera)
      assert.equal(model.pick(camera, p.x, p.y), id, id + ' at ' + offset)
    }
  }
})

test('the spotlight finishes while paused and responds immediately with reduced motion', () => {
  const model = layers(layout(), { value: 0 }, { value: 1 })
  const rest = model.tick(0, true, 'hearing', undefined, false, false)
  const step = () => model.tick(0.04, false, 'hearing', 'vision', false, false)
  const start = step()
  assert.equal(start.changing, true)
  assert.ok(start.background < rest.background)
  for (let i = 0; i < 15; i++) step()
  const end = step()
  assert.equal(end.changing, false)
  assert.ok(end.background < rest.background / 2)
  assert.deepEqual(model.tick(0, true, 'hearing', undefined, false, false), rest)
})

test('a sound peak spreads from Hearing and holds at a paused playhead', () => {
  const { tick, uniforms } = wispResponse(new Vector3())
  const levels = uniforms.wispLevels.value
  const request = scenarios[0].request
  assert.deepEqual(demoSignal(request), demoSignal(request.toLowerCase()))
  tick(0, 'hearing', request, 30 / 96, false)
  const peak = levels.x
  assert.ok(peak > levels.w + 0.5)
  tick(320, 'hearing', request, 37.5 / 96, false)
  assert.equal(levels.w, peak)
  const paused = levels.clone()
  assert.equal(tick(1500, 'hearing', request, 37.5 / 96, false), false)
  assert.deepEqual(levels, paused)
  assert.equal(uniforms.movement.value, 0)
})

test('the wisps blend out of preview and can reverse a color change without a jump', () => {
  const { tick, uniforms } = wispResponse(new Vector3())
  const { movement, wispLevels } = uniforms
  const request = scenarios[0].request
  tick(0, 'hearing', request, 0.77, false, true)
  const preview = wispLevels.value.clone()
  assert.ok(tick(100, 'hearing', request, 0, false))
  assert.deepEqual(wispLevels.value, preview)
  tick(700, 'hearing', request, 0, false)
  assert.ok(wispLevels.value.x < preview.x)
  tick(800, 'movement', request, 0, false)
  assert.ok(tick(1040, 'movement', request, 0, false))
  const midway = movement.value
  assert.ok(midway > 0 && midway < 1)
  assert.ok(tick(1040, 'vision', request, 0, false))
  assert.equal(movement.value, midway)
  assert.equal(tick(1700, 'vision', request, 0, false), false)
  assert.equal(movement.value, 0)
  assert.equal(wispLevels.value.length(), 0)
})

test('typed input stays quiet and reduced motion keeps static cues', () => {
  const { tick, uniforms } = wispResponse(new Vector3())
  const request = scenarios[0].request
  const levels = uniforms.wispLevels.value
  tick(0, 'hearing', undefined, 0.5, false)
  assert.equal(levels.length(), 0)
  assert.equal(tick(100, 'hearing', request, 0.05, true), false)
  const still = levels.clone()
  assert.ok(still.x > 0)
  tick(200, 'hearing', request, 0.77, true)
  assert.deepEqual(levels, still)
  assert.equal(tick(250, 'movement', undefined, 0, true), false)
  assert.equal(levels.length(), 0)
  assert.equal(uniforms.movement.value, 1)
})
