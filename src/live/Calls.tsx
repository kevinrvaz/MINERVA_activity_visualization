import { ArrowUpRight, ChevronRight, Radio, Timer } from 'lucide-react'
import { nodes, type NetworkId, type NodeId } from '../pipeline/graph'
import { StageIcon } from '../brain/Regions'
import { callText, duration, modelCalls, type LiveFrame, type Operation } from './model'
import type { Stream } from './stream'
import { FeedStatus } from './Controls'

export function CallDuration({ call, frame }: { call: Operation; frame: LiveFrame }) {
  const ms = Math.max(0, (call.endMs ?? frame.time) - call.startMs)
  return (
    <span className="call-time" data-status={call.status}>
      {call.status === 'running' ? <b /> : null}
      {call.status === 'failed' ? 'Failed' : call.status === 'cancelled' ? 'Cancelled' : duration(ms)}
    </span>
  )
}

export function CallRow({ frame, call, open }: { frame: LiveFrame; call: Operation; open: () => void }) {
  const c = frame.data!.config
  const name = call.model.includes('cohere') ? 'Cohere Transcribe 2' : call.model
  return (
    <button className="call-row" data-node={call.node} data-background={call.background} onClick={open}>
      <i>
        <StageIcon node={call.node} config={c} />
      </i>
      <span>
        <strong>{call.label}</strong>
        <small>{name || call.output || call.input || 'Stage activity'}</small>
      </span>
      <CallDuration {...{ call, frame }} />
      {call.model ? <ArrowUpRight size={14} /> : <ChevronRight size={14} />}
    </button>
  )
}

export function CallDetails({ call, frame }: { call: Operation; frame: LiveFrame }) {
  const { input, output } = callText(call, frame.data!)
  return (
    <div className="call-detail">
      <div>
        <strong>{call.label}</strong>
        <Timer size={13} />
        <CallDuration {...{ call, frame }} />
      </div>
      {call.model && <small>{call.model}</small>}
      <dl>
        {input && (
          <>
            <dt>Input</dt>
            <dd>{input}</dd>
          </>
        )}
        <dt>Output</dt>
        <dd>{output}</dd>
      </dl>
      {call.links.includes('vision>llm') && (
        <p className="subnote">
          Ollama reports a single duration for the images and reply. Encoder timing is unavailable.
        </p>
      )}
    </div>
  )
}

export type LiveInspection = { stream: Stream; operationId?: number; goLive: () => void }

export function ObservedCall({
  inspection,
  origin,
  id,
}: {
  inspection: LiveInspection
  origin: NodeId
  id: NetworkId
}) {
  const { stream, operationId, goLive } = inspection
  const { frame } = stream
  const configured = frame.data && nodes(frame.data.config).find((n) => n.id === origin)?.model === id
  const calls = configured
    ? modelCalls(frame).filter((o) =>
        origin === 'vision' ? o.links.includes('vision>llm') : o.node === origin,
      )
    : []
  const call = calls.find((o) => o.id === operationId) ?? calls[0]
  return (
    <>
      <section className="observed-call" aria-label="Observed model call">
        <div className="feed-line">
          <FeedStatus stream={stream} />
          <button onClick={goLive}>
            <Radio size={15} />
            Go live
          </button>
        </div>
        {call ? (
          <CallDetails {...{ call, frame }} />
        ) : (
          <p className="subnote">
            {!frame.data
              ? 'Waiting for the assistant.'
              : configured
                ? 'No recent call to this network in the captured activity.'
                : 'This model is outside the current session configuration.'}
          </p>
        )}
      </section>
      <div className="example-separator">Teaching diagram</div>
      <p className="subnote example-note">
        The diagram uses an independent example. Live layer values are unavailable.
      </p>
    </>
  )
}
