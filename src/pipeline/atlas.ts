import type { Config, NetworkId, NodeId } from './graph'
import type { Step } from './tour'
import type { LiveFrame } from '../live/model'

// The order on each side follows the default camera, from top to bottom.
// Anchors stay fixed as signals move between the components of a region.
export const atlas = [
  {
    id: 'vision',
    label: 'Vision',
    color: '#49fbd3',
    anchor: 'vision',
    members: ['camera', 'vision', 'yunet'],
  },
  {
    id: 'hearing',
    label: 'Hearing',
    color: '#55caff',
    anchor: 'mic',
    members: ['mic', 'vad', 'turn', 'asr'],
  },
  { id: 'memory', label: 'Memory', color: '#ad9dff', anchor: 'memory', members: ['memory'] },
  {
    id: 'movement',
    label: 'Movement',
    color: '#5febff',
    anchor: 'motion',
    members: ['autonomy', 'motion', 'robot'],
  },
  {
    id: 'understanding',
    label: 'Reasoning',
    color: '#89aeff',
    anchor: 'llm',
    members: ['intent', 'llm'],
  },
  { id: 'speech', label: 'Speech', color: '#579bff', anchor: 'tts', members: ['tts', 'speaker'] },
] as const satisfies ReadonlyArray<{
  id: string
  label: string
  color: string
  anchor: NodeId
  members: readonly NodeId[]
}>
export type Region = (typeof atlas)[number]
export type RegionId = Region['id']
export const regionsByNode = new Map<NodeId, Region>()
for (const region of atlas) for (const member of region.members) regionsByNode.set(member, region)

const models: Record<NetworkId, NodeId> = {
  silero: 'vad',
  'smart-turn': 'turn',
  'qwen-asr': 'asr',
  cohere: 'asr',
  gemma4: 'llm',
  'bolt-e4b': 'llm',
  vision: 'vision',
  yunet: 'yunet',
  kokoro: 'tts',
}
export function modelNode(model: NetworkId) {
  return models[model]
}

const actions: Record<NodeId, string> = {
  mic: 'Capture sound',
  vad: 'Detect speech',
  turn: 'Check for a pause',
  asr: 'Turn speech into text',
  intent: 'Choose an action',
  llm: 'Compose a reply',
  memory: 'Keep spoken replies',
  camera: 'Capture a view',
  vision: 'Encode images',
  yunet: 'Find faces',
  autonomy: 'Guide idle motion',
  motion: 'Plan a movement',
  robot: 'Act and report pose',
  tts: 'Create a voice',
  speaker: 'Play the sound',
}
export function action(id: NodeId, c: Config) {
  return id === 'mic' && c.mic === 'typed' ? 'Read typed words' : actions[id]
}

export type SignalKind = 'audio' | 'text' | 'image' | 'vector' | 'motion' | 'score'
export type SignalRole = 'primary' | 'support' | 'feedback'
type Signal = { kind: SignalKind; label: string; feedback?: boolean }
const audio = (label: string): Signal => ({ kind: 'audio', label })
const motion = (label: string): Signal => ({ kind: 'motion', label })
const text = (label: string): Signal => ({ kind: 'text', label })

