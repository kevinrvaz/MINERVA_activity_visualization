import { useMemo } from 'react'
import {
  ArrowRight,
  Bot,
  Box,
  ChevronRight,
  CircleHelp,
  Cpu,
  RotateCcw,
  ScanSearch,
  UserRound,
} from 'lucide-react'
import {
  asrName,
  canStream,
  connections,
  effects,
  initial,
  type Config,
  type NetworkId,
  type Node,
  type NodeId,
} from '../pipeline/graph'
import { poseAt, scenarios, voiceRequired, type Scenario, type Step } from '../pipeline/tour'
import { activity } from '../pipeline/atlas'
import { solve } from '../robot/kinematics'
import type { LiveFrame } from '../live/model'
import { Frame, Waveform } from './Signal'
import { Range } from './Range'
import { models } from '../data/models'

export type SettingsProps = {
  config: Config
  change: (v: Config) => void
  scenario: Scenario
  choose: (s: Scenario) => void
}
export function Experiment({ config: c, change, scenario, choose }: SettingsProps) {
  const typed = c.mic === 'typed'
  function field<K extends keyof Config>(
    key: K,
    label: string,
    options: Record<string, string>,
    disabled = false,
  ) {
    return (
      <label className="setting">
        <span>{label}</span>
        <select
          aria-label={label}
          disabled={disabled}
          value={String(c[key])}
          onChange={(e) => change({ ...c, [key]: e.target.value })}
        >
          {Object.entries(options).map(([value, title]) => (
            <option key={value} value={value}>
              {title}
            </option>
          ))}
        </select>
      </label>
    )
  }
  function toggle(key: keyof Config, label: string, disabled = false) {
    return (
      <label className={'switch-row' + (disabled ? ' muted' : '')}>
        {label}
        <input
          type="checkbox"
          role="switch"
          disabled={disabled}
          checked={!disabled && !!c[key]}
          onChange={(e) => change({ ...c, [key]: e.target.checked })}
        />
      </label>
    )
  }
  return (
    <>
      <div className="panel-top">
        <h2>Experiment</h2>
        <button className="subtle" onClick={() => change(initial)}>
          <RotateCcw size={13} /> Defaults
        </button>
      </div>
      <p className="subnote">Change the route and replay the example.</p>
      <div className="settings">
        <label className="setting">
          <span>Scenario</span>
          <select
            aria-label="Scenario"
            value={scenario.id}
            onChange={(e) => choose(scenarios.find((s) => s.id === e.target.value)!)}
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        {field('mic', 'Input', {
          reachy: 'Reachy microphone',
          local: 'Computer microphone',
          typed: 'Typed prompt',
        })}
        {voiceRequired(scenario.id) && (
          <small>This scenario uses speech. Selecting typed input opens the room scan.</small>
        )}
        {field('asr', 'Recognition', { 'qwen-asr': 'Qwen3-ASR 1.7B', cohere: 'Cohere 2.0 · 4-bit' }, typed)}
        {field('llm', 'Language model', { gemma4: 'Gemma 4 E4B', 'bolt-e4b': 'Nemotron Bolt E4B' })}
        {field('voice', 'Voice', effects)}
        <Range
          name="Speech gain"
          min={0}
          max={12}
          step={1}
          value={c.gain}
          format={(v) => '+' + v + ' dB'}
          onChange={(gain) => change({ ...c, gain })}
        />
        <div className="switches">
          {toggle('wake', 'Require wake word', typed)}
          {toggle('smart', 'Smart Turn', typed)}
          {toggle('streaming', 'Streaming ASR', typed || c.asr !== 'qwen-asr')}
          {toggle('interrupt', 'Allow interruptions', typed)}
          {toggle('emotions', 'Emotions & antennas')}
          {toggle('autonomy', 'Autonomous motion')}
          {toggle('tracking', 'Face tracking', !c.autonomy)}
        </div>
        <p className="subnote">
          {typed
            ? 'Speech recognition is bypassed. Voice-only scenarios restore the microphone.'
            : canStream(c)
              ? 'Qwen streams after four seconds. Try the reasoning example.'
              : asrName(c) + ' waits for the full utterance.'}{' '}
          Changes affect this simulation only.
        </p>
      </div>
    </>
  )
}

