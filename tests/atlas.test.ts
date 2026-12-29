import { test } from 'node:test'
import assert from 'node:assert/strict'
import { models } from '../src/data/models'
import {
  connections,
  initial,
  nodes,
  type Config,
  type NetworkId,
  type NodeId,
} from '../src/pipeline/graph'
import { activity, action, atlas, caption, modelNode, payload, regionsByNode } from '../src/pipeline/atlas'
import { makeTour, scenarios, voiceRequired } from '../src/pipeline/tour'

const configurations: Config[] = [
  initial,
  { ...initial, mic: 'typed' },
  { ...initial, llm: 'bolt-e4b', asr: 'cohere', smart: false, streaming: false },
  {
    ...initial,
    mic: 'local',
    interrupt: false,
    autonomy: false,
    emotions: false,
    tracking: false,
    wake: false,
  },
]

test('the six regions account for every pipeline stage, alternative model and signal', () => {
  const allNodes = nodes(initial).map((n) => n.id)
  assert.equal(atlas.length, 6)
  assert.deepEqual(atlas.flatMap((r) => [...r.members]).sort(), allNodes.sort())
  for (const r of atlas) {
    assert.equal(regionsByNode.get(r.anchor), r)
    for (const id of r.members) {
      assert.equal(regionsByNode.get(id), r)
      assert.ok(action(id, initial))
    }
  }
  for (const model of Object.keys(models) as NetworkId[]) {
    assert.ok(configurations.flatMap(nodes).some((n) => n.model === model && n.id === modelNode(model)))
  }
  const allEdges = new Set(configurations.flatMap(connections).map((e) => e.from + '>' + e.to))
  assert.deepEqual(new Set(Object.keys(payload)), allEdges)
})

test('captions and live roles include all active endpoints on each tour', () => {
  for (const c of configurations) {
    for (const scenario of scenarios) {
      if (voiceRequired(scenario.id) && c.mic === 'typed') continue
      for (const step of makeTour(scenario, c)) {
        const live = activity(step)
        assert.ok(caption(step, c))
        assert.equal(live.status(step.node), 'Processing')
        assert.equal(live.region, regionsByNode.get(step.node))
        assert.deepEqual(
          live.lit,
          new Set([...step.active, ...step.links.flatMap((link) => link.split('>'))]),
        )
        assert.equal(live.signal, step.links.length ? payload[live.primary] : undefined)
        for (const link of step.links) {
          assert.ok(payload[link])
          const [from, to] = link.split('>') as NodeId[]
          assert.ok(['Processing', 'Sending', 'Relaying'].includes(live.status(from)))
          assert.ok(['Processing', 'Receiving', 'Relaying'].includes(live.status(to)))
          assert.equal(
            live.role(link),
            payload[link].feedback ? 'feedback' : link === live.primary ? 'primary' : 'support',
          )
        }
      }
    }
  }
})

test('parallel movement and feedback are distinct from the main scan signal', () => {
  const scan = makeTour(scenarios[0], initial)
  const listen = activity(scan[1])
  assert.equal(listen.role('mic>vad'), 'primary')
  assert.equal(listen.role('vad>autonomy'), 'support')
  assert.equal(listen.status('autonomy'), 'Relaying')
  const move = activity(scan.find((s) => s.node === 'motion')!)
  assert.equal(move.role('motion>robot'), 'primary')
  assert.equal(move.role('robot>motion'), 'feedback')
  const reply = activity(scan.find((s) => s.node === 'llm')!)
  assert.equal(reply.primary, 'vision>llm')
  assert.equal(reply.signal?.kind, 'vector')
  assert.equal(reply.status('memory'), 'Sending')
  assert.equal(reply.status('mic'), 'Standby')
})
