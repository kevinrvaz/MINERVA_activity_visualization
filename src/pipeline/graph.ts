export type Config = {
  mic: 'reachy' | 'local' | 'typed'
  asr: 'qwen-asr' | 'cohere'
  llm: 'gemma4' | 'bolt-e4b'
  voice: 'natural' | 'machine' | 'machine-classic' | 'glados'
  gain: number
  wake: boolean
  smart: boolean
  streaming: boolean
  interrupt: boolean
  emotions: boolean
  autonomy: boolean
  tracking: boolean
}
export const initial: Config = {
  mic: 'reachy',
  asr: 'qwen-asr',
  llm: 'gemma4',
  voice: 'natural',
  gain: 0,
  wake: true,
  smart: true,
  streaming: true,
  interrupt: true,
  emotions: true,
  autonomy: true,
  tracking: true,
}
export const asrName = (c: Config) => (c.asr === 'qwen-asr' ? 'Qwen3 ASR' : 'Cohere ASR')
export const llmName = (c: Config) => (c.llm === 'gemma4' ? 'Gemma 4 E4B' : 'Bolt E4B')
export const canStream = (c: Config) => c.mic !== 'typed' && c.asr === 'qwen-asr' && c.streaming
export const effects = {
  natural: 'Natural',
  machine: 'Machine',
  'machine-classic': 'Machine Classic',
  glados: 'GLaDOS',
}
export type NetworkId =
  Config['asr'] | Config['llm'] | 'silero' | 'smart-turn' | 'kokoro' | 'yunet' | 'vision'
export type NodeId =
  | 'mic'
  | 'vad'
  | 'turn'
  | 'asr'
  | 'intent'
  | 'camera'
  | 'vision'
  | 'yunet'
  | 'autonomy'
  | 'llm'
  | 'memory'
  | 'motion'
  | 'tts'
  | 'speaker'
  | 'robot'
export interface Node {
  id: NodeId
  name: string
  color: string
  x: number
  y: number
  z: number
  height: number
  source: string
  summary: string
  input: string
  output: string
  model?: NetworkId
  disabled?: string
}

