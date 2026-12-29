import { hasRecording } from '../data/cache'
import type { ExecutionTrace, Tensor } from '../types'

const validString = (s: unknown, max = 128) => typeof s === 'string' && s.length > 0 && s.length <= max
function validTensor(t: Tensor) {
  return (
    !!t &&
    validString(t.label) &&
    Array.isArray(t.shape) &&
    t.shape.length > 0 &&
    t.shape.length < 8 &&
    t.shape.every((x) => Number.isSafeInteger(x) && x > 0) &&
    [t.mean, t.min, t.max].every(Number.isFinite) &&
    Array.isArray(t.values) &&
    t.values.length > 0 &&
    t.values.length <= 64 &&
    t.values.every(
      (row) =>
        Array.isArray(row) &&
        row.length > 0 &&
        row.length <= 128 &&
        row.length === t.values[0].length &&
        row.every((x) => Number.isFinite(x) && Math.abs(x) < 1e15),
    )
  )
}
export function readTrace(value: unknown): ExecutionTrace {
  const d = value as ExecutionTrace
  if (
    !d ||
    d.version !== 1 ||
    !hasRecording(d.model) ||
    !['local', 'recorded'].includes(d.kind) ||
    !validString(d.input, 256) ||
    !validString(d.source) ||
    !validString(d.revision) ||
    !Array.isArray(d.stages) ||
    d.stages.length !== 5 ||
    !d.stages.every(
      (row) =>
        row &&
        validString(row.detail, 256) &&
        Array.isArray(row.tensors) &&
        row.tensors.length > 0 &&
        row.tensors.length <= 20 &&
        row.tensors.every(validTensor) &&
        (row.choices === undefined ||
          (Array.isArray(row.choices) &&
            row.choices.length > 0 &&
            row.choices.length <= 10 &&
            row.choices.every(
              (c) =>
                c && validString(c.name, 50) && Number.isFinite(c.value) && c.value >= 0 && c.value <= 1,
            ))),
    )
  ) {
    throw Error('The recording is incomplete or invalid.')
  }
  // Attach the encoder block to each sampled attention matrix. Keep the
  // original node ID so the measurement can be found in the ONNX trace.
  const stages = d.stages.map(({ detail, tensors, choices }, stage) => ({
    detail,
    tensors: tensors.map(({ label, values, shape, min, mean, max }, index) => ({
      label:
        d.model === 'smart-turn' && stage === 2 && label.startsWith('Softmax')
          ? 'Layer ' + (index + 1) + ' · ' + label
          : label,
      values,
      shape,
      min,
      mean,
      max,
    })),
    choices: choices?.map(({ name, value }) => ({ name, value })),
  }))
  return {
    version: 1,
    model: d.model,
    input: d.input,
    kind: 'recorded',
    source: d.source,
    revision: d.revision,
    stages,
    tokens: [],
  }
}
export async function recording(id: string) {
  if (!hasRecording(id)) throw Error('No recording for this model.')
  const res = await fetch(import.meta.env.BASE_URL + 'examples/' + id + '.json')
  if (!res.ok) throw Error('Unable to load this recording.')
  const data = readTrace(await res.json())
  if (data.model !== id) throw Error('Incorrect recording for this model.')
  return data
}
