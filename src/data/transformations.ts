import type { NetworkId } from '../pipeline/graph'
import type { ExecutionTrace, StageTrace, Tensor } from '../types'
import { percent, visibleTensors } from '../engine/math'

// A comparison points into an existing trace. Some operations (e.g. a
// residual update) have both observations in the same network stage.
export type Sketch =
  | 'sound'
  | 'samples'
  | 'wave'
  | 'bands'
  | 'grid'
  | 'sequence'
  | 'bars'
  | 'attention'
  | 'image'
  | 'patches'
  | 'pooled'
  | 'pixels'
  | 'vectors'
  | 'words'
  | 'ids'
  | 'scores'
  | 'duration'
  | 'pitch'
  | 'chirp'
  | 'pattern'
  | 'curve'
export type Sample = { stage: number; tensor: number; sketch: Sketch; label: string }
export type Comparison = { title: string; lesson: string; before: Sample; after: Sample }
const show = (stage: number, sketch: Sketch, label: string, tensor = 0): Sample => ({
  stage,
  sketch,
  label,
  tensor,
})
const pair = (title: string, lesson: string, before: Sample, after: Sample): Comparison => ({
  title,
  lesson,
  before,
  after,
})

const sound = pair(
  'Sample a sound',
  'Measure the height of the wave at regular intervals. This example uses a pair of tones shaped by the request.',
  show(0, 'sound', 'Two tones'),
  show(0, 'samples', '96 samples'),
)
const bands = pair(
  'Separate the pitches',
  'Split the sound into overlapping moments. Each column shows the strength of eight frequency bands at that moment.',
  show(0, 'wave', 'Sound wave'),
  show(1, 'bands', '12 moments'),
)
const encoder = pair(
  'Compare sounds over time',
  'Each moment borrows information from others. Brighter squares mean the selected attention head gives that pair more weight.',
  show(1, 'bands', 'Sound bands'),
  show(2, 'attention', 'Attention weights'),
)
const words = pair(
  'Rank possible words',
  'Turn the raw scores into probabilities. These four candidates illustrate how a recognizer chooses a word. The walkthrough uses a scripted transcript.',
  show(5, 'bars', 'Raw scores', 1),
  show(5, 'scores', 'Word chances'),
)
const text = pair(
  'Split text into pieces',
  'Give each word and punctuation mark a number. Select a piece below to follow it through the example.',
  show(0, 'words', 'Text pieces'),
  show(0, 'ids', 'Token IDs'),
)
const decoder = [
  text,
  pair(
    'Give each piece a number pattern',
    'Look up a list of numbers for the selected piece. This list is its embedding. Later layers can change it as they read the surrounding text.',
    show(0, 'ids', 'Token ID'),
    show(1, 'bars', '32 numbers'),
  ),
  pair(
    'Read earlier pieces',
    'The selected piece weighs the context it can read. Each square connects a reading position to a source. Future pieces are hidden.',
    show(2, 'bars', 'Incoming pattern', 5),
    show(2, 'attention', 'Attention weights'),
  ),
  pair(
    'Refine the pattern',
    'A wider set of features filters the information. The network adds the changes back to the original pattern, keeping a shortcut to what it knew.',
    show(3, 'bars', 'Before filtering', 1),
    show(3, 'bars', 'Updated features', 2),
  ),
  pair(
    'Bring back the original piece',
    'Each layer mixes in a reminder of the original piece. Compare the pattern before and after that reminder is added.',
    show(3, 'bars', 'Filtered pattern', 2),
    show(4, 'bars', 'Layer output'),
  ),
  pair(
    'Predict the next piece',
    'The last position scores possible continuations. The highest probabilities in this small example are independent of the scripted reply.',
    show(5, 'bars', 'Final scores', 1),
    show(5, 'scores', 'Top candidates'),
  ),
]
export const comparisons: Record<NetworkId, readonly Comparison[]> = {
  silero: [
    sound,
    bands,
    pair(
      'Find sound patterns',
      'Four filters look for patterns across neighboring moments. Each row on the right holds the features found at one moment.',
      show(1, 'bands', 'Sound bands'),
      show(2, 'grid', 'Detected patterns', 3),
    ),
    pair(
      'Remember recent sound',
      'A small memory updates as each moment arrives. It can keep a useful pattern even after the sound changes.',
      show(2, 'grid', 'Current features', 3),
      show(3, 'grid', 'Memory over time'),
    ),
    pair(
      'Is someone speaking?',
      'The last memory state becomes a speech probability. In the pipeline, a score above 50% starts speech capture.',
      show(3, 'bars', 'Latest memory'),
      show(4, 'scores', 'Speech score'),
    ),
  ],
  'smart-turn': [
    pair(
      'Listen to a pause',
      'Turn eight seconds of sound into a picture of pitch over time. The grid shows a sample from a recorded test with a pulsing chirp.',
      show(0, 'chirp', 'Test sound'),
      show(0, 'grid', 'Sound bands'),
    ),
    pair(
      'Detect short patterns',
      'Two filters combine neighboring sounds. The second filter reduces the number of time positions by half.',
      show(0, 'grid', 'Sound bands'),
      show(1, 'grid', 'Sound features', 1),
    ),
    pair(
      'Connect distant moments',
      'Attention compares different moments in the clip. Brighter cells in this sample carry more weight.',
      show(1, 'grid', 'Sound features', 1),
      show(2, 'attention', 'Time connections'),
    ),
    pair(
      'Summarize the clip',
      'Combine the moments into one summary. Some moments contribute more than others.',
      show(3, 'curve', 'Time weights'),
      show(3, 'bars', 'Clip summary', 1),
    ),
    pair(
      'Has the speaker finished?',
      'The classifier turns the summary into an end-of-turn score. A pause can mean someone is thinking or that they have finished.',
      show(3, 'bars', 'Clip summary', 1),
      show(4, 'scores', 'End or continue'),
    ),
  ],
  'qwen-asr': [
    sound,
    bands,
    encoder,
    pair(
      'Prepare sound for reading',
      'The last audio layer hands its features to a converter. Each slice of sound becomes a longer pattern the word decoder can use.',
      show(2, 'grid', 'Sound features', 6),
      show(3, 'grid', 'Decoder input'),
    ),
    pair(
      'Match sound to text',
      'The decoder reads sound patterns followed by text positions. Each position can use the pieces that came before it.',
      show(3, 'grid', 'Sound patterns'),
      show(4, 'attention', 'Reading weights'),
    ),
    words,
  ],
  cohere: [
    sound,
    bands,
    encoder,
    pair(
      'Store weights in less space',
      'Round each weight to one of 16 levels. These small changes let each value fit in four bits.',
      show(3, 'bars', 'Original weights', 1),
      show(3, 'bars', 'Rounded weights'),
    ),
    pair(
      'Look back at the sound',
      'Each output position can look across the whole recording. A row shows which sound moments carry the most weight for one position.',
      show(3, 'grid', 'Sound patterns', 2),
      show(4, 'attention', 'Reading weights'),
    ),
    words,
  ],
  gemma4: decoder,
  'bolt-e4b': decoder,
  vision: [
    pair(
      'Read a camera frame',
      'Measure brightness at 18 × 18 positions. That gives the vision network a grid of numbers to work with.',
      show(0, 'image', 'Scene'),
      show(0, 'pixels', 'Brightness'),
    ),
    pair(
      'Cut the view into patches',
      'Group every three by three pixels into a patch. Each of the 36 patches gets a short number pattern that includes its position.',
      show(0, 'pixels', '18 × 18 pixels'),
      show(1, 'patches', '36 patches'),
    ),
    pair(
      'Connect parts of the view',
      'Each patch weighs information from other patches. The grid shows the connections for one attention head.',
      show(1, 'patches', 'Patch positions'),
      show(2, 'attention', 'Patch connections'),
    ),
    pair(
      'Refine each patch',
      'A small network filters each patch after it reads its neighbors. Compare the patch features before and after the update.',
      show(3, 'patches', 'Incoming patches', 1),
      show(3, 'patches', 'Updated patches', 2),
    ),
    pair(
      'Summarize nearby patches',
      'After all 16 layers, combine each group of nine neighboring patches. Four summaries now represent this view.',
      show(3, 'patches', '36 patches', 3),
      show(4, 'pooled', '4 regions'),
    ),
    pair(
      'Prepare images for language',
      'Stretch each summary into a 32-number pattern. The language model receives four of these visual tokens per image, ahead of the words.',
      show(4, 'pooled', '4 regions'),
      show(5, 'vectors', '4 visual tokens'),
    ),
  ],
  yunet: [
    pair(
      'Read a test image',
      'The detector receives a square picture as three color channels. This recorded test uses a checkerboard and a disk.',
      show(0, 'pattern', 'Test pattern'),
      show(0, 'pixels', 'Sampled pixels'),
    ),
    pair(
      'Look for edges',
      'Small filters respond to changes in brightness. The result shows a sample of the patterns they found.',
      show(0, 'pixels', 'Input sample'),
      show(1, 'grid', 'Edge features'),
    ),
    pair(
      'Condense nearby details',
      'Keep the strongest response in each neighborhood. Each new position covers a larger part of the original image.',
      show(1, 'grid', 'Fine features', 1),
      show(2, 'grid', 'Coarse features'),
    ),
    pair(
      'Combine different scales',
      'Bring fine details and broad shapes together. This helps a detector search for faces at different sizes.',
      show(2, 'grid', 'Coarse features'),
      show(3, 'grid', 'Combined features'),
    ),
    pair(
      'Score likely locations',
      'The detector scores possible face locations at three scales. These peaks come from a test pattern and do not identify a person.',
      show(3, 'grid', 'Combined features'),
      show(4, 'scores', 'Peak scores'),
    ),
  ],
  kokoro: [
    pair(
      'Prepare words for speech',
      'Split the sentence into pieces and give each piece an ID. A word stands in for pronunciation sounds in this example.',
      show(0, 'words', 'Reply text'),
      show(0, 'ids', 'Speech units'),
    ),
    pair(
      'Use the surrounding words',
      'Compare each piece with the rest of the sentence. This gives it a pattern that reflects its neighbors.',
      show(1, 'bars', 'Word features', 7),
      show(1, 'bars', 'With context'),
    ),
    pair(
      'Set the rhythm',
      'Predict how many moments each piece should last. Longer bars mean the sound is held for longer.',
      show(1, 'grid', 'Word patterns'),
      show(2, 'duration', 'Time per piece', 1),
    ),
    pair(
      'Shape the voice',
      'Turn the stretched patterns into pitch and loudness. A higher line means a higher pitch.',
      show(2, 'grid', 'Sound frames'),
      show(3, 'pitch', 'Pitch in Hz'),
    ),
    pair(
      'Build a sound wave',
      'Use pitch and loudness to draw a wave. This reduced example makes a tone to illustrate the process of synthesizing speech.',
      show(3, 'pitch', 'Pitch in Hz'),
      show(4, 'wave', 'Sound wave'),
    ),
  ],
}

