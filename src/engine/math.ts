import type { Matrix, Tensor, StageTrace } from '../types'
export const list = <T>(n: number, fn: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => fn(i))
export const matrix = (n: number, m: number, fn: (i: number, j: number) => number): Matrix =>
  list(n, (i) => list(m, (j) => fn(i, j)))
export const dot = (a: number[], b: number[]) => {
  let v = 0
  for (let i = 0; i < a.length; i++) v += a[i] * b[i]
  return v
}
export const sum = (a: number[]) => a.reduce((t, x) => t + x, 0)
export const avg = (a: number[]) => sum(a) / a.length
export const add = (a: number[], b: number[], scale = 1) => a.map((x, j) => x + b[j] * scale)
export const mul = (a: number[], b: number[]) => a.map((x, j) => x * b[j])
export const norm = (a: number[]) => {
  const r = Math.sqrt(dot(a, a) / a.length + 1e-6)
  return a.map((x) => x / r)
}
export const gelu = (x: number) =>
  0.5 * x * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (x + 0.044715 * x ** 3)))
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
export function softmax(a: number[], t = 1) {
  const max = Math.max(...a)
  if (max === -Infinity) return a.map(() => 0)
  const e = a.map((x) => Math.exp((x - max) / Math.max(t, 0.001)))
  const d = sum(e)
  return e.map((x) => x / d)
}
export function top(a: number[], n: number) {
  return a
    .map((_, i) => i)
    .sort((i, j) => a[j] - a[i])
    .slice(0, n)
}
export function hash(s: string) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  return h >>> 0
}
export function rng(seed: number) {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function weights(seed: number, input: number, output: number) {
  const r = rng(seed)
  return matrix(output, input, () => (2 * r() - 1) * Math.sqrt(3 / input))
}
export const linear = (x: number[], w: Matrix) => w.map((row) => dot(x, row))
export const tensor = (
  label: string,
  values: Matrix,
  shape = [values.length, values[0].length],
): Tensor => ({ label, values, shape })
export const vector = (label: string, x: number[]) => tensor(label, [x], [x.length])
export const words = (s: string) =>
  s.match(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{M}]+)*|[^\s]/gu)?.slice(0, 48) ?? ['∅']
export const fixed = (v: number) => (Math.abs(v) >= 1000 ? v.toPrecision(3) : v.toFixed(3))
export const percent = (v: number) => (v * 100).toFixed(1) + '%'

// A chart can rank, filter or combine raw outputs. Keep the pickable bars in chart order.
export function visibleTensors({ choices, tensors }: StageTrace): Tensor[] {
  return choices
    ? [
        ...tensors,
        vector(
          'Displayed scores',
          choices.map((choice) => choice.value),
        ),
      ]
    : tensors
}

// The walkthrough and the two recognizers use the same short signal as Silero.
// Keep the spoken input the same when the wake word's capitalization changes.
export function demoSignal(prompt: string, x = 0.8, y = 0.2, gain = 1) {
  const random = rng(hash(prompt.toLowerCase()))
  return list(96, (i) => {
    const t = i / 96
    const envelope =
      (0.27 + 0.73 * Math.abs(Math.sin(11 * t + 0.7 * Math.cos(21 * t) + 3 * (y - 0.2)))) *
      (0.49 + 0.51 * random()) *
      (1 - Math.abs(2 * t - 1) ** 9)
    return gain * envelope * (Math.sin((0.18 + x) * i) + 0.55 * Math.cos(i * 2.14 + 7))
  })
}

// The playback chart and the speaking rim share the same illustrative levels.
export function demoPlayback(reply: string, gain: number) {
  const random = rng(hash(reply))
  const amplitude = 10 ** (gain / 20)
  return list(96, (i) => {
    const t = i / 96
    const h =
      (0.12 + 0.88 * Math.abs(Math.sin(11 * t + 0.7 * Math.cos(21 * t)))) *
      (0.37 + 0.69 * random()) *
      (1 - Math.abs(2 * t - 1) ** 9)
    return Math.min(1, h * amplitude)
  })
}
