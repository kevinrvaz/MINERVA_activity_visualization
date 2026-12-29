import { initial, type Config, type NodeId } from '../pipeline/graph'
import { payload, regionsByNode, type RegionId } from '../pipeline/atlas'
import type { Step } from '../pipeline/tour'
import { neutral, type Pose } from '../robot/kinematics'

export type Operation = {
  id: number
  turn: number
  node: NodeId
  label: string
  links: string[]
  model: string
  input: string
  output?: string
  status: 'running' | 'complete' | 'failed' | 'cancelled'
  startMs: number
  endMs?: number
  background: boolean
}
type Turn = {
  id: number
  at: number
  request: string
  reply: string
  delivered: string
  intent: string
  look: string
  status: 'processing' | 'complete' | 'cancelled' | 'failed'
}
type Sample = { at: number; level: number; active: boolean }
type Mic = Sample & { listening: boolean; probability?: number; ms?: number }
export type RobotReading = { at: number; online: true; pose: Pose; joints: number[] }
type Sensors = {
  mic?: Mic
  speaker?: Sample
  robot?: RobotReading | { at: number; online: false }
  camera?: { at: number; online: boolean; width?: number; height?: number }
  turn?: { at: number; turn: number; probability: number }
  endpoint?: { at: number; turn: number; reason: string }
}
export type Snapshot = {
  version: 1
  session: string
  seq: number
  timeMs: number
  phase: 'loading' | 'running' | 'stopped'
  config: Config & { model: string }
  turn: Turn | Record<string, never>
  operations: Operation[]
  recent?: Pick<Turn, 'id' | 'request' | 'reply'>[]
  sensors: Sensors
  metrics: Record<string, { at: number; turn: number; ms: number }>
}
export type Connection = 'connecting' | 'connected' | 'disconnected' | 'stopped'

const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
const string = (value: unknown) => typeof value === 'string'
const unit = (value: number) => finite(value) && value >= 0 && value <= 1
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)

function validSensors(s: Sensors) {
  const { mic, speaker, robot, camera, turn, endpoint } = s
  if (Object.values(s).some((v) => !object(v) || !finite(v.at))) return false
  if ([mic, speaker].some((v) => v && (!unit(v.level) || typeof v.active !== 'boolean'))) return false
  if (
    mic &&
    (typeof mic.listening !== 'boolean' ||
      (mic.probability !== undefined && !unit(mic.probability)) ||
      (mic.ms !== undefined && !finite(mic.ms)))
  )
    return false
  if (camera?.online && (!finite(camera.width) || !finite(camera.height))) return false
  if (turn && (!unit(turn.probability) || !finite(turn.turn))) return false
  if (endpoint && (!string(endpoint.reason) || !finite(endpoint.turn))) return false
  if (robot?.online) {
    const { pose, joints } = robot
    return (
      object(pose) &&
      Object.keys(neutral).every((k) => finite(pose[k as keyof Pose])) &&
      Array.isArray(joints) &&
      joints.length === 9 &&
      joints.every(finite)
    )
  }
  return true
}
function validOp(o: Operation) {
  return (
    object(o) &&
    regionsByNode.has(o.node) &&
    [o.turn, o.id, o.startMs].every(finite) &&
    [o.label, o.model, o.input].every(string) &&
    (o.output === undefined || string(o.output)) &&
    (o.status === 'running' ||
      (['complete', 'failed', 'cancelled'].includes(o.status) && finite(o.endMs))) &&
    typeof o.background === 'boolean' &&
    Array.isArray(o.links) &&
    o.links.every((k) => string(k) && Object.hasOwn(payload, k))
  )
}

