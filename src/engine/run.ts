import { isGemma } from '../data/bolt'
import type { ExecutionTrace, ModelGraph, StageTrace, Tensor, Matrix, FrameInput, Settings } from '../types'
import {
  add,
  avg,
  demoSignal,
  gelu,
  hash,
  linear,
  list,
  matrix,
  norm,
  sigmoid,
  softmax,
  tensor,
  vector,
  weights,
  words,
} from './math'
import { runGemma, width, tokenStage, tokenize, attention } from './transformer'

const trace = (detail: string, ...tensors: Tensor[]): StageTrace => ({ detail, tensors })
const grid = (name: string, x: Matrix, detail: string, ...others: Tensor[]) =>
  trace(detail, tensor(name, x), ...others)
function result(names: string[], scores: number[], detail: string): StageTrace {
  return {
    ...trace(detail, vector('Probabilities', scores)),
    choices: scores.map((value, i) => ({ name: names[i], value })),
  }
}

// A small shared transformer stack. The selected head changes the slice we
// expose, never the calculation of the remaining heads or downstream layers.
function stack(
  input: Matrix,
  count: number,
  heads: number,
  layer: number,
  head: number,
  seed: number,
  causal = false,
  context?: Matrix,
) {
  const width = input[0].length
  let x = input,
    selected!: StageTrace,
    mlp!: StageTrace
  for (let i = 1; i <= count; i++) {
    const h = x.map(norm),
      k = (context ?? x).map(norm)
    const combined: Matrix = h.map(() => [])
    let key = seed + 9539 * i
    for (let a = 0; a < heads; a++) {
      const project = (rows: Matrix) => {
        const W = weights(key++, rows[0].length, 3)
        return rows.map((row) => linear(row, W))
      }
      const queries = project(h),
        keys = project(k),
        values = project(k)
      const { out, probabilities } = attention(queries, keys, values, Infinity, 1 / Math.sqrt(3), causal)
      out.forEach((row, j) => combined[j].push(...row))
      if (i === layer && a === head)
        selected = grid(
          'Attention weights',
          probabilities,
          'Layer ' + i + ' of ' + count + ' · head ' + (a + 1) + ' of ' + heads,
          tensor('Queries', queries),
          tensor('Keys', keys),
          tensor('Values', values),
          tensor('Context', out),
          tensor('Layer input', x),
        )
    }
    const projection = weights(key++, heads * 3, width)
    const after = x.map((row, j) => norm(add(row, linear(combined[j], projection), 0.36)))
    const up = weights(key++, width, width * 2),
      down = weights(key++, width * 2, width)
    const hidden = after.map((row) => linear(row, up).map(gelu))
    x = after.map((row, j) => norm(add(row, linear(hidden[j], down), 0.35)))
    if (i === layer)
      mlp = grid(
        'Hidden features',
        hidden,
        'Selected block · two projections',
        tensor('Residual input', after),
        tensor('Residual output', x),
      )
  }
  return { output: x, selected, mlp }
}

