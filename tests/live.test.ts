import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { initial } from '../src/pipeline/graph'
import { activity } from '../src/pipeline/atlas'
import { neutral, solve } from '../src/robot/kinematics'
import { layout } from '../src/brain/layout'
import { wispResponse } from '../src/brain/wisps'
import { speakerResponse } from '../src/brain/speech'
import { Afterglow } from '../src/brain/afterglow'
import {
  callText,
  decode,
  modelCalls,
  project,
  sampleLevels,
  type Snapshot,
  type Operation,
  type Reading,
} from '../src/live/model'

function snapshot(): Snapshot {
  return {
    version: 1,
    session: 'one',
    seq: 4,
    timeMs: 1000,
    phase: 'running',
    config: { ...initial, model: 'gemma4:e4b' },
    sensors: {},
    metrics: {},
    turn: {},
    operations: [],
  }
}
function operation(fields: Partial<Operation> = {}): Operation {
  return {
    id: 8,
    turn: 6,
    node: 'llm',
    label: 'Generate reply',
    links: ['intent>llm'],
    model: 'gemma4:e4b',
    input: '1 prior exchange',
    status: 'running',
    startMs: 900,
    background: false,
    ...fields,
  }
}

test('the event decoder rejects malformed data before it can drive pose or scene updates', () => {
  const s = snapshot()
  s.operations.push(operation())
  s.sensors.robot = { at: 950, online: true, pose: neutral, joints: Array(9).fill(0) }
  assert.deepEqual(decode(JSON.stringify(s)), s)
  assert.equal(decode('not a snapshot'), undefined)
  for (const malformed of [
    { ...s, version: 2 },
    { ...s, operations: [operation({ links: ['bogus>mic'] })] },
    { ...s, config: { ...s.config, asr: 'unknown' } },
    { ...s, sensors: { robot: { ...s.sensors.robot, joints: [] } } },
    { ...s, sensors: { mic: { at: 50, active: true, listening: true, level: NaN } } },
    { ...s, operations: [operation({ status: 'complete' })] },
    { ...s, turn: { id: 4, request: 'incomplete' } },
  ])
    assert.equal(decode(JSON.stringify(malformed)), undefined)
})

test('simultaneous recognition, motion and speech take precedence over a shared tracking route', () => {
  const s = snapshot()
  s.sensors.mic = { at: 990, level: 0.24, active: true, listening: true, probability: 0.87, ms: 0.38 }
  s.operations = [
    operation({
      id: 1,
      node: 'speaker',
      model: '',
      links: ['tts>speaker', 'speaker>robot', 'speaker>mic'],
    }),
    operation({ id: 2, node: 'motion', model: '', startMs: 865, links: ['llm>motion', 'motion>robot'] }),
    operation({
      id: 3,
      node: 'autonomy',
      model: '',
      startMs: 955,
      links: ['autonomy>motion', 'motion>robot'],
      background: true,
    }),
    operation({
      id: 4,
      node: 'yunet',
      model: 'YuNet',
      startMs: 997,
      links: ['camera>yunet', 'yunet>autonomy'],
      background: true,
    }),
  ]
  const f = project(s, 'connected')
  const state = activity(f.tour[0], f)
  assert.equal(f.title, 'Speaking')
  assert.equal(state.primary, 'speaker>robot')
  assert.deepEqual(f.engaged, new Set(['hearing', 'movement', 'speech']))
  assert.ok(state.lit.has('motion') && state.lit.has('yunet') && state.lit.has('vad'))
  assert.ok(f.quietLinks.has('camera>yunet'))
  assert.ok(!f.quietLinks.has('motion>robot'))
  assert.ok(!f.quietNodes.has('motion'))
  assert.equal(modelCalls(f)[0].output, '87.0% speech probability')
  const plan = layout()
  plan.move(100, f.engaged, undefined, true)
  for (const id of ['movement', 'hearing', 'speech'] as const) assert.ok(plan.offsets.get(id)!.length() > 0)
  assert.equal(plan.offsets.get('vision')!.length(), 0)
})

test('idle tracking stays subtle and short events expire without a simulated replacement', () => {
  const s = snapshot()
  s.operations = [
    operation({ node: 'memory', status: 'complete', endMs: 998, links: ['speaker>memory'] }),
    operation({ node: 'yunet', id: 9, model: 'YuNet', links: ['camera>yunet'], background: true }),
  ]
  assert.equal(project(s, 'connected').subject, 'memory')
  s.timeMs += 600
  const background = project(s, 'connected')
  const state = activity(background.tour[0], background)
  assert.equal(background.subject, undefined)
  assert.equal(state.primary, undefined)
  assert.equal(state.status('mic'), 'Standby')
  assert.deepEqual([...state.links], ['camera>yunet'])
  const offline = project(undefined, 'disconnected')
  assert.equal(offline.title, 'Reconnecting')
  assert.equal(offline.tour[0].links.length, 0)
  assert.equal(offline.tour[0].request, '')
  assert.equal(offline.engaged.size, 0)
})