// Reject unknown protocol versions and malformed poses before they reach WebGL.
export function decode(message: string): Snapshot | undefined {
  try {
    const s: Snapshot = JSON.parse(message)
    if (
      !s ||
      s.version !== 1 ||
      !string(s.session) ||
      !s.session ||
      !finite(s.seq) ||
      !finite(s.timeMs) ||
      !['loading', 'running', 'stopped'].includes(s.phase)
    )
      return
    const { config: c, sensors, turn, metrics, operations } = s
    if (
      !object(c) ||
      !['reachy', 'local', 'typed'].includes(c.mic) ||
      !['cohere', 'qwen-asr'].includes(c.asr) ||
      !['gemma4', 'bolt-e4b'].includes(c.llm) ||
      !['glados', 'machine', 'machine-classic', 'natural'].includes(c.voice) ||
      !finite(c.gain) ||
      !string(c.model) ||
      !Object.keys(initial).every((k) => typeof c[k as keyof Config] === typeof initial[k as keyof Config])
    )
      return
    if (!object(sensors) || !validSensors(sensors) || !object(turn)) return
    if (
      Object.keys(turn).length &&
      (!finite(turn.id) ||
        !finite(turn.at) ||
        ![turn.request, turn.intent, turn.look, turn.reply, turn.delivered].every(string) ||
        !['processing', 'complete', 'failed', 'cancelled'].includes(turn.status))
    )
      return
    if (!object(metrics) || Object.values(metrics).some((m) => ![m.ms, m.turn, m.at].every(finite))) return
    if (
      s.recent &&
      (!Array.isArray(s.recent) ||
        s.recent.some((t) => !finite(t.id) || !string(t.request) || !string(t.reply)))
    )
      return
    if (!Array.isArray(operations) || !operations.every(validOp)) return
    return s
  } catch {
    return
  }
}

const titles: Record<Connection, string> = {
  connecting: 'Connecting',
  disconnected: 'Reconnecting',
  stopped: 'Session ended',
  connected: 'Connected',
}
const jobs: Partial<Record<NodeId, string>> = {
  asr: 'Transcribing',
  turn: 'Checking pause',
  vad: 'Hearing speech',
  intent: 'Reasoning',
  camera: 'Looking',
  llm: 'Composing reply',
  motion: 'Moving',
  tts: 'Creating speech',
  speaker: 'Speaking',
  memory: 'Remembering',
}
const fresh = <T extends { at: number }>(value: T | undefined, now: number, ms: number) =>
  value && now - value.at <= ms ? value : undefined
export const duration = (ms: number) =>
  ms < 1000 ? (ms < 10 ? +ms.toFixed(2) : Math.round(ms)) + ' ms' : (ms / 1000).toFixed(2) + ' s'
export const elapsed = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export type Reading = { at: number; mic: number; speaker: number }
export function sampleLevels(history: Reading[], s: Snapshot) {
  const at = s.timeMs
  const mic = fresh(s.sensors.mic, at, 250)?.level ?? 0
  const output = fresh(s.sensors.speaker, at, 250)
  const speaker = output?.active ? output.level : 0
  return [...history.filter((sample) => at - sample.at < 4000).slice(-99), { at, mic, speaker }]
}