function Data({ label, value }: { label: string; value: string }) {
  return (
    <div className="signal-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}
export function OpenNetwork({ model, open }: { model: NetworkId; open: (id: NetworkId) => void }) {
  return (
    <button className="outlined wide open-net" onClick={() => open(model)}>
      <Cpu size={17} />
      <span>Explore {models[model].name}</span>
      <ChevronRight size={16} />
    </button>
  )
}
type InfoProps = {
  node: Node
  step: Step
  config: Config
  progress: number
  open: (model: NetworkId) => void
}
export function Learn({
  node,
  step: s,
  config: c,
  progress,
  open,
  inspect,
  about,
}: InfoProps & { inspect: () => void; about: () => void }) {
  const speaking = s.node === 'tts' || s.node === 'speaker'
  const audio = s.node === 'mic' || s.node === 'vad' || s.node === 'asr' || s.node === 'turn' || speaking
  const say = speaking || s.node === 'llm' || s.node === 'memory'
  const showFrames = s.views.length > 0 && ['camera', 'vision', 'llm', 'motion'].includes(s.node)
  return (
    <>
      <h2>{s.title}</h2>
      <p className="explanation">{s.detail}</p>
      <div className="panel-content">
        <div className="section-label">
          {say ? 'Assistant reply' : 'User request'}
          <span className="minor">{say ? 'MINERVA' : c.mic === 'typed' ? 'Text' : 'Voice'}</span>
        </div>
        <div className="utterance">
          {say ? <Bot /> : <UserRound />}
          <span>{say ? s.reply : s.request}</span>
        </div>
        {audio && (c.mic !== 'typed' || speaking) && (
          <Waveform
            input={say ? s.reply : s.request}
            output={speaking}
            progress={progress}
            color={node.color}
            gain={s.node === 'speaker' ? c.gain : 0}
            rate={s.node === 'tts' ? 24 : 16}
          />
        )}
        {showFrames && (
          <>
            <div className="section-label">
              Camera views<span className="minor">Illustration</span>
            </div>
            <div className="frames">
              {s.views.map((v) => (
                <Frame key={v} view={v} />
              ))}
            </div>
          </>
        )}
        <div className="readout" style={{ '--tint': s.trouble ? '#ff997c' : node.color }}>
          {s.node === 'mic' && c.mic !== 'typed' ? (
            <>
              <Data label="Source" value={node.input} />
              <Data label="Audio format" value="Mono · float32" />
            </>
          ) : (
            <Data label={s.trouble ? 'Recovery' : 'Output'} value={s.result} />
          )}
          <Data label="Signal" value={node.output} />
        </div>
        {s.model ? (
          <OpenNetwork model={s.model} open={open} />
        ) : (
          <button className="outlined wide" onClick={inspect}>
            <ScanSearch size={15} />
            Inspect {node.name}
            <ChevronRight size={15} />
          </button>
        )}
        <button className="about" onClick={about}>
          <CircleHelp size={13} /> How this simulation works
        </button>
      </div>
    </>
  )
}

export function Inspect({
  node,
  step,
  config,
  nodes,
  open,
  select,
  back,
}: InfoProps & { nodes: Node[]; select: (id: NodeId) => void; back: () => void }) {
  const edges = connections(config)
  const live = activity(step)
  function links(out: boolean) {
    const routes = edges.filter((e) => (out ? e.from : e.to) === node.id)
    if (!routes.length) return null
    return (
      <>
        <div className="section-label">{out ? 'Outgoing signals' : 'Incoming signals'}</div>
        <div className="links">
          {routes.map((e) => {
            const target = nodes.find((n) => n.id === (out ? e.to : e.from))!
            const key = e.from + '>' + e.to
            const role = step.links.includes(key) ? live.role(key) : undefined
            return (
              <button
                key={e.from + e.to}
                data-flow={role}
                onClick={() => select(target.id)}
                style={{ '--tint': target.color }}
              >
                <i />
                <span>{target.name}</span>
                <small>
                  {e.label}
                  {role && (
                    <em>
                      {role === 'primary' ? 'Main signal' : role === 'support' ? 'Supporting' : 'Feedback'}
                    </em>
                  )}
                </small>
                <ChevronRight size={13} />
              </button>
            )
          })}
        </div>
      </>
    )
  }
  return (
    <>
      <div className="panel-top">
        <span className="eyebrow">
          <ScanSearch size={16} /> Inspector
        </span>
        <button className="subtle" onClick={back}>
          Walkthrough <ArrowRight size={13} />
        </button>
      </div>
      <h2 className="inspect-title">{node.name}</h2>
      <p className="explanation">{node.summary}</p>
      <div className="readout" style={{ '--tint': node.color }}>
        <Data label="Status" value={node.disabled ?? live.status(node.id)} />
        <Data label="Input" value={node.input} />
        <Data label="Output" value={node.output} />
        {node.id === step.node && <Data label="Example" value={step.result} />}
      </div>
      {node.model && <OpenNetwork model={node.model} open={open} />}
      {links(false)}
      {links(true)}
      <div className="section-label">Implementation</div>
      <code className="location">{node.source}</code>
      <div className="section-label">Rerun dashboard</div>
      <p className="subnote">
        The Python assistant records camera, microphone, voice activity, joint telemetry and latency
        alongside logs. Walkthrough speed is illustrative.
      </p>
      {step.history.length > 0 && (
        <>
          <div className="section-label">Delivered sentences</div>
          {step.history.map((line, i) => (
            <p key={i} className="subnote">
              {line}
            </p>
          ))}
        </>
      )}
    </>
  )
}

export function RobotPanel({
  telemetry,
  step,
  progress,
  config,
  cutaway,
  setCutaway,
}: {
  step: Step
  progress: number
  config: Config
  telemetry?: LiveFrame
  cutaway: boolean
  setCutaway: (x: boolean) => void
}) {
  const measured = telemetry?.measured
  const p = useMemo(
    () => (telemetry ? step.to : poseAt(step, progress, config)),
    [step, progress, config, telemetry],
  )
  const motors = useMemo(() => (measured ? measured.joints.slice(1, 7) : solve(p).motors), [p, measured])
  if (telemetry && !measured)
    return (
      <>
        <h2>Motor data unavailable</h2>
        <p className="subnote">
          The model will appear when Reachy reports a fresh pose and all nine motor positions.
        </p>
      </>
    )
  function meter(name: string, v: number, max = 90) {
    return (
      <div key={name} className="motor">
        <span>{name}</span>
        <div>
          <b
            style={{
              width: Math.min(50, (Math.abs(v) / max) * 50) + '%',
              left: v < 0 ? 'auto' : '50%',
              right: v < 0 ? '50%' : 'auto',
            }}
          />
        </div>
        <output>{(Math.abs(v) < 0.05 ? 0 : v).toFixed(1)}°</output>
      </div>
    )
  }
  return (
    <>
      <h2>{measured ? 'Measured pose' : step.title}</h2>
      <p className="subnote">
        {measured
          ? 'Reachy reports head position in millimeters and angles in degrees. Neck yaw is relative to the body.'
          : step.detail}
      </p>
      <label className="switch-row cutaway">
        <span>
          <Box size={16} />
          Hide outer shell
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={cutaway}
          onChange={(e) => setCutaway(e.target.checked)}
        />
      </label>
      <div className="section-label">
        Head pose <small>{measured ? 'From Reachy' : 'Simulated'}</small>
      </div>
      <div className="pose-values">
        {(['yaw', 'pitch', 'roll', 'x', 'y', 'z'] as const).map((k, i) => (
          <div key={k}>
            <small>{i === 0 ? 'Neck yaw' : k}</small>
            <strong>
              {p[k].toFixed(1)}
              {i < 3 ? '°' : ' mm'}
            </strong>
          </div>
        ))}
      </div>
      <div className="section-label">
        Motor positions <small>9 joints</small>
      </div>
      <div className="motors">
        {meter('Body yaw', p.body)}
        {motors.map((v, i) => meter('Stewart ' + (i + 1), v))}
        {meter('Left antenna', p.left, 180)}
        {meter('Right antenna', p.right, 180)}
      </div>
      <p className="subnote">
        {measured
          ? 'All nine angles come from the robot’s joint sensors.'
          : 'The six arm angles are solved from the target head pose. Each rod stays 85 mm long.'}
      </p>
    </>
  )
}