test('level history is bounded, travels through the wisps and stays fixed on pause', () => {
  const s = snapshot()
  let history: Reading[] = []
  for (let i = 0; i < 201; i++) {
    s.timeMs = i * 40
    s.sensors.mic = { at: s.timeMs, active: true, listening: true, level: i === 200 ? 0.25 : 0 }
    history = sampleLevels(history, s)
  }
  assert.equal(history.length, 100)
  const f = project(s, 'connected', history)
  assert.deepEqual(f.levels, [1, 0, 0, 0])
  f.engaged.add('movement')
  const w = wispResponse(new Vector3())
  w.tick(300, 'hearing', 'ignore demo input', 0, false, false, f)
  assert.deepEqual(w.uniforms.wispLevels.value.toArray(), [1, 0, 0, 0])
  assert.equal(w.uniforms.movement.value, 1)
  w.tick(300, 'speech', undefined, 0.9, false, false, { levels: [0, 0, 0, 0], engaged: new Set() })
  assert.equal(w.uniforms.wispLevels.value.x, 1)
  w.tick(0, 'speech', undefined, 0, false, false, project(undefined, 'disconnected'))
  assert.equal(w.uniforms.wispLevels.value.lengthSq(), 0)
  assert.equal(w.uniforms.movement.value, 0)
})

test('the rim follows outgoing audio during overlap, decays on stop and preserves a frozen turn', () => {
  const s = snapshot()
  const clock = { value: 0 }
  const response = speakerResponse(clock)
  let history: Reading[] = []
  const frame = (at: number) => {
    s.timeMs = at
    history = sampleLevels(history, s)
    return project(s, 'connected', history)
  }
  // A live frame takes priority over the example, even without a speaker.
  const step = { ...project(s, 'connected').tour[0], playback: true, reply: 'Hello' }
  s.sensors.mic = { at: 1000, level: 1, active: true, listening: true }
  s.operations.push(operation({ node: 'tts' }))
  assert.equal(response(step, 6, 0.5, frame(1000)), 0)
  s.sensors.speaker = { at: 1040, level: 0.8, active: true }
  const frozen = frame(1040)
  assert.equal(response(step, 6, 0.5, frozen), 0.8)
  s.sensors.speaker = { at: 1080, level: 0.8, active: false }
  const tail = response(step, 6, 0.5, frame(1080))
  assert.ok(tail > 0 && tail < 0.8)
  clock.value += 0.2
  assert.equal(response(step, 6, 0.5, { time: 1080, history }), 0)
  assert.equal(response(step, 6, 0.5, frame(1180)), 0)
  assert.equal(response(step, 6, 0.5, frozen), 0.8)
  s.sensors.speaker = { at: 1200, level: 0.5, active: true }
  assert.equal(response(step, 0, 0, frame(1200)), 0.5)
  assert.equal(response(step, 0, 0, frame(1500)), 0)
  assert.equal(response(step, 0, 0, project(undefined, 'disconnected')), 0)
})

test('a bright shared path fades smoothly to tracking intensity and back', () => {
  const g = new Afterglow(7.5)
  g.set(true, 0.1, 0, true)
  g.set(true, 0.1, 500, false, 0.22)
  assert.equal(g.sample(500).level, 1)
  assert.ok(g.sample(1100).level < 1 && g.sample(1100).level > 0.22)
  g.set(true, 0.1, 1500, false, 0.22)
  assert.equal(g.sample(3500).level, 0.22)
  g.set(true, 0.1, 3500)
  assert.equal(g.sample(3500).level, 0.22)
  assert.equal(g.sample(3860).level, 1)
})

test('measured motors override inverse geometry and stale poses disappear', () => {
  const s = snapshot()
  const measured = [0, 12, 9, 8, 7, 6, 5, -14, 13]
  s.sensors.robot = { at: 998, online: true, joints: measured, pose: { ...neutral, right: -14, left: 13 } }
  const f = project(s, 'connected')
  const { motors } = solve(f.tour[0].to, f.measured?.joints)
  assert.deepEqual(
    motors.map((v) => Math.round(v)),
    measured.slice(1, 7),
  )
  assert.equal(f.tour[0].to.left, 13)
  s.timeMs = 2200
  assert.equal(project(s, 'connected').measured, undefined)
})

test('observed inputs are matched by accepted turn, never borrowed from another request', () => {
  const s = snapshot()
  s.turn = {
    id: 10,
    request: 'A new question',
    reply: 'A new answer',
    delivered: '',
    intent: 'chat',
    look: 'none',
    status: 'processing',
    at: 965,
  }
  s.recent = [{ id: 6, request: 'Earlier request', reply: 'Earlier answer' }]
  assert.equal(callText(operation(), s).output, 'Earlier answer')
  const unaccepted = callText(
    operation({ turn: 9, node: 'intent', input: '18 characters', output: 'ignore' }),
    s,
  )
  assert.deepEqual(unaccepted, { input: '18 characters', output: 'ignore' })
  const failed = callText(operation({ turn: 10, status: 'failed', endMs: 1000 }), s)
  assert.equal(failed.output, 'failed')
  assert.ok(failed.input.includes('A new question'))
})
