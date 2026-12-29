import type { ExecutionTrace, Matrix, ModelGraph, Settings, StageTrace } from '../types'
import { layerInfo } from '../data/bolt'
import {
  add,
  dot,
  gelu,
  hash,
  linear,
  list,
  matrix,
  mul,
  norm,
  percent,
  rng,
  softmax,
  tensor,
  top,
  weights,
  words,
} from './math'

export const width = 32
const pleWidth = 8,
  heads = 8
const lexicon =
  'a an the bright open clear keys camera desk sofa left center right room can see on it they I your table here robot eyes and .'.split(
    ' ',
  )

// Procedural token rows keep the example small and give repeated tokens the same embedding.
export function tokenize(prompt: string) {
  const tokens = words(prompt)
  const ids = tokens.map((t) => hash(t) % 32768)
  return { tokens, ids }
}
function embed(token: string, seed: number, d = width) {
  const random = rng(hash(token) ^ seed)
  return list(d, () => (random() - 0.5) * Math.sqrt(12))
}
export function tokenStage(tokens: string[], ids: number[]): StageTrace {
  return {
    tensors: [
      tensor(
        'Token IDs',
        ids.map((x) => [x]),
        [ids.length],
      ),
    ],
    detail: tokens.length + ' demo tokens · word and punctuation split',
  }
}
export function predict(tokens: string[], states: Matrix, s: Settings, tied?: Matrix): StageTrace {
  const vocab = [...new Set([...lexicon, ...tokens])]
  // Tie the text embedding table to the output projection.
  const embeddings = vocab.map((t) => tied?.[tokens.indexOf(t)] ?? embed(t, s.seed, states[0].length))
  const logits = states.map((x) => {
    const h = norm(x)
    return embeddings.map((e) => 30 * Math.tanh(dot(e, h) / (30 * Math.sqrt(h.length))))
  })
  const probs = logits.map((row) => softmax(row, s.temperature))
  const last = probs.at(-1)!
  const choices = top(last, 6).map((i) => ({ name: vocab[i], value: last[i] }))
  return {
    tensors: [
      tensor('Probabilities', probs),
      tensor('Logits', logits),
      tensor('Final hidden states', states),
    ],
    detail:
      choices[0].name + ' · ' + percent(choices[0].value) + ' of ' + vocab.length + ' demo candidates',
    choices,
  }
}
export function rotate(x: number[], pos: number, full: boolean) {
  const size = full ? x.length / 4 : x.length
  const base = full ? 1000000 : 10000
  const a = x.slice()
  for (let j = 0; j < size / 2; j++) {
    const angle = pos / base ** ((2 * j) / x.length),
      c = Math.cos(angle),
      s = Math.sin(angle)
    const k = j + x.length / 2
    a[j] = c * x[j] - s * x[k]
    a[k] = s * x[j] + c * x[k]
  }
  return a
}
export function attention(
  query: Matrix,
  keys: Matrix,
  values: Matrix,
  window = Infinity,
  scale = 1,
  causal = true,
) {
  const scores = matrix(query.length, keys.length, (i, j) =>
    causal && (j > i || i - j >= window) ? -Infinity : dot(query[i], keys[j]) * scale,
  )
  const probabilities = scores.map((row) => softmax(row))
  const out = probabilities.map((row) => {
    const y = Array<number>(values[0].length).fill(0)
    for (let k = 0; k < row.length; k++)
      if (row[k]) for (let j = 0; j < y.length; j++) y[j] += row[k] * values[k][j]
    return y
  })
  return { probabilities, out }
}
export function runGemma(
  graph: ModelGraph,
  s: Settings,
  images: { name: string; rows: Matrix }[] = [],
): ExecutionTrace {
  const text = tokenize(s.prompt)
  const names = images.flatMap(({ name, rows }) => rows.map((_, i) => name + ' ' + (i + 1)))
  const prefix = images.flatMap(({ rows }) => rows)
  const tokens = [...names, ...text.tokens]
  const ids = [...names.map((_, i) => 32768 + i), ...text.ids]
  const count = tokens.length
  const original = [...prefix, ...text.tokens.map((t) => embed(t, s.seed))]
  let states = original
  const path: Matrix = [original[Math.min(s.token, count - 1)]]
  const stages: StageTrace[] = [
    tokenStage(tokens, ids),
    { tensors: [tensor('Token vectors', original)], detail: count + ' rows × 32 demo dimensions' },
  ]
  const cache = new Map<number, { keys: Matrix[]; values: Matrix[] }>()
  for (let l = 1; l <= graph.layers!; l++) {
    const info = layerInfo(graph.id, l),
      dim = info.full ? 8 : 4
    let n = s.seed * 19661 + 1013 * l
    const w = (out: number, d = width) => weights(n++, d, out)
    const xs = states.map(norm)
    // Keep each projection independent of whether its K/V pair is reused.
    const qW = w(heads * dim),
      kW = w(info.heads * dim),
      vW = w(info.heads * dim),
      oW = w(width, heads * dim)
    const q = xs.map((x) => linear(x, qW))
    const project = (mat: Matrix, isValue = false) =>
      list(info.heads, (h) => {
        const rows = mat.slice(h * dim, (h + 1) * dim)
        return xs.map((x, i) => {
          const e = norm(linear(x, rows))
          return isValue ? e : rotate(e, i, info.full)
        })
      })
    let kv = cache.get(info.source)
    if (!kv) {
      kv = { keys: project(kW), values: project(vW, true) }
      if (l === 23 || l === 24) cache.set(l, kv)
    }
    const joined: Matrix = list(count, () => [])
    for (let h = 0; h < heads; h++) {
      const index = Math.floor((h * info.heads) / heads)
      const queries = q.map((x, i) => rotate(norm(x.slice(h * dim, (h + 1) * dim)), i, info.full))
      const keys = kv.keys[index],
        values = kv.values[index]
      const { out, probabilities } = attention(queries, keys, values, info.full ? Infinity : s.window)
      out.forEach((y, i) => joined[i].push(...y))
      if (l === s.layer && h === s.head) {
        stages[2] = {
          detail: info.type + ' · ' + (info.shared ? 'K/V from layer ' + info.source : 'K/V computed here'),
          tensors: [
            tensor('Attention weights', probabilities),
            tensor('Queries', queries),
            tensor('Keys', keys),
            tensor('Values', values),
            tensor('Context', out),
            tensor('Residual input', states),
          ],
        }
      }
    }
    const after = states.map((x, i) => add(x, norm(linear(joined[i], oW)), s.gain))
    const middle = 128
    const gate = w(middle),
      up = w(middle),
      down = w(width, middle)
    const widened = after.map((x) => {
      const h = norm(x)
      return mul(linear(h, gate).map(gelu), linear(h, up))
    })
    const mlp = after.map((x, i) => add(x, norm(linear(widened[i], down))))
    const projection = w(pleWidth),
      pGate = w(pleWidth),
      pOut = w(width, pleWidth)
    const perLayer = original.map((x, i) =>
      add(embed(tokens[i], s.seed + l * 2729, pleWidth), norm(linear(x, projection))).map(
        (v) => v / Math.SQRT2,
      ),
    )
    const update = mlp.map((x, i) => mul(linear(x, pGate).map(gelu), perLayer[i]))
    states = mlp.map((x, i) => add(x, norm(linear(update[i], pOut))))
    path.push(states[Math.min(s.token, count - 1)])
    if (l === s.layer) {
      stages[3] = {
        detail: '32 → ' + middle + ' → 32 demo features',
        tensors: [
          tensor('Gated features', widened),
          tensor('Attention residual', after),
          tensor('MLP residual', mlp),
          tensor('Down projection weights', down),
          tensor('Gate weights', gate),
          tensor('Up projection weights', up),
        ],
      }
      stages[4] = {
        detail: 'Layer ' + l + ' · 8 extra features per token',
        tensors: [
          tensor('Layer output', states),
          tensor('Layer embeddings', perLayer),
          tensor('Gated input', update),
          tensor(
            'Residual change',
            states.map((row, i) => add(row, mlp[i], -1)),
          ),
        ],
      }
    }
  }
  stages[4].tensors.push(tensor('All layers · token ' + s.token, path.slice(1)))
  // The visual rows supply context, never output vocabulary entries.
  stages[5] = predict(text.tokens, states, s, original.slice(prefix.length))
  if (prefix.length) {
    // These rows already have the decoder's width. The IDs in the first
    // tensor only name their positions, they are never used for lookup.
    stages[0].tensors.push(tensor('Incoming visual tokens', prefix))
    stages[0].detail = prefix.length + ' visual tokens followed by ' + text.tokens.length + ' text tokens'
  }
  return {
    version: 1,
    model: graph.id,
    kind: 'simulation',
    input: s.prompt,
    tokens,
    stages,
    visualTokens: prefix.length,
  }
}
