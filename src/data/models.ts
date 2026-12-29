import { languageModel, stage as s } from './bolt'
import { cacheModels } from './cache'
import type { ModelGraph } from '../types'
import type { NetworkId } from '../pipeline/graph'

const silero: ModelGraph = {
  id: 'silero',
  name: 'Silero VAD',
  family: 'Speech',
  maker: 'Silero',
  summary: 'Locate speech in a continuous audio stream, frame by frame.',
  source: 'https://github.com/snakers4/silero-vad',
  facts: [
    ['Input rate', '16 kHz'],
    ['Frame', '512 samples · 32 ms'],
    ['Context', '64 samples'],
    ['Start threshold', '> 0.5'],
    ['Continue threshold', '> 0.35'],
    ['Recurrent width', '128'],
  ],
  stages: [
    s(
      'wave',
      'Audio',
      'Window the signal',
      'The detector receives short mono frames. This demonstration uses a pulsed tone and retains context across frames.',
      'xₜ = concat(context, frameₜ)',
      '512 new samples',
    ),
    s(
      'image',
      'Spectrum',
      'Measure spectral energy',
      'A short-time Fourier transform separates the changing waveform into frequency bands.',
      'S = |STFT(x)|',
      '129 frequency bins',
    ),
    s(
      'filter',
      'Encoder',
      'Detect acoustic patterns',
      'Four temporal convolutions and rectifiers extract a compact representation of speech. The demo uses small filters and one row per time step.',
      'h = ReLU(conv₁ᴅ(S))',
      '128 → 64 → 64 → 128',
    ),
    s(
      'memory',
      'LSTM',
      'Remember recent frames',
      'Input, forget and output gates decide what to retain as the sound changes. Each row reads the state from the preceding row.',
      'cₜ = fₜ ⊙ cₜ₋₁ + iₜ ⊙ gₜ\nhₜ = oₜ ⊙ tanh(cₜ)',
      '128 hidden units',
    ),
    s(
      'output',
      'Speech',
      'Score the frame',
      'A sigmoid converts the projected hidden state into a probability. The capture worker applies separate start and continuation thresholds.',
      'p = σ(W ReLU(h) + b)',
      '1 probability per frame',
    ),
  ],
}
const vision: ModelGraph = {
  id: 'vision',
  name: 'Vision encoder',
  maker: 'Gemma 4 · Bolt',
  family: 'Vision',
  summary: 'Project a camera view into the language decoder’s embedding space.',
  facts: [
    ['Patch edge', '16 px'],
    ['Transformer layers', '16'],
    ['Attention heads', '12'],
    ['Feature width', '768'],
    ['MLP width', '3,072'],
    ['Pooling', '3 × 3'],
    ['Decoder width', '2,560'],
  ],
  stages: [
    s(
      'image',
      'Frame',
      'Read a camera frame',
      'Each image becomes a grid of pixel values. The demo samples brightness at 18 × 18 positions. Choose a view to follow its pixels through the encoder.',
      'X = preprocess(image)',
      'RGB image',
    ),
    s(
      'filter',
      'Patches',
      'Embed image patches',
      'Each patch becomes a vector with spatial position information. The small demonstration grid contains 36 patches.',
      'Pᵢ = W flatten(Xᵢ) + positionᵢ',
      '16 × 16 pixels per patch',
    ),
    s(
      'attention',
      'Attention',
      'Connect visual features',
      'Each patch can attend to every other patch. Select a layer and attention head to inspect which regions exchange information.',
      'A = softmax(QKᵀ / √d)',
      '16 blocks · 12 heads',
    ),
    s(
      'dense',
      'MLP',
      'Update patch features',
      'A feed-forward transformation mixes the features of each patch. A residual connection preserves its incoming information.',
      'Y = X + W₂ GELU(W₁ X)',
      '768 → 3,072 → 768',
    ),
    s(
      'matrix',
      'Pooling',
      'Condense nearby patches',
      'Spatial pooling merges each 3 × 3 patch neighborhood. The example reduces 36 patches to four pooled vectors.',
      'uᵢ = mean(neighborhoodᵢ)',
      '3 × 3 pool',
    ),
    s(
      'projection',
      'Project',
      'Join the prompt',
      'The projector maps each pooled representation into the text decoder’s feature width. Images only enter the response when the route requires them.',
      'V = Wᵥ norm(u)',
      'T × 2,560',
    ),
  ],
}
const cache = (id: NetworkId) => cacheModels.find((g) => g.id === id)!
export const models: Record<NetworkId, ModelGraph> = {
  silero,
  'smart-turn': cache('smart-turn'),
  'qwen-asr': cache('qwen-asr'),
  cohere: cache('cohere'),
  gemma4: languageModel(false),
  'bolt-e4b': languageModel(true),
  vision,
  yunet: cache('yunet'),
  kokoro: cache('kokoro'),
}
export const stacks: Partial<
  Record<NetworkId, { label: string; stage: number; layers: number; heads: number }[]>
> = {
  gemma4: [{ label: 'Decoder', stage: 2, layers: 42, heads: 8 }],
  'bolt-e4b': [{ label: 'Decoder', stage: 2, layers: 42, heads: 8 }],
  'qwen-asr': [
    { label: 'Encoder', stage: 2, layers: 24, heads: 16 },
    { label: 'Decoder', stage: 4, layers: 28, heads: 16 },
  ],
  cohere: [
    { label: 'Encoder', stage: 2, layers: 48, heads: 8 },
    { label: 'Decoder', stage: 4, layers: 8, heads: 8 },
  ],
  vision: [{ label: 'Vision', stage: 2, layers: 16, heads: 12 }],
  kokoro: [{ label: 'PL-BERT', stage: 1, layers: 12, heads: 12 }],
}
