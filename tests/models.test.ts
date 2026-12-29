import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { run } from '../src/engine/run'
import { models, stacks } from '../src/data/models'
import { layerInfo } from '../src/data/bolt'
import { hasRecording } from '../src/data/cache'
import { comparisonFor, comparisons, observe } from '../src/data/transformations'
import { defaults, type ExecutionTrace } from '../src/types'
import { readTrace } from '../src/engine/traces'
import { makeNetwork, disposeTree, type Cell } from '../src/scene/geometry'
import { visibleTensors, sum } from '../src/engine/math'
import { scenarios } from '../src/pipeline/tour'
import type { NetworkId } from '../src/pipeline/graph'

function recorded(id: string): ExecutionTrace {
  return readTrace(JSON.parse(readFileSync('public/examples/' + id + '.json', 'utf8')))
}
test('all 50 comparisons resolve to trace data and pickable stages on both sides', () => {
  let count = 0
  for (const id of Object.keys(models) as NetworkId[]) {
    const model = models[id]
    const tr = hasRecording(id) ? recorded(id) : run(model, defaults(model))
    assert.equal(comparisons[id].length, tr.stages.length)
    for (const [stage, pair] of comparisons[id].entries()) {
      const mesh = makeNetwork(model, tr, 0, pair)
      count++
      assert.equal(pair.after.stage, stage)
      assert.ok(pair.before.stage <= stage)
      for (const side of ['before', 'after'] as const) {
        const { source, tensor, data } = observe(pair[side], tr)
        const key = [id, stage, side].join(' ')
        assert.ok(tensor.values.flat().every(Number.isFinite), key)
        assert.deepEqual(visibleTensors(data)[source.tensor], tensor, key)
        if (source.sketch === 'scores')
          assert.deepEqual(
            tensor.values[0],
            data.choices!.map((c) => c.value),
            key,
          )
        if (source.sketch === 'patches') assert.equal(tensor.values.length, 36, key)
        mesh.compare(pair, side)
        const guide = mesh.group.getObjectByName('comparison-' + side)
        assert.ok(guide?.visible, key)
        assert.ok(
          !mesh.group.getObjectByName('comparison-' + (side === 'before' ? 'after' : 'before'))?.visible,
          key,
        )
      }
      disposeTree(mesh.group)
    }
  }
  assert.equal(count, 50)
})
for (const id of Object.keys(models) as NetworkId[]) {
  const model = models[id]
  test(id + ' · every stage has a renderable tensor and valid selection', () => {
    const settings = defaults(model)
    const tr = hasRecording(id) ? recorded(id) : run(model, settings)
    assert.equal(tr.model, id)
    assert.equal(tr.stages.length, model.stages.length)
    assert.equal(tr.kind, hasRecording(id) ? 'recorded' : 'simulation')
    for (const stage of tr.stages) {
      assert.ok(stage.tensors.length > 0)
      for (const t of visibleTensors(stage)) {
        assert.ok(t.shape.every((n) => n > 0))
        assert.ok(t.values.length && t.values[0].length)
        assert.ok(t.values.every((r) => r.length === t.values[0].length && r.every(Number.isFinite)))
      }
    }
    const mesh = makeNetwork(model, tr)
    assert.equal(mesh.anchors.length, tr.stages.length)
    mesh.tick(1, 50, 0)
    mesh.select({ stage: 0, tensor: 0, row: 0, col: 0 })
    mesh.group.traverse((node) => {
      if ('geometry' in node) {
        const obj = node as unknown as {
          geometry: { attributes: { position?: { array: ArrayLike<number> } } }
        }
        const p = obj.geometry.attributes.position
        if (p) assert.ok(Array.from(p.array).every(Number.isFinite))
      }
    })
    disposeTree(mesh.group)
  })
}
test('layer and head selectors expose authentic slices of a repeatable demo', () => {
  for (const id of Object.keys(stacks) as NetworkId[]) {
    const g = models[id]
    const def = defaults(g)
    const base = run(g, def)
    for (const [i, s] of stacks[id]!.entries()) {
      const selected = run(g, {
        ...def,
        ...(i
          ? { decoderHead: s.heads - 1, decoderLayer: s.layers }
          : { head: s.heads - 1, layer: s.layers }),
      })
      const index = id === 'kokoro' ? 1 : 0
      const weights = selected.stages[s.stage].tensors[index].values
      assert.notDeepEqual(weights, base.stages[s.stage].tensors[index].values)
      for (const row of weights) assert.ok(Math.abs(1 - sum(row)) < 1e-7)
      assert.deepEqual(selected.stages.at(-1), base.stages.at(-1))
    }
  }
})
test('long prompts retain every embedding and attention row in the 3D comparison', () => {
  const g = models.gemma4
  const tr = run(g, { ...defaults(g), prompt: 'word '.repeat(48), token: 45 })
  const pair = comparisonFor('gemma4', 2, 45, tr)
  const mesh = makeNetwork(g, tr, 45, pair)
  const cells = mesh.group.children
    .flatMap((c) => (c.userData.markers ?? []) as { cell: Cell }[])
    .map((m) => m.cell)
  for (const stage of [1, 2]) {
    const rows = new Set(cells.filter((c) => c.stage === stage && c.tensor === 0).map((c) => c.row))
    assert.equal(rows.size, 48)
  }
  mesh.compare(pair)
  assert.ok(mesh.group.getObjectByName('comparison-after')?.visible)
  disposeTree(mesh.group)
})
test('E4B local, global, shared K/V and causal masks', () => {
  const g = models.gemma4
  const s = { ...defaults(g), prompt: scenarios[2].request }
  const layer = (n: number) => run(g, { ...s, layer: n }).stages[2].tensors
  const local = layer(5),
    full = layer(6)
  assert.equal(local[0].values.at(-1)![0], 0)
  assert.ok(full[0].values.at(-1)![0] > 0)
  assert.equal(full[0].values[0][2], 0)
  assert.equal(layerInfo(g.id, 25).source, 23)
  assert.deepEqual(layer(25)[2], layer(23)[2])
  assert.deepEqual(layer(42)[2], layer(24)[2])
})
test('voice effect and input edits affect only computed examples', () => {
  const g = models.kokoro,
    s = defaults(g)
  const machine = run(g, { ...s, machine: true })
  assert.ok(machine.stages[3].tensors[0].values.every((x) => x[0] === 175))
  assert.notDeepEqual(machine.stages[4], run(g, s).stages[4])
  assert.deepEqual(run(g, { ...s, prompt: '' }).tokens, ['∅'])
  assert.equal(run(g, { ...s, prompt: 'long '.repeat(100) }).tokens.length, 48)
  assert.throws(() => readTrace({ ...recorded('yunet'), stages: [] }))
})

