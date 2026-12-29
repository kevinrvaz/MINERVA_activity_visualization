import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connections, initial, nodes, type Config } from '../src/pipeline/graph'
import { makeTour, poseAt, scenarios, voiceRequired, type ScenarioId } from '../src/pipeline/tour'
import { neutral, sleepPose, solve } from '../src/robot/kinematics'
import rig from '../src/robot/rig.json' with { type: 'json' }
import { existsSync } from 'node:fs'

function build(id: ScenarioId, patch: Partial<Config> = {}) {
  return makeTour(
    scenarios.find((s) => s.id === id)!,
    { ...initial, ...patch },
  )
}
test('the room scan uses three ordered, confirmed views and keeps the final gaze', () => {
  const scan = build('scan')
  assert.deepEqual(
    scan.filter((s) => s.node === 'motion').map((s) => s.to.body),
    [45, 0, -45],
  )
  assert.deepEqual(
    scan.filter((s) => s.capture).map((s) => s.capture),
    ['Left', 'Center', 'Right'],
  )
  for (const [i, step] of scan.entries())
    if (step.capture) {
      assert.equal(scan[i - 1].node, 'motion')
      assert.ok(scan[i - 1].links.includes('robot>motion'))
      assert.ok(step.links.includes('motion>camera'))
    }
  assert.deepEqual(scan.find((s) => s.node === 'vision')?.views, ['Left', 'Center', 'Right'])
  assert.ok(scan.slice(-5).every((s) => s.to.body === -45))
  assert.equal(scan.at(-1)!.history.length, 1)
  assert.ok(!scan.some((s) => s.active.includes('yunet')))
})

test('short, long, typed, alternate and unavailable recognizer routes', () => {
  assert.equal(build('scan').filter((s) => s.node === 'asr').length, 1)
  assert.equal(build('reason').filter((s) => s.node === 'asr').length, 2)
  assert.equal(build('reason', { streaming: false }).filter((s) => s.node === 'asr').length, 1)
  const alternate = build('reason', { asr: 'cohere', llm: 'bolt-e4b', smart: false })
  assert.equal(alternate.filter((s) => s.node === 'asr').length, 1)
  assert.ok(!alternate.some((s) => s.node === 'turn' || s.model === 'qwen-asr' || s.model === 'gemma4'))
  assert.ok(alternate.some((s) => s.model === 'cohere'))
  assert.ok(alternate.some((s) => s.model === 'bolt-e4b'))
  assert.ok(!build('view', { mic: 'typed' }).some((s) => ['vad', 'turn', 'asr'].includes(s.node)))
  const repeat = build('recognition')
  assert.ok(repeat.some((s) => s.trouble))
  assert.equal(repeat.at(-1)?.history.length, 1)
})

test('local and model routes do not leak images, sleep output or replies', () => {
  const direct = build('turn')
  assert.ok(!direct.some((s) => ['llm', 'camera', 'vision'].includes(s.node)))
  assert.equal(direct.find((s) => s.node === 'intent')!.model, undefined)
  const retry = build('view')
  assert.equal(retry.filter((s) => s.capture).length, 2)
  assert.ok(!retry.some((s) => s.node === 'motion'))
  assert.equal(retry.at(-1)!.views.length, 1)
  assert.equal(retry.at(-1)!.history.length, 2)
  assert.deepEqual(build('self').at(-1)!.views, ['Reference'])
  assert.ok(!build('capture').some((s) => s.node === 'vision' || s.views.length))
  assert.ok(!build('chat').some((s) => s.node === 'camera'))
  assert.equal(build('control').filter((s) => s.node === 'motion').length, 1)
  assert.ok(!build('ignore').some((s) => s.node === 'tts' || s.history.length))
  assert.equal(build('ignore', { wake: false }).at(-1)!.history.length, 1)
  const power = build('power')
  assert.ok(!power.some((s) => s.node === 'tts' || s.history.length))
  assert.deepEqual(power.find((s) => s.label === 'Sleep')!.to, sleepPose)
  assert.deepEqual(power.at(-1)!.to, neutral)
})

test('interruption keeps fully delivered sentences, no-barge-in keeps the response', () => {
  const live = build('interrupt')
  assert.ok(live.some((s) => s.node === 'mic' && s.active.includes('speaker')))
  assert.deepEqual(live.at(-1)!.history, ['Once there was a robot who loved the stars.'])
  const muted = build('interrupt', { interrupt: false })
  assert.equal(muted.at(-1)!.history[0], scenarios.find((s) => s.id === 'interrupt')!.reply)
  assert.ok(!muted.flatMap((s) => s.links).includes('speaker>mic'))
})