// Positions are in the initial camera plane. Depth separates the parallel workers on orbit.
export function nodes(c: Config): Node[] {
  const typed = c.mic === 'typed'
  const bypass = typed ? 'Typed requests bypass the listening worker.' : undefined
  return [
    {
      id: 'mic',
      name: typed ? 'Text input' : 'Microphone',
      color: '#57efd0',
      x: -7.65,
      y: 0.14,
      z: 0,
      height: 1.35,
      source: typed ? '__init__.py · main' : 'rerun/dashboard.py · microphone_samples',
      summary: typed
        ? 'A typed prompt joins the router without a wake word or speech recognizer.'
        : 'The capture worker passes timestamped audio to the echo canceller. It uses an aligned copy of outgoing playback to suppress the robot’s own voice.',
      input: typed ? 'Terminal' : c.mic === 'local' ? 'Computer microphone' : 'Reachy WebRTC',
      output: typed ? 'Prompt text' : '16 kHz mono PCM',
    },
    {
      id: 'vad',
      name: 'Silero VAD',
      color: '#41dfda',
      x: -5.35,
      y: 0.12,
      z: 0.1,
      height: 1.56,
      model: 'silero',
      disabled: bypass,
      source: 'rerun/reachy_vad.py · process_vad',
      summary:
        'A recurrent speech detector scores 512-sample frames. Speech starts above 0.5. Scores above 0.35 reset the silence timer. The buffer keeps up to 256 ms before onset.',
      input: '32 ms frames',
      output: 'Speech probability + audio',
    },
    {
      id: 'turn',
      name: 'Smart Turn',
      color: '#5bc3fa',
      x: -4.13,
      y: -2.56,
      z: 1.1,
      height: 1.35,
      model: 'smart-turn',
      disabled: bypass ?? (!c.smart ? 'Early endpoint detection is off.' : undefined),
      source: 'listening.py · SmartTurn',
      summary:
        'After a pause, a Whisper-based encoder checks the last eight seconds. A score above 0.5 ends the turn early. Speech resuming invalidates the pending prediction.',
      input: '80 × 800 log-mel features',
      output: 'End or continue',
    },
    {
      id: 'asr',
      name: asrName(c),
      color: '#56b9ff',
      x: -2.93,
      y: 0.13,
      z: 0.1,
      height: 1.72,
      model: c.asr,
      disabled: bypass,
      source: 'listening.py · Listener._finish',
      summary:
        c.asr === 'qwen-asr'
          ? 'Qwen3-ASR 1.7B decodes English on MLX. Streaming starts at four seconds when enabled. A failed stream falls back to a single whole-utterance pass.'
          : 'Cohere Transcribe 2.0 uses 4-bit weights on MLX. The recognizer decodes one complete utterance in English with word timestamps disabled.',
      input: 'Captured 16 kHz speech',
      output: 'Final transcript',
    },
    {
      id: 'intent',
      name: 'Intent',
      color: '#8d9aff',
      x: -0.48,
      y: 0.1,
      z: 0.15,
      height: 1.39,
      model: c.llm,
      source: '__init__.py · classify_request',
      summary:
        'Address rules, exact motion commands and recent follow-ups run first. For other requests, the selected Ollama model returns intent, reasoning and camera choice as JSON. Control actions require a matching direct command.',
      input: 'Transcript + turn state',
      output: 'Intent · reasoning · look',
    },
    {
      id: 'camera',
      name: 'Camera',
      color: '#55dbec',
      x: -7.25,
      y: 3.05,
      z: -1.1,
      height: 1.22,
      source: '__init__.py · look_and_capture',
      summary:
        'WebRTC maintains a recent frame. A scan checks yaw and pitch, lets the stream catch up, then requests a fresh frame at each verified angle. A missing frame never reuses a stale view.',
      input: 'WebRTC video + pose',
      output: 'Ordered JPEG views',
    },
    {
      id: 'yunet',
      name: 'YuNet',
      color: '#58bffa',
      x: -4.36,
      y: 3.58,
      z: -1.55,
      height: 1.26,
      model: 'yunet',
      disabled: !c.autonomy || !c.tracking ? 'Visual attention is disabled.' : undefined,
      source: 'body.py · Attention.observe',
      summary:
        'The largest detected face becomes a direction, without identity recognition. A small grayscale grid also detects scene changes. This separate path only feeds background movement.',
      input: '320 × 192 BGR · up to 4 Hz',
      output: 'Face direction + changes',
    },
    {
      id: 'vision',
      name: 'Vision encoder',
      color: '#878aff',
      x: -1.56,
      y: 2.54,
      z: -0.45,
      height: 1.46,
      model: 'vision',
      source: '__init__.py · generate_response',
      summary:
        'The selected multimodal model processes the attached images as patches. Attention and pooling turn spatial features into projected visual tokens alongside the prompt.',
      input: 'Ordered views or self photo',
      output: 'Projected visual tokens',
    },
    {
      id: 'autonomy',
      name: 'Autonomy',
      color: '#ffc177',
      x: 1.22,
      y: 3.64,
      z: -1.6,
      height: 1.04,
      disabled: !c.autonomy ? 'Background movement is off.' : undefined,
      source: 'body.py · Body.tick',
      summary:
        'Listening can wiggle the antennas. After engagement, speech level, gaze and mood guide background poses. Explicit requests take priority. A held scan prevents automatic recentering.',
      input: 'Attention · speech · mood',
      output: 'Bounded idle targets',
    },
    {
      id: 'llm',
      name: llmName(c),
      color: '#b58aff',
      x: 2.08,
      y: 0.04,
      z: 0.38,
      height: 2.46,
      model: c.llm,
      source: '__init__.py · generate_response',
      summary:
        'The conversation call reads the current time, recent exchanges and optional images. A streaming parser routes completed sentences to speech and validated action tags to movement. Hidden reasoning stays out of the speaker.',
      input: 'Prompt + context + views',
      output: 'Sentence and action queues',
    },
    {
      id: 'memory',
      name: 'History',
      color: '#ad90f7',
      x: -0.72,
      y: -2.73,
      z: 1.54,
      height: 1.07,
      source: '__init__.py · remember_reply',
      summary:
        'Only completed spoken sentences enter the text history. Images and unfinished speech are discarded. Older pairs are trimmed above 48,000 characters while the latest exchange remains.',
      input: 'Prompt + delivered text',
      output: 'Text-only context',
    },
    {
      id: 'motion',
      name: 'Motion control',
      color: '#ffad61',
      x: 4.51,
      y: 2.81,
      z: -0.85,
      height: 1.39,
      source: 'body.py · Body.perform',
      summary:
        'Direct turns, recorded expressions, gestures, absolute poses and relative adjustments share the motion controller. Six Stewart arms position the head. Pose feedback confirms a requested gaze before capture.',
      input: 'Pose or movement job',
      output: 'Body · 6 arms · 2 antennas',
    },
    {
      id: 'tts',
      name: 'Kokoro',
      color: '#f28fcb',
      x: 2.39,
      y: -2.96,
      z: 1.28,
      height: 1.47,
      model: 'kokoro',
      source: 'playback.py · synthesize',
      summary:
        'Kokoro 82M converts each sentence into speech with the af_heart voice. Machine adjusts pitch before synthesis. The other robotic presets process the waveform after synthesis.',
      input: 'Completed sentence',
      output: '24 kHz mono audio',
    },
    {
      id: 'speaker',
      name: 'Playback',
      color: '#fa8ba5',
      x: 5.04,
      y: -2.58,
      z: 1.16,
      height: 1.21,
      source: 'playback.py · play_blocks',
      summary:
        'Audio is trimmed, resampled, gain-limited and paced in 20 ms blocks. Playback level drives body language. The echo reference and confirmed interruptions allow the listener to stay active during replies.',
      input: 'PCM queue',
      output: 'Speaker + echo reference',
    },
    {
      id: 'robot',
      name: 'Reachy Mini',
      color: '#ffce89',
      x: 7.08,
      y: 0.07,
      z: 0.49,
      height: 3.45,
      source: 'rerun/dashboard.py · capture_motors',
      summary:
        'WebRTC carries audio and video independently of the control socket. Rerun samples joint angles and the head pose at about 30 Hz alongside audio, video, VAD, timing and logs.',
      input: 'Audio + motor targets',
      output: 'Pose and sensor feedback',
    },
  ]
}

