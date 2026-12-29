export type Mode = 'Learn' | 'Experiment' | 'Inspect'
export type Visual =
  | 'tokens'
  | 'matrix'
  | 'attention'
  | 'dense'
  | 'projection'
  | 'output'
  | 'image'
  | 'filter'
  | 'wave'
  | 'memory'
export interface Stage {
  label: string
  title: string
  description: string
  math: string
  shape: string
  visual: Visual
  color?: string
}
export interface ModelGraph {
  id: string
  name: string
  family: string
  maker: string
  summary: string
  stages: Stage[]
  facts: [string, string][]
  prompt?: string
  layers?: number
  heads?: number
  source?: string
  repo?: string
}
export type Matrix = number[][]
export type Tensor = {
  label: string
  values: Matrix
  shape: number[]
  min?: number
  max?: number
  mean?: number
}
export type StageTrace = {
  tensors: Tensor[]
  detail: string
  choices?: { name: string; value: number }[]
}
export type ExecutionTrace = {
  version: 1
  model: string
  kind: 'simulation' | 'recorded' | 'local'
  input: string
  tokens: string[]
  stages: StageTrace[]
  source?: string
  revision?: string
  visualTokens?: number
}
export type FrameInput = { name: string; pixels: Matrix }
export type VisionSelection = { frameIndex: number; gain: number }
export interface Settings {
  prompt: string
  decoderLayer: number
  decoderHead: number
  machine: boolean
  layer: number
  head: number
  token: number
  gain: number
  temperature: number
  window: number
  x: number
  y: number
  seed: number
  frames?: FrameInput[]
  frameIndex: number
  visionGain?: number
  includeFrames: boolean
}
export function defaults(model: ModelGraph): Settings {
  return {
    prompt: model.prompt ?? '',
    frameIndex: 0,
    includeFrames: false,
    decoderLayer: 1,
    decoderHead: 0,
    machine: false,
    layer: 1,
    head: 0,
    token: 0,
    gain: 1,
    temperature: 1,
    window: 8,
    x: 0.8,
    y: 0.2,
    seed: model.id === 'bolt-e4b' ? 17 : 7,
  }
}
export type WorkerRequest = { key: number; graph: ModelGraph; settings: Settings }
export type WorkerResponse = { key: number; trace?: ExecutionTrace; error?: string }
