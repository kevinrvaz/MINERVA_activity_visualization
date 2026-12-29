import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Camera,
  CheckCheck,
  ChevronRight,
  CircleDot,
  Ear,
  UserRound,
} from 'lucide-react'
import { asrName, effects, type NetworkId, type Node, type NodeId } from '../pipeline/graph'
import { action, regionsByNode } from '../pipeline/atlas'
import type { Mode } from '../types'
import { CallDetails, CallRow } from './Calls'
import { duration, elapsed, modelCalls, type LiveFrame, type Operation } from './model'
import type { Stream } from './stream'

type Props = {
  stream: Stream
  mode: Mode
  setMode: (mode: Mode) => void
  selected?: Node
  operationId?: number
  inspect: (id?: NodeId, operationId?: number) => void
  open: (id: NetworkId, origin: NodeId, operationId?: number) => void
  graph: Node[]
  robot: () => void
}
const labels: Record<string, string> = {
  asr_final: 'Final ASR',
  classification: 'Routing',
  first_token: 'First token',
  first_audio: 'First audio',
  endpoint: 'End silence',
  tts_compute: 'Synthesis',
  first_synthesis: 'First synthesis',
  interrupt: 'Interruption',
  sentence_gap: 'Sentence gap',
}
function Timing({ frame, all = false }: { frame: LiveFrame; all?: boolean }) {
  const { turn, metrics, config } = frame.data!
  const keys = all
    ? Object.keys(labels)
    : [config.mic === 'typed' ? 'classification' : 'asr_final', 'first_token', 'first_audio']
  return (
    <div className="live-timing">
      {keys.map((key) => {
        const m = metrics[key]
        const value = m && m.turn === turn.id ? duration(m.ms) : '—'
        return (
          <div key={key}>
            <small>{labels[key]}</small>
            <strong>{value}</strong>
          </div>
        )
      })}
    </div>
  )
}

function Conversation({ frame }: { frame: LiveFrame }) {
  const { turn, config, phase } = frame.data!
  return (
    <section className="live-turn" aria-label="Conversation">
      <div className="live-heading">
        <h2>Conversation</h2>
        {turn.id && (
          <span data-status={turn.status}>
            {turn.status === 'complete'
              ? 'Complete'
              : turn.status === 'cancelled'
                ? 'Interrupted'
                : turn.status === 'failed'
                  ? 'Failed'
                  : 'In progress'}
          </span>
        )}
      </div>
      {turn.id ? (
        <>
          <div className="utterance">
            <UserRound size={17} />
            <div>
              <small>You</small>
              <p>{turn.request}</p>
            </div>
          </div>
          <div className="utterance">
            <img src="./minerva.svg" alt="" />
            <div>
              <small>MINERVA</small>
              <p>
                {turn.reply ||
                  (turn.status === 'processing'
                    ? 'Processing request…'
                    : turn.intent !== 'chat'
                      ? 'Control request · ' + turn.intent
                      : 'No spoken reply')}
              </p>
              {turn.delivered && turn.delivered === turn.reply && (
                <small className="delivered">
                  <CheckCheck size={14} />
                  Played in full
                </small>
              )}
              {turn.delivered && turn.delivered !== turn.reply && (
                <details className="played">
                  <summary>Played so far</summary>
                  <p>{turn.delivered}</p>
                </details>
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="empty-turn">
          {phase === 'loading'
            ? 'The assistant is loading its models and connecting to Reachy.'
            : config.mic === 'typed'
              ? 'Enter a request in the assistant terminal to follow it here.'
              : config.wake
                ? 'Say “Hey MINERVA” and ask a question. Accepted speech and replies will appear here.'
                : 'Accepted speech and replies will appear here.'}
        </p>
      )}
      <Timing frame={frame} />
    </section>
  )
}

function Sensors({
  frame,
  robot,
  inspect,
}: {
  frame: LiveFrame
  robot: () => void
  inspect: Props['inspect']
}) {
  const { mic, camera, measured } = frame
  const probability = mic?.probability
  const typed = frame.data!.config.mic === 'typed'
  return (
    <div className="feed-sensors">
      <button disabled={typed} onClick={() => inspect('vad')}>
        <Ear size={16} />
        <span>Speech probability</span>
        <b>{typed ? 'Typed' : probability === undefined ? '—' : Math.round(probability * 100) + '%'}</b>
      </button>
      <button onClick={() => inspect('camera')}>
        <Camera size={16} />
        <span>Camera</span>
        <b>{camera?.online ? camera.width + ' × ' + camera.height : 'Unavailable'}</b>
      </button>
      <button onClick={robot}>
        <Bot size={16} />
        <span>Robot pose</span>
        <b>{measured ? 'Yaw ' + measured.pose.yaw.toFixed(1) + '°' : 'Unavailable'}</b>
        <ChevronRight size={14} />
      </button>
    </div>
  )
}
function Session({ frame }: { frame: LiveFrame }) {
  const c = frame.data!.config
  const voice = c.mic !== 'typed'
  const items = [
    ['Input', voice ? (c.mic === 'local' ? 'Computer mic' : 'Reachy mic') : 'Typed'],
    ['Recognizer', voice ? asrName(c) : 'Bypassed'],
    ['Streaming ASR', voice && c.streaming],
    ['Smart Turn', voice && c.smart],
    ['Wake word', voice && c.wake],
    ['Interruptions', voice && c.interrupt],
    ['Ollama', c.model],
    ['Voice', effects[c.voice]],
    ['Speech gain', c.gain + ' dB'],
    ['Expressions', c.emotions],
    ['Autonomy', c.autonomy],
    ['Face tracking', c.tracking],
  ] as const
  return (
    <>
      <div className="live-heading">
        <h2>Session</h2>
        <span>Read only</span>
      </div>
      <p className="subnote">
        These settings come from the running assistant. Start a new session to change them.
      </p>
      <dl className="session-list">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{typeof v === 'string' ? v : v ? 'On' : 'Off'}</dd>
          </div>
        ))}
      </dl>
      <h3>Turn timings</h3>
      <Timing frame={frame} all />
      <p className="subnote">
        First audio includes the silence after speech. First token starts at the reply request.
      </p>
    </>
  )
}

