import { useRef } from 'react'
import {
  ArrowRight,
  AudioLines,
  Bot,
  BrainCircuit,
  Camera,
  Captions,
  ChevronDown,
  ChevronRight,
  Compass,
  Database,
  Ear,
  Eye,
  Gauge,
  Keyboard,
  Mic,
  MessageSquareText,
  Move3D,
  Scan,
  ScanEye,
  ScanFace,
  Speech,
  Text,
  Timer,
  Volume2,
  Waves,
} from 'lucide-react'
import { action, atlas, caption, type RegionId, type SignalKind } from '../pipeline/atlas'
import type { BrainProps } from './BrainView'
import type { NodeId } from '../pipeline/graph'

const icons = {
  hearing: Ear,
  vision: Eye,
  movement: Move3D,
  memory: Database,
  understanding: BrainCircuit,
  speech: Speech,
}
const glyphs = { audio: AudioLines, text: Text, image: Scan, motion: Move3D, vector: Waves, score: Gauge }
const stages = {
  camera: Camera,
  vision: ScanEye,
  yunet: ScanFace,
  mic: Mic,
  vad: AudioLines,
  turn: Timer,
  asr: Captions,
  autonomy: Compass,
  motion: Move3D,
  robot: Bot,
  memory: Database,
  intent: MessageSquareText,
  llm: BrainCircuit,
  tts: Speech,
  speaker: Volume2,
}

export function StageIcon({ node, config }: Pick<BrainProps, 'config'> & { node: NodeId }) {
  const Icon = node === 'mic' && config.mic === 'typed' ? Keyboard : stages[node]
  return <Icon size={15} aria-hidden="true" />
}

type Props = Pick<
  BrainProps,
  'config' | 'nodes' | 'onPick' | 'live' | 'region' | 'step' | 'tour' | 'telemetry'
> & {
  choose: (id?: RegionId) => void
  preview: (id?: RegionId, member?: NodeId) => void
}

export function Regions({
  config,
  nodes,
  onPick,
  live,
  region,
  choose,
  preview,
  tour,
  step,
  telemetry,
}: Props) {
  const current = tour[step]
  const note = telemetry ? (telemetry.primary?.label ?? telemetry.title) : caption(current, config)
  const header = useRef<HTMLButtonElement | null>(null)
  return (
    <div
      className="region-map"
      role="group"
      aria-label="Brain regions"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && region) {
          e.preventDefault()
          header.current?.focus({ preventScroll: true })
          preview()
          choose()
        }
      }}
    >
      {[0, 3].map((start) => (
        <div key={start} className="region-side">
          {atlas.slice(start, start + 3).map(({ id, label, color, anchor, members }) => {
            const open = region === id
            const now = (!telemetry || !!telemetry.subject) && live.region.id === id
            const typed = id === 'hearing' && config.mic === 'typed'
            const Icon = typed ? Keyboard : icons[id]
            const name = typed ? 'Text input' : label
            const on = members.some((node) => live.lit.has(node) && !live.quietNodes?.has(node))
            return (
              <div
                key={id}
                className={'region' + (open ? ' open' : '') + (now ? ' current' : '') + (on ? ' lit' : '')}
                style={{ '--tint': color }}
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse')
                    preview(
                      id,
                      (e.target as Element).closest<HTMLElement>('[data-member]')?.dataset.member as
                        NodeId | undefined,
                    )
                }}
                onPointerLeave={() => preview()}
                onFocus={(e) => {
                  if (e.target.matches(':focus-visible'))
                    preview(id, e.target.dataset.member as NodeId | undefined)
                }}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) preview()
                }}
              >
                <button
                  ref={open ? header : undefined}
                  type="button"
                  className="region-title"
                  data-region={id}
                  data-anchor={now ? current.node : anchor}
                  aria-expanded={open}
                  aria-label={name}
                  aria-controls={open ? 'members-' + id : undefined}
                  onClick={() => {
                    preview()
                    choose(open ? undefined : id)
                  }}
                >
                  <Icon className="region-icon" strokeWidth={1.75} />
                  <span>{name}</span>
                  <ChevronDown className="disclosure" size={13} />
                </button>
                {now && <div className="region-caption">{note}</div>}
                {open && (
                  <div
                    className="members"
                    id={'members-' + id}
                    role="group"
                    aria-label={name + ' components'}
                  >
                    {members.map((node) => {
                      const n = nodes.find((item) => item.id === node)!
                      const status = live.status(node)
                      return (
                        <button
                          type="button"
                          key={node}
                          data-member={node}
                          className={live.lit.has(node) ? 'carrying' : ''}
                          aria-label={action(node, config) + ' · ' + n.name}
                          aria-description={n.disabled ?? status}
                          title={n.disabled ?? status + ' · ' + n.name}
                          onClick={() => onPick(node)}
                        >
                          <StageIcon node={node} config={config} />
                          <span>
                            {action(node, config)}
                            <small>
                              {n.name}
                              {n.disabled ? ' · Off' : ''}
                            </small>
                          </span>
                          <ChevronRight size={14} />
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}
      <div className="compact-caption">{note}</div>
    </div>
  )
}

function Glyph({ kind }: { kind: SignalKind }) {
  if (kind === 'image')
    return (
      <span className="pixel-glyph">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
    )
  if (kind === 'vector')
    return (
      <span className="vector-glyph">
        {[6, 12, 4, 9, 14, 6].map((h, i) => (
          <i key={i} style={{ height: h }} />
        ))}
      </span>
    )
  const Icon = glyphs[kind]
  return <Icon size={15} />
}

export function Packet({ live, step, tour }: Pick<Props, 'live' | 'step' | 'tour'>) {
  const s = live.signal
  const views = tour[step].views.length
  return (
    <div className="signal-packet" aria-hidden="true" data-kind={s?.kind}>
      {s && (
        <>
          <Glyph kind={s.kind} />
          <span className="packet-name">
            {s.kind === 'image' && views > 1 ? views + ' views' : s.label}
          </span>
          <ArrowRight className="packet-direction" size={13} strokeWidth={2.5} />
        </>
      )}
    </div>
  )
}
