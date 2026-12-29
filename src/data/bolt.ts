import type { ModelGraph, Stage, Visual } from '../types'

export const primary = 'bolt-e4b'
export const isGemma = (id: string) => id === primary || id === 'gemma4'
export const palette = ['#56edc8', '#50cafa', '#718dff', '#b48aff', '#f28cd9', '#ffb260']
export function colorOf(graph: ModelGraph, i: number) {
  return graph.stages[i].color ?? palette[Math.round((i * 5) / (graph.stages.length - 1))]
}
export const stage = (
  visual: Visual,
  label: string,
  title: string,
  description: string,
  math: string,
  shape: string,
): Stage => ({ visual, label, title, description, math, shape })

export function layerInfo(_id: string, layer: number) {
  const full = layer % 6 === 0
  return {
    full,
    shared: layer > 24,
    source: layer <= 24 ? layer : full ? 24 : 23,
    type: full ? 'Full attention' : 'Sliding window',
    heads: 2,
  }
}

export function languageModel(bolt: boolean): ModelGraph {
  const d = 2560,
    inner = '10,240'
  return {
    id: bolt ? 'bolt-e4b' : 'gemma4',
    name: bolt ? 'Nemotron 3.5 Bolt E4B' : 'Gemma 4 E4B',
    maker: bolt ? 'NVIDIA' : 'Google',
    family: 'Language',
    layers: 42,
    heads: 8,
    summary: 'Follow text through a multimodal decoder with shared keys and values.',
    source: bolt
      ? 'https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-BF16'
      : 'https://huggingface.co/google/gemma-4-E4B-it',
    prompt: 'Hey MINERVA, look around for my keys.',
    facts: [
      ['Ollama tag', bolt ? 'nemotron-3.5-bolt:e4b' : 'gemma4:e4b'],
      ['Decoder layers', '42'],
      ['Attention heads', '8'],
      ['KV heads', '2'],
      ['Hidden width', '2,560'],
      ['MLP width', inner],
      ['Local window', '512 tokens'],
      ['Shared KV layers', '18'],
      ['Per-layer width', '256'],
      ['Vocabulary', '262,144'],
      ['Vision blocks', '16'],
      ['Thinking', bolt ? 'On or off' : 'Low or off'],
    ],
    stages: [
      stage(
        'tokens',
        'Tokens',
        'Tokenization',
        'The tokenizer splits text into pieces called tokens. Each token gets a number the network can use to look up its meaning.',
        'idᵢ = vocab(tokenᵢ)',
        'T',
      ),
      stage(
        'matrix',
        'Embedding',
        'Token embeddings',
        'Each ID selects a row in a learned table. The numbers in that row travel together as a vector, carrying information about the token into the first layer.',
        'xᵢ = √d × E[idᵢ]',
        'T × ' + d,
      ),
      stage(
        'attention',
        'Attention',
        'Self-attention',
        'Each token asks a question with its query. Matching keys determine how much to read from each value. The mask keeps future words hidden.',
        'A = softmax(Q Kᵀ + mask)\ncontext = A V',
        '8 × T × T',
      ),
      stage(
        'dense',
        'Feed-forward',
        'Feed-forward network',
        'A gated network widens each token vector, filters its features, then projects them back. A shortcut adds the previous state so earlier information can survive.',
        'h = GELU(Wg x) ⊙ (Wu x)\ny = x + RMSNorm(Wd h)',
        'T × ' + inner + ' → T × ' + d,
      ),
      stage(
        'projection',
        'Layer input',
        'Per-layer embedding',
        'A small vector specific to this layer mixes the original token identity with a projection of its embedding. A gate decides how much of this signal to add back.',
        'p = (Eₗ[id] + norm(Wₗ x₀)) / √2\nx ← x + norm(Wp (GELU(Wg x) ⊙ p))',
        'T × 256 → T × ' + d,
      ),
      stage(
        'output',
        'Output',
        'Next-token prediction',
        'The last layer scores candidate tokens. Softmax turns these scores into probabilities. Choosing one token and feeding it back starts the next pass.',
        'z = 30 tanh(E norm(x) / 30)\np = softmax(z / temperature)',
        'T × 262,144',
      ),
    ],
  }
}