export function LivePanel({
  stream,
  mode,
  setMode,
  selected,
  operationId,
  inspect,
  open,
  graph,
  robot,
}: Props) {
  const { frame, connection, paused } = stream
  const { data, operations } = frame
  if (!data)
    return (
      <div className="feed-empty" role="status">
        <Activity size={30} />
        <h2>{connection === 'disconnected' ? 'Connection lost' : frame.title}</h2>
        <p>
          {connection === 'stopped'
            ? 'The assistant closed the stream. Start it with --brain to open a new session.'
            : connection === 'disconnected'
              ? 'Waiting for the assistant to reconnect. Live readings are unavailable.'
              : 'Waiting for the first snapshot from the local assistant.'}
        </p>
      </div>
    )
  if (mode === 'Experiment') return <Session frame={frame} />
  const calls = modelCalls(frame)
  const recent = calls.filter((o) => !o.background)
  const background = calls.filter((o) => o.background)
  const rows = (list: Operation[]) =>
    list.map((call) => {
      const model = graph.find((n) => n.id === call.node)?.model
      return (
        <CallRow
          key={call.id}
          {...{ frame, call }}
          open={() => (call.model && model ? open(model, call.node, call.id) : inspect(call.node, call.id))}
        />
      )
    })
  if (mode === 'Inspect') {
    if (selected) {
      const { id, model } = selected
      const matches = [...operations, ...calls.filter((c) => c.id === -1)].filter(
        (o) => o.node === id || (id === 'vision' && o.links.includes('vision>llm')),
      )
      const call = matches.find((o) => o.id === operationId) ?? matches[0]
      return (
        <>
          <button className="feed-back" onClick={() => inspect()}>
            <ArrowLeft size={14} />
            All activity
          </button>
          <small>
            {regionsByNode.get(id)!.label} · {selected.name}
          </small>
          <h2>{action(id, data.config)}</h2>
          <p className="subnote">{selected.disabled ?? selected.summary}</p>
          {call ? (
            <CallDetails {...{ call, frame }} />
          ) : (
            <p className="subnote">
              {id === 'mic'
                ? data.turn.request || 'Waiting for an accepted request.'
                : 'No recent call to this stage.'}
            </p>
          )}
          {model && (
            <button className="primary open-net" onClick={() => open(model, id, call?.id)}>
              Explore network <ArrowUpRight size={15} />
            </button>
          )}
          <Sensors {...{ frame, robot, inspect }} />
          <p className="subnote">Source · {selected.source}</p>
        </>
      )
    }
    const activity = operations.filter((o) => !o.background)
    return (
      <>
        <div className="live-heading">
          <h2>Activity</h2>
          <span>{elapsed(frame.time)}</span>
        </div>
        <p className="subnote">Latest operations first. Select a row to freeze its details.</p>
        <div className="call-list">{rows(activity)}</div>
        {!activity.length && <p className="empty-turn">Waiting for a request.</p>}
        <div className="live-heading">
          <h3>Background</h3>
        </div>
        <div className="call-list">
          {rows([...background, ...operations.filter((o) => o.background && !o.model)])}
        </div>
        <Sensors {...{ frame, robot, inspect }} />
      </>
    )
  }
  return (
    <>
      {paused && (
        <div className="paused-note">
          <CircleDot size={15} />
          {connection === 'connected'
            ? 'View paused. The assistant is still running.'
            : 'Showing a saved moment from this session.'}
        </div>
      )}
      <Conversation frame={frame} />
      <section className="model-calls" aria-label="Recent model calls">
        <div className="live-heading">
          <h3>Model calls</h3>
          <button onClick={() => setMode('Inspect')}>
            All activity <ChevronRight size={14} />
          </button>
        </div>
        <div className="call-list">{rows([...recent.slice(0, 4), ...background.slice(0, 2)])}</div>
        {!calls.length && (
          <p className="subnote">Model inputs, outputs and timings will appear as each call runs.</p>
        )}
      </section>
      <Sensors {...{ frame, robot, inspect }} />
    </>
  )
}