export type Edge = { from: NodeId; to: NodeId; label: string; arc: number; feedback: boolean }
const link = (from: NodeId, to: NodeId, label: string, arc = 0, feedback = false): Edge => ({
  from,
  to,
  label,
  arc,
  feedback,
})
export function connections(c: Config) {
  const voice = c.mic !== 'typed'
  const edges: Edge[] = [
    link('mic', voice ? 'vad' : 'intent', voice ? 'Cleaned audio' : 'Typed prompt', voice ? 0 : 1.28),
    link('vad', 'turn', 'Pause window'),
    link('turn', 'asr', 'Early endpoint'),
    link('vad', 'asr', 'Audio buffer'),
    link('asr', 'intent', 'Transcript'),
    link('intent', 'llm', 'Prompt or classifier input'),
    link('llm', 'intent', 'Classifier JSON', 0.74, true),
    link('intent', 'motion', 'Direct control', 0.86),
    link('intent', 'camera', 'View request', 0.8, true),
    link('camera', 'vision', 'Requested frames', -0.32),
    link('camera', 'yunet', 'Local frames'),
    link('yunet', 'autonomy', 'Gaze', 0.7),
    link('autonomy', 'motion', 'Idle target'),
    link('vision', 'llm', 'Image tokens'),
    link('llm', 'motion', 'Action tags'),
    link('motion', 'robot', 'Motor targets'),
    link('robot', 'motion', 'Pose feedback', 0.58, true),
    link('motion', 'camera', 'Verified gaze', 2.43, true),
    link('memory', 'llm', 'Context'),
    link('llm', 'tts', 'Sentences'),
    link('tts', 'speaker', 'Audio chunks'),
    link('speaker', 'robot', 'Paced PCM'),
    link('speaker', 'memory', 'Delivered sentences', -1.8, true),
    link('motion', 'tts', 'Acknowledgement', -0.12, true),
  ]
  if (c.autonomy) {
    edges.push(link('speaker', 'autonomy', 'Speech level', 1.3, true))
    if (voice && c.emotions) edges.push(link('vad', 'autonomy', 'Speech onset', 1.35, true))
  }
  if (voice && c.interrupt) edges.push(link('speaker', 'mic', 'Echo reference', -3.38, true))
  return edges
}