// Edge.feedback also controls the geometry of the diagram. Only true return
// signals (e.g. a pose report) should read as feedback in the brain.
export const payload: Record<string, Signal> = {
  'mic>vad': audio('Audio'),
  'mic>intent': text('Prompt'),
  'vad>turn': audio('Pause'),
  'turn>asr': { kind: 'score', label: 'Turn end' },
  'vad>asr': audio('Speech'),
  'asr>intent': text('Transcript'),
  'intent>llm': text('Prompt'),
  'llm>intent': { ...text('Decision'), feedback: true },
  'intent>motion': motion('Command'),
  'intent>camera': text('View request'),
  'camera>vision': { kind: 'image', label: 'Image' },
  'camera>yunet': { kind: 'image', label: 'Frame' },
  'yunet>autonomy': motion('Gaze'),
  'autonomy>motion': motion('Pose'),
  'vision>llm': { kind: 'vector', label: 'Image data' },
  'llm>motion': motion('Gesture'),
  'motion>robot': motion('Motors'),
  'robot>motion': { ...motion('Pose'), feedback: true },
  'motion>camera': motion('Angle'),
  'memory>llm': text('Context'),
  'llm>tts': text('Sentence'),
  'tts>speaker': audio('Voice'),
  'speaker>robot': audio('Sound'),
  'speaker>memory': text('Spoken text'),
  'motion>tts': text('Reply'),
  'speaker>autonomy': { kind: 'score', label: 'Volume' },
  'vad>autonomy': { kind: 'score', label: 'Onset' },
  'speaker>mic': { ...audio('Echo'), feedback: true },
}
export type Status = 'Processing' | 'Sending' | 'Receiving' | 'Relaying' | 'Also active' | 'Standby'
export function activity(step: Step, frame?: LiveFrame) {
  const sources = new Set<NodeId>()
  const targets = new Set<NodeId>()
  const lit = new Set(step.active)
  for (const link of step.links) {
    const [from, to] = link.split('>') as NodeId[]
    sources.add(from)
    targets.add(to)
    lit.add(from)
    lit.add(to)
  }
  // Follow the example's main signal. Auxiliary motion and echo can run in parallel.
  const preferred: Partial<Record<NodeId, string>> = {
    speaker: 'speaker>robot',
    llm: 'vision>llm',
    motion: 'motion>robot',
    autonomy: 'autonomy>motion',
    camera: 'motion>camera',
    mic: 'speaker>mic',
  }
  const visible = frame ? step.links.filter((k) => !frame.quietLinks.has(k)) : step.links
  const primary = visible.find((k) => k === preferred[step.node]) ?? visible[0]
  const signal = primary ? payload[primary] : undefined
  return {
    lit,
    quietLinks: frame?.quietLinks,
    quietNodes: frame?.quietNodes,
    primary,
    signal,
    links: new Set(step.links),
    region: regionsByNode.get(step.node)!,
    role(key: string): SignalRole {
      return payload[key]?.feedback ? 'feedback' : key === primary ? 'primary' : 'support'
    },
    status(id: NodeId): Status {
      if (id === (frame ? frame.subject : step.node)) return 'Processing'
      if (sources.has(id)) return targets.has(id) ? 'Relaying' : 'Sending'
      if (targets.has(id)) return 'Receiving'
      return lit.has(id) ? 'Also active' : 'Standby'
    },
  }
}
export type Activity = ReturnType<typeof activity>

// One short transformation per step. Unusual branches already have their own
// plain-language titles, including retries, cancellations and local rules.
export function caption(step: Step, config: Config) {
  if (step.trouble) return step.title
  switch (step.node) {
    case 'mic':
      return step.links.length
        ? config.mic === 'typed'
          ? 'Typed words → request'
          : 'Sound → audio frames'
        : step.title
    case 'vad':
      return step.model ? 'Audio → speech score' : step.title
    case 'turn':
      return 'Pause → end or continue'
    case 'asr':
      return step.model ? 'Speech → words' : step.title
    case 'intent':
      return step.model ? 'Words → requested action' : step.title
    case 'camera':
      return step.capture
        ? step.capture === 'Reference'
          ? 'Saved photo → input'
          : step.capture + ' view → image'
        : step.title
    case 'vision':
      return step.views.length > 1 ? step.views.length + ' views → visual tokens' : 'Image → visual tokens'
    case 'llm':
      return step.links.includes('vision>llm')
        ? 'Images + words → reply'
        : step.label === 'Reasoning'
          ? step.title
          : 'Words → reply'
    case 'motion':
      return step.links.includes('llm>motion') ? 'Tags → gesture' : step.title
    case 'robot':
      return step.title
    case 'autonomy':
      return step.links.includes('yunet>autonomy') ? 'Gaze → head pose' : step.title
    case 'yunet':
      return 'Face → direction'
    case 'tts':
      return 'Sentence → voice'
    case 'speaker':
      return step.links.includes('tts>speaker') ? 'Voice → speaker' : step.title
    case 'memory':
      return 'Spoken reply → history'
  }
}
