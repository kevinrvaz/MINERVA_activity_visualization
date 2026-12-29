import {
  Activity,
  BookOpen,
  ChevronRight,
  CircleHelp,
  FlaskConical,
  Grid2X2,
  Radio,
  ScanSearch,
  Settings2,
} from 'lucide-react'
import type { Mode } from '../types'
import { models } from '../data/models'
import { hasRecording } from '../data/cache'
import type { NetworkId } from '../pipeline/graph'
import { Dialog } from './Dialog'
import { palette } from '../data/bolt'

const fullName = 'Machine Intelligence for Natural Engagement, Reasoning, Vision, and Actioning'

const modes = [
  ['Learn', BookOpen],
  ['Experiment', FlaskConical],
  ['Inspect', ScanSearch],
] as const
const liveModes = [
  ['Learn', Radio, 'Overview'],
  ['Inspect', Activity, 'Activity'],
  ['Experiment', Settings2, 'Session'],
] as const
export function Header({
  live,
  mode,
  setMode,
  library,
  help,
  home,
}: {
  live?: boolean
  mode: Mode
  setMode: (v: Mode) => void
  library: () => void
  help: () => void
  home: () => void
}) {
  return (
    <header className="topbar">
      <button
        className="brand"
        onClick={home}
        aria-label="MINERVA Brain · return to pipeline"
        title={fullName}
      >
        <img src="./minerva.svg" alt="" />
        MINERVA Brain
      </button>
      <nav aria-label="Mode">
        {(live ? liveModes : modes).map(([name, Icon, label]) => (
          <button
            key={name}
            aria-pressed={mode === name}
            className={mode === name ? 'active' : ''}
            onClick={() => setMode(name)}
          >
            <Icon />
            {label ?? name}
          </button>
        ))}
      </nav>
      <div className="header-right">
        <button
          className="library-open"
          onClick={library}
          aria-label="Networks"
          title="Network library (L)"
        >
          <Grid2X2 />
          <span>Networks</span>
        </button>
        <button className="icon help" onClick={help} aria-label="Help" title="Help (?)">
          <CircleHelp />
        </button>
      </div>
    </header>
  )
}
const modelColors = [0, 1, 1, 1, 3, 3, 2, 1, 4]
export function Library({
  live,
  active,
  pick,
  close,
}: {
  live?: boolean
  active?: NetworkId
  pick: (model: NetworkId) => void
  close: () => void
}) {
  return (
    <Dialog title="Neural networks" close={close} wide>
      <div className="network-library">
        {(Object.keys(models) as NetworkId[]).map((model, i) => {
          const g = models[model]
          return (
            <button
              className={'library-entry' + (model === active ? ' selected' : '')}
              key={model}
              style={{ '--tint': palette[modelColors[i]] }}
              onClick={() => pick(model)}
            >
              <span className="mini-net">
                {[0, 1, 2].map((k) => (
                  <b key={k} />
                ))}
              </span>
              <span>
                <strong>{g.name}</strong>
                <small>
                  {g.family} · {hasRecording(model) ? 'Recorded example' : 'Simulation'}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
      <p className="subnote">
        {live
          ? 'Opening a network freezes the current readings. The diagrams use independent teaching examples.'
          : 'Explore any model independently. Choose the active recognizer and language model in Pipeline → Experiment.'}
      </p>
    </Dialog>
  )
}
export function Help({
  live,
  close,
  reduced,
  setReduced,
}: {
  live?: boolean
  close: () => void
  reduced: boolean
  setReduced: (v: boolean) => void
}) {
  return (
    <Dialog title="Explore MINERVA Brain" close={close}>
      <div className="article">
        <p>
          <strong>MINERVA</strong> stands for {fullName}.
        </p>
        <p>
          {live
            ? 'This is a read-only view of your local expressive_ai session.'
            : 'Choose a scenario from the title and press Play.'}{' '}
          Reasoning sits at the center, surrounded by the Memory ring. Vision, Hearing, Movement and Speech
          sit between Memory and the three blue arcs. When MINERVA speaks, bands on the arcs vibrate in time
          with each syllable. Louder syllables push them farther out.
        </p>
        <p>
          Drag the sphere to rotate it. Point to a region or its name to light it up. Click or tap to keep
          it highlighted and see its stages. The icons on the sphere match the list. Click empty space or
          press Esc to close it.
        </p>
        <p>
          Follow the orange pulse to see what travels between stages. The brightest path carries the main
          signal. Thinner paths support it, and dashes mark feedback. Past connections fade back to blue
          over three seconds.
        </p>
        <p>
          {live
            ? 'Pause view or open a network to freeze what you see. The assistant keeps running. Return with Esc, then use Go live to jump to the newest readings.'
            : 'In Learn, choose a network to pause the scenario and look inside. Pick Before or After to highlight that part of the network. Inspect values shows its numbers. Use the first link above the model name or press Esc to return and resume where you left off.'}
        </p>
        <p>
          {live
            ? 'Use Activity to inspect model inputs, results and timings. Session shows the actual settings.'
            : 'In Inspect, select a stage to follow its incoming and outgoing signals.'}{' '}
          Inside a network, choose a layer or attention head, or double-click a stage to expand its grid of
          numbers. Height shows magnitude. Mint is positive and purple is negative.
        </p>
        <p>
          Key labels cycles through regions, all 15 stage names and a clear view. Use Map for the routing
          diagram and Robot view for the nine motors.
        </p>
        <dl className="facts">
          {[
            ['Orbit', 'Drag'],
            ['Pan', 'Shift + drag or right drag'],
            ['Zoom', 'Scroll, pinch or + / −'],
            ['Rotate · reset', 'R · 0'],
            [live ? 'Step through a diagram' : 'Step through', '← / →'],
            [live ? 'Pause view or go live' : 'Play or pause', 'Space'],
            ['Expand view', 'F'],
            ['Brain presentation', 'C'],
            ['Network library', 'L'],
            ['Return or close', 'Esc'],
          ].map(([a, b]) => (
            <div key={a}>
              <dt>{a}</dt>
              <dd>{b}</dd>
            </div>
          ))}
        </dl>
        <label className="switch-row">
          Reduce motion
          <input
            type="checkbox"
            role="switch"
            checked={reduced}
            onChange={(e) => setReduced(e.target.checked)}
          />
        </label>
        <h3>{live ? 'What reaches the browser' : 'How this simulation works'}</h3>
        {live ? (
          <p>
            The local stream includes accepted words, replies, timings, audio levels and joint angles. Audio
            samples, images, ignored speech and private model reasoning stay out of the stream.
          </p>
        ) : (
          <p>
            These scripted turns follow the local expressive_ai pipeline. Views, waveforms, probabilities,
            gestures and timings are illustrative. The viewer never accesses your microphone, camera or
            robot.
          </p>
        )}
        <p>
          Network examples use scaled calculations. Separate ONNX recordings show YuNet on a checkerboard
          and Smart Turn on a pulsed chirp. No model weights are loaded.
        </p>
      </div>
    </Dialog>
  )
}