export type Observation = { source: Sample; tensor: Tensor; data: StageTrace }
export function observe(source: Sample, trace: ExecutionTrace): Observation {
  const data = trace.stages[source.stage]
  // A plotted score can summarize a whole series, or combine several raw
  // tensors. Inspect the same values as the pickable bars in the 3D view.
  if (source.sketch === 'scores') {
    const index = data.tensors.length
    return { source: { ...source, tensor: index }, data, tensor: visibleTensors(data)[index] }
  }
  return { source, data, tensor: data.tensors[source.tensor] }
}

// Keep the walkthrough tied to the selected example. Visual tokens bypass
// text tokenization, even though both share the same context from step two.
export function comparisonFor(id: NetworkId, stage: number, token: number, trace?: ExecutionTrace) {
  const base = comparisons[id][stage]
  if (!trace || (id !== 'gemma4' && id !== 'bolt-e4b') || !trace.tokens[token]) return base
  const piece = trace.tokens[token]
  if (token < (trace.visualTokens ?? 0)) {
    const incoming = show(0, 'bars', '32 numbers', 1)
    if (stage === 0)
      return pair(
        'Bring the image into the prompt',
        '“' +
          piece +
          '” is one of four regions in this image. Its 32 numbers come straight from the vision encoder. Select a word below to see how text enters instead.',
        show(0, 'image', piece, 1),
        incoming,
      )
    if (stage === 1)
      return pair(
        'Line up images and words',
        'Each row holds one piece of the prompt. The image rows come first. The outlined row is “' +
          piece +
          '”.',
        incoming,
        show(1, 'sequence', 'Combined prompt'),
      )
  }
  if (stage === 2) {
    const row = trace.stages[stage].tensors[0].values[token]
    const peak = Math.max(...row)
    const target = trace.tokens[row.indexOf(peak)]
    const note =
      token === 0
        ? 'The first piece can only read itself. Select a later piece to see which earlier ones it uses.'
        : 'In this head, “' +
          piece +
          '” gives the most weight to “' +
          target +
          '” (' +
          percent(peak) +
          '). Brighter squares in the outlined row mean more attention.'
    return { ...base, lesson: note }
  }
  return base
}