export function project(s: Snapshot | undefined, connection: Connection, history: Reading[] = []) {
  const time = s?.timeMs ?? 0
  const robot = fresh(s?.sensors.robot, time, 1000)
  const measured = robot?.online ? robot : undefined
  const pose = measured?.pose ?? neutral
  const camera = fresh(s?.sensors.camera, time, 1000)
  const mic = s?.config.mic === 'typed' ? undefined : fresh(s?.sensors.mic, time, 500)
  const speaker = fresh(s?.sensors.speaker, time, 500)
  const operations = [...(s?.operations ?? [])].sort((a, b) => b.startMs - a.startMs || b.id - a.id)
  const active = operations.filter(
    (o) => o.status === 'running' || time - o.endMs! < (o.background ? 420 : 540),
  )
  const foreground = active.filter((o) => !o.background)
  const primary = foreground.find((o) => o.status === 'running') ?? foreground[0]
  const subject = primary?.node ?? (mic?.active ? 'vad' : undefined)
  const listening = mic?.listening && !mic.active
  const idle = !s
    ? titles[connection]
    : s.phase === 'loading'
      ? 'Starting up'
      : s.config.mic === 'typed'
        ? 'Waiting for input'
        : listening
          ? 'Listening'
          : s.turn.status === 'processing'
            ? 'Processing'
            : 'Ready'
  const title =
    primary?.status === 'failed'
      ? 'Stage failed'
      : primary?.status === 'cancelled'
        ? 'Interrupted'
        : subject
          ? (jobs[subject] ?? primary?.label ?? idle)
          : idle

  // A conversation and several sensor workers can share the same edge. The
  // foreground always wins, even when a tracker was the last event received.
  const links = new Set<string>(primary?.links)
  const lit = new Set<NodeId>()
  const engaged = new Set<RegionId>()
  const activate = (id: NodeId) => {
    lit.add(id)
    engaged.add(regionsByNode.get(id)!.id)
  }
  if (mic?.active) {
    activate('vad')
    links.add('mic>vad')
  }
  for (const op of foreground) {
    activate(op.node)
    for (const key of op.links) links.add(key)
  }
  if (links.has('vision>llm')) activate('vision')
  if (links.has('memory>llm')) activate('memory')
  if (links.has('mic>intent')) activate('mic')
  const bright = new Set(lit)
  for (const key of links) for (const node of key.split('>')) bright.add(node as NodeId)
  const quietLinks = new Set<string>()
  const quietNodes = new Set<NodeId>()
  const support = (key: string) => {
    if (!links.has(key)) quietLinks.add(key)
    links.add(key)
    for (const id of key.split('>') as NodeId[]) if (!bright.has(id)) quietNodes.add(id)
  }
  if (listening) support('mic>vad')
  for (const op of active) {
    if (!op.background) continue
    lit.add(op.node)
    if (!bright.has(op.node)) quietNodes.add(op.node)
    op.links.forEach(support)
  }
  const levels = [0, 90, 180, 270].map((delay) => {
    const at = time - delay
    const v = history.findLast((sample) => sample.at <= at)
    return !v || at - v.at > 140 ? 0 : Math.min(1, Math.sqrt(v.mic) * 2.1)
  })
  const step: Step = {
    node: subject ?? 'mic',
    label: title,
    title,
    detail: primary?.label ?? '',
    result: primary?.output ?? '',
    active: [...lit],
    links: [...links],
    activity: 'rest',
    from: pose,
    to: pose,
    views: [],
    history: [],
    trouble: primary?.status === 'failed',
    request: s?.turn.request ?? '',
    reply: s?.turn.reply ?? '',
  }
  // Sensor-only updates leave route geometry, focus, and the fade clock intact.
  const signature = JSON.stringify([subject, step.links, step.active, [...quietLinks], title])
  return {
    data: s,
    time,
    history,
    levels,
    operations,
    primary,
    subject,
    engaged,
    quietNodes,
    quietLinks,
    title,
    signature,
    mic,
    speaker,
    camera,
    measured,
    tour: [step],
  }
}
export type LiveFrame = ReturnType<typeof project>

// The VAD produces a score every 32 ms. Keep only the current frame so this
// high-frequency signal never pushes an entire conversation out of history.
export function modelCalls(frame: LiveFrame) {
  const calls = frame.operations.filter((o) => o.model)
  const mic = frame.mic
  if (mic?.probability !== undefined && mic.ms !== undefined) {
    calls.unshift({
      id: -1,
      turn: 0,
      node: 'vad',
      label: 'Detect speech',
      links: ['mic>vad'],
      model: 'Silero VAD',
      startMs: mic.at - mic.ms,
      endMs: mic.at,
      input: '512 samples · 16 kHz',
      output: (mic.probability * 100).toFixed(1) + '% speech probability',
      status: 'complete',
      background: true,
    })
  }
  return calls
}

export function callText(call: Operation, s: Snapshot) {
  const turn = call.turn && call.turn === s.turn.id ? s.turn : s.recent?.find((t) => t.id === call.turn)
  const check = s.sensors.turn
  const probability =
    call.node === 'turn' &&
    check?.turn === call.turn &&
    check.at >= call.startMs &&
    check.at <= (call.endMs ?? s.timeMs)
      ? ' · ' + (check.probability * 100).toFixed(1) + '%'
      : ''
  const request = turn && ['intent', 'llm'].includes(call.node) ? turn.request : ''
  const result =
    call.node === 'asr' && call.label === 'Transcribe speech'
      ? turn?.request
      : call.node === 'llm' && call.status !== 'failed'
        ? turn?.reply
        : ''
  return {
    input: [request, call.input].filter(Boolean).join(' · '),
    output:
      (result || call.output || (call.status === 'running' ? 'In progress' : call.status)) + probability,
  }
}