test('all scenario links, active branches and physical poses are consistent', () => {
  for (const config of [
    initial,
    { ...initial, mic: 'typed' as const },
    {
      ...initial,
      emotions: false,
      autonomy: false,
      smart: false,
      asr: 'cohere' as const,
      interrupt: false,
    },
    { ...initial, tracking: false, wake: false, llm: 'bolt-e4b' as const },
  ]) {
    const stages = nodes(config)
    const ids = new Set(stages.map((s) => s.id))
    assert.equal(ids.size, stages.length)
    const paths = connections(config)
    for (const e of paths) assert.ok(ids.has(e.from) && ids.has(e.to))
    const edges = new Set(paths.map((e) => e.from + '>' + e.to))
    for (const scenario of scenarios) {
      if (voiceRequired(scenario.id) && config.mic === 'typed') continue
      const tour = makeTour(scenario, config)
      assert.ok(tour.length > 1)
      for (const [i, s] of tour.entries()) {
        assert.ok(s.active.includes(s.node))
        for (const id of s.active)
          assert.ok(!stages.find((n) => n.id === id)?.disabled, scenario.id + ' active ' + id)
        for (const key of s.links) assert.ok(edges.has(key), scenario.id + ' ' + key)
        if (i > 0) assert.deepEqual(tour[i - 1].to, s.from)
        for (const t of [0, 0.125, 0.33, 0.5, 0.71, 0.88, 1]) {
          const pose = poseAt(s, t, config)
          assert.deepEqual(poseAt(s, t, config), pose)
          const { motors, error } = solve(pose)
          assert.ok(error < 0.00002, 'the linkage must close for ' + scenario.id + ' ' + s.label)
          assert.equal(motors.length, 6)
          assert.ok(motors.every((m) => Number.isFinite(m) && Math.abs(m) <= 180))
          if (!config.emotions) {
            assert.equal(pose.left, -10)
            assert.equal(pose.right, 10)
          }
        }
      }
    }
  }
})
test('the URDF rig resolves all visual frames and agrees with the SDK inverse solver', () => {
  const { frames, motors } = solve(neutral)
  assert.equal(Object.keys(rig.visuals).length, 41)
  for (const [file, parts] of Object.entries(rig.visuals)) {
    assert.ok(existsSync('public/reachy/assets/' + file))
    for (const { link } of parts) assert.ok(frames[link], link)
  }
  for (const [i, m] of motors.entries())
    assert.ok(Math.abs((m * Math.PI) / 180 - (i % 2 ? -1 : 1) * 0.62654) < 0.00003)
  const tilted = solve({
    ...neutral,
    z: 2,
    body: (0.25 * 180) / Math.PI,
    pitch: (0.1 * 180) / Math.PI,
    yaw: (0.1 * 180) / Math.PI,
  })
  const sdk = [0.6574, -0.62565, 0.7734, -0.71768, 0.68373, -0.59845]
  for (const [i, m] of tilted.motors.entries()) assert.ok(Math.abs((m * Math.PI) / 180 - sdk[i]) < 0.00004)
})

test('classification, movement during speech and retry messages follow the actual branch', () => {
  const chat = build('chat')
  const classifier = chat.find((s) => s.node === 'intent')!
  assert.ok(classifier.active.includes('llm'))
  assert.ok(classifier.links.includes('llm>intent'))
  assert.ok(
    !build('turn')
      .flatMap((s) => s.links)
      .includes('llm>intent'),
  )
  assert.ok(chat.flatMap((s) => s.links).includes('speaker>autonomy'))
  assert.ok(
    !build('scan')
      .flatMap((s) => s.links)
      .includes('speaker>autonomy'),
  )
  assert.ok(
    !build('chat', { emotions: false })
      .flatMap((s) => s.links)
      .includes('vad>autonomy'),
  )
  const views = build('view')
  const retry = views.filter((s) => s.node === 'mic')[1]
  assert.equal(retry.views.length, 0)
  assert.equal(views.at(-1)!.request, views[0].request)
  const interrupted = build('interrupt')
  assert.equal(interrupted.find((s) => s.label === 'Cancel')!.reply, interrupted.at(-1)!.history[0])
})