test('the simulated decoder receives the encoder vectors in image order', () => {
  const g = models.vision
  const frames = ['Left', 'Center', 'Right'].map((name, k) => ({
    name,
    pixels: Array.from({ length: 18 }, (_, i) =>
      Array.from({ length: 18 }, (_, j) => (1 + ((i + k * 4 + j) % 17)) / 18),
    ),
  }))
  const def = { ...defaults(g), frames, includeFrames: true }
  const projected = frames.map(
    (_, frameIndex) => run(g, { ...def, frameIndex }).stages.at(-1)!.tensors[0].values,
  )
  assert.notDeepEqual(projected[0], projected[2])
  const modified = run(g, { ...def, frameIndex: 2, gain: 1.65, layer: 12, head: 7 })
  const features = observe(comparisons.vision[4].before, modified).tensor.values
  const pooled = observe(comparisons.vision[4].after, modified).tensor.values
  for (const [i, row] of pooled.entries()) {
    const neighbors = features.filter((_, j) => Math.floor(j / 18) * 2 + Math.floor((j % 6) / 3) === i)
    assert.equal(neighbors.length, 9)
    row.forEach((v, k) => assert.ok(Math.abs(v - sum(neighbors.map((r) => r[k])) / 9) < 1e-9))
  }
  const rows = modified.stages[5].tensors[0].values
  assert.notDeepEqual(rows, projected[2])
  for (const id of ['gemma4', 'bolt-e4b'] as const) {
    const decoder = models[id]
    const input = defaults(decoder)
    const full = run(decoder, { ...input, includeFrames: true, frames })
    assert.deepEqual(full.stages[1].tensors[0].values.slice(0, 12), projected.flat())
    assert.equal(full.visualTokens, 12)
    assert.equal(full.tokens[0], 'Left 1')
    assert.equal(full.tokens[11], 'Right 4')
    assert.equal(full.tokens[12], 'Hey')
    const linked = run(decoder, { ...input, frames, includeFrames: true, visionGain: 1.65, token: 8 })
    const received = comparisonFor(id, 0, 8, linked)
    assert.equal(received.before.label, 'Right 1')
    assert.deepEqual(observe(received.after, linked).tensor.values.slice(8), rows)
    assert.deepEqual(linked.stages[1].tensors[0].values.slice(8, 12), rows)
    assert.equal(comparisonFor(id, 0, 12, linked).after.sketch, 'ids')
    assert.match(comparisonFor(id, 2, 8, linked).lesson, /Right 1/)
    const plain = run(decoder, { ...input, frames })
    assert.equal(plain.visualTokens, 0)
    assert.deepEqual(full.tokens.slice(12), plain.tokens)
    assert.notDeepEqual(plain.stages.at(-1)?.choices, full.stages.at(-1)?.choices)
  }
})

test('speech examples share an utterance and both recordings retain their own inputs', () => {
  const prompt = scenarios[0].request
  const samples = ['silero', 'qwen-asr', 'cohere'].map((id) => {
    const g = models[id as NetworkId]
    return run(g, { ...defaults(g), prompt }).stages[0].tensors[0].values
  })
  assert.deepEqual(samples[0], samples[1])
  assert.deepEqual(samples[0], samples[2])
  assert.notDeepEqual(
    samples[0],
    run(models.silero, { ...defaults(models.silero), prompt: scenarios[1].request }).stages[0].tensors[0]
      .values,
  )
  assert.match(recorded('smart-turn').input, /chirp/)
  assert.match(recorded('smart-turn').stages[2].tensors[3].label, /Layer 4/)
  assert.match(recorded('yunet').input, /checkerboard/)
})