function image(s: Settings, frame?: FrameInput) {
  const pixels = frame
    ? frame.pixels.map((row) => row.map((n) => Math.min(1, n * s.gain)))
    : matrix(18, 18, (i, j) =>
        Math.min(
          1,
          (0.12 +
            0.19 * (i > 11 ? 1 : 0) +
            0.6 * Math.exp(-0.12 * ((j - s.x * 17) ** 2 + (i - s.y * 17) ** 2)) +
            0.05 * Math.cos(i + j)) *
            s.gain,
        ),
      )
  const patch = matrix(
    36,
    9,
    (i, j) => pixels[Math.floor(i / 6) * 3 + Math.floor(j / 3)][(i % 6) * 3 + (j % 3)],
  )
  const W = weights(s.seed, 9, 12)
  const x = patch.map((row, i) => linear(row, W).map((v, j) => v + 0.2 * Math.sin((i + 1) * (j + 1))))
  const features = stack(x, 16, 12, s.layer, s.head, s.seed)
  // Pooling reads the final block, regardless of which layer is being inspected.
  features.mlp.tensors.push(tensor('Final patch features', features.output))
  const pool = matrix(4, 12, (i, j) =>
    avg(
      list(
        9,
        (k) => features.output[(Math.floor(i / 2) * 3 + Math.floor(k / 3)) * 6 + (i % 2) * 3 + (k % 3)][j],
      ),
    ),
  )
  const projector = weights(s.seed + 18, 12, width)
  return [
    grid(
      'Brightness',
      pixels,
      frame ? frame.name + ' illustration · 18 × 18 grayscale' : '18 × 18 generated pixels',
    ),
    grid('Patch vectors', x, '3 × 3 example patches', tensor('Flattened pixels', patch)),
    features.selected,
    features.mlp,
    grid('Pooled vectors', pool, 'Four spatial regions'),
    grid(
      'Visual tokens',
      pool.map((x) => linear(norm(x), projector)),
      '4 tokens × ' + width + ' demo dimensions',
      tensor('Projector weights', projector),
    ),
  ]
}
function voice(s: Settings) {
  const { tokens, ids } = tokenize(s.prompt)
  const original = tokens.map((t) => weights(hash(t), 1, 8).flat())
  const bert = stack(original, 12, 12, s.layer, s.head, s.seed)
  const x = bert.output
  const duration = x.map((row) => 1 + Math.round(4 * sigmoid(row[0] * s.gain)))
  const frames = x.flatMap((v, i) => list(duration[i], () => v))
  const pitch = frames.map((v) => [
    s.machine ? 175 : 135 + Math.abs(v[1]) * 47 * s.gain,
    sigmoid(v[4] / s.temperature),
  ])
  let phase = 0
  const audio = pitch.map(([hz, amp]) =>
    list(12, () => Math.sin((phase += (2 * Math.PI * hz) / 2500)) * amp),
  )
  return {
    tokens,
    stages: [
      tokenStage(tokens, ids),
      grid(
        'Context vectors',
        x,
        bert.selected.detail,
        ...bert.selected.tensors,
        tensor('Word features', original),
      ),
      grid('Expanded features', frames, frames.length + ' frames', vector('Duration', duration)),
      grid('Pitch and envelope', pitch, 'Pitch in Hz · relative amplitude'),
      grid('Waveform', audio, 'Illustrative tone · 12 samples per frame'),
    ],
  }
}
function detect(spectrum: Matrix, s: Settings) {
  let x = spectrum
  const layers: Tensor[] = []
  for (let i = 0; i < 4; i++) {
    const filter = weights(s.seed + 241 * i, x[0].length * 3, 8)
    x = x.map((row, j) =>
      linear([x[j - 1] ?? row, row, x[j + 1] ?? row].flat(), filter).map((v) => Math.max(0, v)),
    )
    layers.push(tensor('Convolution ' + (i + 1), x))
  }
  let h = list(8, () => 0),
    c = h
  const w = weights(s.seed + 249, 16, 32)
  const cells: Matrix = []
  const history = x.map((row) => {
    const g = linear([...row, ...h], w)
    c = c.map((v, j) => v * sigmoid(g[j] + 1) + sigmoid(g[j + 8]) * Math.tanh(g[j + 16]))
    h = c.map((v, j) => sigmoid(g[j + 24]) * Math.tanh(v))
    cells.push(c)
    return h
  })
  const score = history.map((row) => sigmoid(12 * avg(row.map((v) => Math.max(0, v))) - 0.6))
  const p = score.at(-1)!
  return [
    trace('Four example convolution maps', ...layers),
    grid(
      'Hidden state',
      history,
      'Eight demo memory cells',
      tensor('Cell state', cells),
      tensor('Gate weights', w),
    ),
    {
      ...result(['Speech', 'Silence'], [p, 1 - p], 'Latest frame · demo confidence'),
      tensors: [vector('Speech over time', score)],
    },
  ]
}
function sound(g: ModelGraph, s: Settings) {
  const samples = demoSignal(s.prompt, s.x, s.y, s.gain)
  const spectrum = matrix(12, 8, (i, j) => {
    const x = list(16, (k) => (samples[i * 8 + k] ?? 0) * (0.5 - 0.5 * Math.cos((Math.PI * k) / 8)))
    const real = x.reduce((a, v, k) => a + v * Math.cos((Math.PI * k * j) / 8), 0)
    const imag = x.reduce((a, v, k) => a + v * Math.sin((Math.PI * k * j) / 8), 0)
    return Math.log1p(real ** 2 + imag ** 2)
  })
  const stages = [
    trace('96 synthetic samples · two tones', vector('Waveform', samples)),
    grid('Frequency energy', spectrum, '12 windows × 8 frequency bins'),
  ]
  if (g.id === 'silero') return [...stages, ...detect(spectrum, s)]
  const cohere = g.id === 'cohere'
  const encoder = stack(spectrum, cohere ? 48 : 24, cohere ? 8 : 16, s.layer, s.head, s.seed)
  encoder.selected.tensors.push(tensor('Encoder output', encoder.output))
  stages.push(encoder.selected)
  const w = weights(53, 8, 12)
  const min = Math.min(...w.flat()),
    delta = (Math.max(...w.flat()) - min) / 15
  const restored = cohere ? w.map((row) => row.map((v) => min + delta * Math.round((v - min) / delta))) : w
  const features = encoder.output.map((x) => linear(x, restored).map(gelu))
  stages.push(
    cohere
      ? grid(
          'Restored weights',
          restored,
          '16 levels · illustrative quantization',
          tensor('Original weights', w),
          tensor('Acoustic features', features),
        )
      : grid('Acoustic features', features, '12 demo features', tensor('Projection', w)),
  )
  const text = weights(92, 12, 3)
  const decoder = stack(
    cohere ? text : [...features, ...text],
    cohere ? 8 : 28,
    cohere ? 8 : 16,
    s.decoderLayer,
    s.decoderHead,
    s.seed + 1200,
    !cohere,
    cohere ? features : undefined,
  )
  stages.push(decoder.selected)
  const candidates = [
    ...new Set([...words(s.prompt).filter((t) => /\p{L}/u.test(t)), 'hello', 'room', 'yes', 'world']),
  ].slice(0, 4)
  const logits = linear(decoder.output.at(-1)!, weights(21, 12, 4))
  const wordsOut = result(
    candidates,
    softmax(logits, s.temperature),
    'Four demo candidates · synthetic audio',
  )
  wordsOut.tensors.push(vector('Logits', logits))
  stages.push(wordsOut)
  return stages
}
export function run(graph: ModelGraph, s: Settings): ExecutionTrace {
  const frames = s.includeFrames ? (s.frames ?? []) : []
  if (isGemma(graph.id)) {
    // Both E4B examples share the demo vision tower. Its four projected rows
    // per image enter the decoder in capture order, before the text.
    const visionSettings = { ...s, layer: 1, head: 0, seed: 7, gain: s.visionGain ?? 1 }
    const images = frames.map((frame) => ({
      name: frame.name,
      rows: image(visionSettings, frame).at(-1)!.tensors[0].values,
    }))
    return runGemma(graph, s, images)
  }
  const base = {
    version: 1,
    model: graph.id,
    kind: 'simulation',
    input: s.prompt,
    tokens: [] as string[],
  } as const
  if (graph.id === 'kokoro') return { ...base, ...voice(s) }
  if (graph.id === 'vision') return { ...base, stages: image(s, frames[s.frameIndex]) }
  if (['qwen-asr', 'cohere', 'silero'].includes(graph.id)) return { ...base, stages: sound(graph, s) }
  throw Error('This network requires its recorded example.')
}
