import { asrName, canStream, effects, llmName, type Config, type NodeId, type NetworkId } from './graph'
import { neutral, sleepPose, type Pose } from '../robot/kinematics'

export const scenarios = [
  {
    id: 'scan',
    title: 'Room scan',
    request: 'Hey MINERVA, look around for my keys.',
    reply: 'I can see your keys on the table to my right.',
  },
  {
    id: 'chat',
    title: 'Everyday conversation',
    request: 'MINERVA, why does ice float?',
    reply: 'Ice floats because it is less dense than liquid water.',
  },
  {
    id: 'reason',
    title: 'Reasoning',
    request:
      'Hey MINERVA, I have three boxes with seven pencils each. If I give away five pencils, how many are left?',
    reply: 'You have sixteen pencils left.',
  },
  {
    id: 'view',
    title: 'Current view & retry',
    request: 'MINERVA, what do you see?',
    reply: 'I see a blue sofa and two cushions.',
  },
  {
    id: 'self',
    title: 'Self portrait',
    request: 'Hey MINERVA, what do you look like?',
    reply: 'I have two lenses and a pair of antennas.',
  },
  {
    id: 'turn',
    title: 'Direct movement',
    request: 'MINERVA, turn your body left.',
    reply: "I'm looking to my left.",
  },
  {
    id: 'emotion',
    title: 'Expression & gesture',
    request: 'MINERVA, tell me a joke and give me a nod.',
    reply: 'What do robots eat for snacks? Microchips!',
  },
  {
    id: 'interrupt',
    title: 'Interrupt speech',
    request: 'Hey MINERVA, tell me a story.',
    reply: 'Once there was a robot who loved the stars. Every night it counted them.',
  },
  { id: 'power', title: 'Sleep & wake', request: 'Go to sleep.', reply: '' },
  {
    id: 'ignore',
    title: 'Background speech',
    request: 'What time is it?',
    reply: 'It’s just after four in the afternoon.',
  },
  { id: 'idle', title: 'Face tracking & idle', request: 'Hey MINERVA!', reply: 'Hello!' },
  {
    id: 'capture',
    title: 'Camera recovery',
    request: 'MINERVA, describe what you see.',
    reply: "I couldn't get a fresh view.",
  },
  {
    id: 'recognition',
    title: 'Recognition recovery',
    request: 'Hey MINERVA, I was wondering if you could explain why a rainbow has so many colors.',
    reply: 'Raindrops spread sunlight into its different colors.',
  },
  {
    id: 'control',
    title: 'Control recovery',
    request: 'MINERVA, turn right.',
    reply: "I lost my control connection, so I can't confirm the turn.",
  },
] as const
export type Scenario = (typeof scenarios)[number]
export type ScenarioId = Scenario['id']
export const voiceRequired = (id: ScenarioId) =>
  ['interrupt', 'ignore', 'power', 'recognition'].includes(id)
export type View = 'Left' | 'Center' | 'Right' | 'Current' | 'Reference'
type Activity = 'listen' | 'talk' | 'nod' | 'thinking' | 'joy' | 'rest'
type Options = {
  active?: NodeId[]
  links?: string[]
  model?: NetworkId
  to?: Partial<Pose>
  activity?: Activity
  capture?: View
  trouble?: boolean
  clear?: boolean
}
export type Step = {
  node: NodeId
  label: string
  title: string
  detail: string
  result: string
  active: NodeId[]
  links: string[]
  from: Pose
  to: Pose
  model?: NetworkId
  activity: Activity
  playback?: boolean
  views: View[]
  capture?: View
  trouble: boolean
  request: string
  reply: string
  history: string[]
}
export function makeTour(scenario: Scenario, c: Config) {
  const steps: Step[] = []
  let pose = neutral
  let views: View[] = []
  let history: string[] = []
  let request: string = scenario.request
  let reply: string = scenario.reply
  let playback = false
  const id = scenario.id
  const typed = c.mic === 'typed'
  const llm = llmName(c)
  const add = (
    node: NodeId,
    label: string,
    title: string,
    detail: string,
    result: string,
    o: Options = {},
  ) => {
    const from = pose
    pose = { ...pose, ...o.to }
    if (o.clear) views = []
    if (o.capture) views = [...views, o.capture]
    const prev = steps.at(-1)?.node
    const links = o.links ?? (prev && prev !== node ? [prev + '>' + node] : [])
    steps.push({
      node,
      label,
      title,
      detail,
      result,
      active: [node, ...(o.active ?? [])],
      links,
      from,
      to: pose,
      model: o.model,
      activity: o.activity ?? 'rest',
      playback,
      views,
      capture: o.capture,
      trouble: !!o.trouble,
      request,
      reply,
      history,
    })
  }
  function listen(long = false, interrupt = false, asleep = false) {
    if (typed) {
      add(
        'mic',
        'Text input',
        'Type a request',
        'The terminal sends a prompt straight to the router. This path skips audio capture, speech detection and recognition.',
        'Typed input · name optional',
        { links: ['mic>intent'] },
      )
      return
    }
    const activity = interrupt || asleep || !c.autonomy || !c.emotions ? 'rest' : 'listen'
    const parallel: NodeId[] = interrupt ? ['speaker', 'robot'] : []
    const mic = c.mic === 'local' ? 'The computer microphone' : 'Reachy’s microphone'
    add(
      'mic',
      'Microphone',
      interrupt ? 'Hear a new speaker' : 'Listen to the request',
      interrupt
        ? 'While the reply plays, WebRTC subtracts the outgoing audio reference from the microphone signal. A new voice can still reach the listener.'
        : mic +
            ' picks up the request. The capture worker timestamps each audio buffer and prepares a mono signal for speech detection.',
      '16 kHz · 1 channel · float32',
      { active: parallel, links: interrupt ? ['speaker>mic', 'speaker>robot'] : ['mic>vad'] },
    )
    add(
      'vad',
      'Silero VAD',
      'Detect speech',
      'Silero scores 32 ms frames. A score above 0.5 starts capture with a quarter second of pre-roll. At 0.35 or below, the silence timer starts.' +
        (activity === 'listen' ? ' Reachy wiggles both antennas while listening.' : ''),
      '0.93 speech probability · active',
      {
        model: 'silero',
        activity,
        active: activity === 'listen' ? ['autonomy', 'motion', 'robot'] : parallel,
        links:
          activity === 'listen'
            ? ['mic>vad', 'vad>autonomy', 'autonomy>motion', 'motion>robot']
            : ['mic>vad'],
      },
    )
    const stream = canStream(c) && long
    if (stream) {
      add(
        'asr',
        'Streaming ASR',
        'Decode while listening',
        'After four seconds, Qwen starts an incremental pass. The capture thread sends another batch every 512 ms while it continues to watch for pauses.',
        '4 s buffered · streaming',
        { active: ['vad'], model: c.asr, activity },
      )
      if (id === 'recognition')
        add(
          'asr',
          'Stream fallback',
          'Recover the transcript',
          'A simulated MLX stream error disables streaming. The listener retains the complete capture for a new single pass after the endpoint.',
          'Stream failed · buffer intact',
          { trouble: true, active: ['vad'], model: c.asr, activity },
        )
    }
    if (c.smart) {
      add(
        'turn',
        'Smart Turn',
        'Check the pause',
        'A 250 ms pause triggers an early check. Smart Turn reads up to eight seconds of speech. A very short burst gets 480 ms in case the name follows “Hey”.',
        '0.91 end probability · threshold 0.5',
        { model: 'smart-turn', links: ['vad>turn'], active: ['vad', ...parallel], activity },
      )
    } else {
      add(
        'vad',
        'Silence timer',
        'Wait for silence',
        'Early turn detection is disabled. The listener waits for the full silence timeout. New speech resets the timer.',
        '1.5 s silence · end of turn',
        { active: parallel, activity },
      )
    }
    if (id === 'recognition' && !stream) {
      add(
        'asr',
        'Recovery',
        'Restart recognition',
        'This recognizer runs on complete utterances. A simulated recognition failure discards the failed request and reopens listening. The speaker repeats it on the next turn.',
        'Failed pass · repeated request',
        { trouble: true, model: c.asr },
      )
    }
    add(
      'asr',
      asrName(c),
      'Transcribe the request',
      c.asr === 'cohere'
        ? 'Cohere Transcribe 2.0 decodes the complete utterance once using 4-bit weights on MLX. Only the final English text reaches the router.'
        : stream && id !== 'recognition'
          ? 'Qwen receives the remaining samples and finalizes the stream. Partial text can never trigger a robot action.'
          : 'Qwen3-ASR 1.7B processes the complete utterance in one pass. Short requests avoid streaming so an early guess cannot lock in a misheard name.',
      request,
      { model: c.asr, active: parallel, links: [c.smart ? 'turn>asr' : 'vad>asr'] },
    )
  }
  function classify(result: string, description: string, local = false) {
    const incoming = typed ? 'mic>intent' : 'asr>intent'
    add(
      'intent',
      'Intent',
      local ? 'Apply a local rule' : 'Classify the request',
      description,
      result,
      local
        ? {}
        : {
            model: c.llm,
            active: ['llm'],
            links: [incoming, 'intent>llm', 'llm>intent'],
          },
    )
  }
  function speak(ack = false) {
    const effect =
      c.voice === 'machine'
        ? 'The Machine preset pulls voiced pitch toward 175 Hz inside Kokoro and uses 0.9× speed.'
        : c.voice === 'natural'
          ? 'The natural preset preserves the predicted pitch and rhythm.'
          : 'The ' + effects[c.voice] + ' preset applies a vocoder after synthesis.'
    const gesture = id === 'emotion' && !ack
    add(
      'tts',
      'Kokoro',
      'Synthesize the reply',
      'The speech worker passes complete sentences to Kokoro 82M with the af_heart voice. ' + effect,
      '24 kHz · ' + effects[c.voice] + ' · af_heart',
      {
        model: 'kokoro',
        active: gesture ? ['motion', 'robot'] : [],
        activity: gesture ? 'nod' : 'rest',
        links: ack ? ['motion>tts'] : ['llm>tts', ...(gesture ? ['llm>motion', 'motion>robot'] : [])],
      },
    )
    const lively = c.autonomy && pose.body === 0 && id !== 'control'
    const echo = !typed && c.interrupt
    // The player keeps sending audio while the listener checks an interruption.
    playback = true
    add(
      'speaker',
      'Playback',
      'Play the audio',
      'The player trims padding, resamples the waveform and sends paced 20 ms blocks to Reachy. ' +
        (echo ? 'Each block also becomes an echo reference.' : 'Listening during playback is off.'),
      '16 kHz · 20 ms · +' + c.gain + ' dB',
      {
        activity: lively ? 'talk' : 'rest',
        active: ['robot', ...(lively ? ['autonomy' as const, 'motion' as const] : [])],
        links: [
          'tts>speaker',
          'speaker>robot',
          ...(echo ? ['speaker>mic'] : []),
          ...(lively ? ['speaker>autonomy', 'autonomy>motion', 'motion>robot'] : []),
        ],
      },
    )
    if (id === 'interrupt' && echo) {
      request = 'Stop speaking.'
      listen(false, true)
      classify(
        'stop · confirmed',
        'The final transcript differs from the spoken line. The control pattern and the local model both confirm a direct stop.',
      )
      reply = reply.split('. ')[0] + '.'
      playback = false
      add(
        'speaker',
        'Cancel',
        'Flush pending audio',
        'The player clears queued PCM and its echo reference. Generation and pending movements are cancelled. The first sentence finished before the stop.',
        'Audio queue cleared',
        { active: ['motion', 'robot'], links: ['speaker>robot'] },
      )
    }
    if (id === 'interrupt' && !echo) {
      add(
        'speaker',
        'Finish speaking',
        'Listening is paused',
        'With interruptions disabled, “Stop speaking” is outside the capture window. The player finishes both sentences before listening resumes.',
        'Both sentences delivered',
        { active: ['robot'], links: ['speaker>robot'] },
      )
    }
    playback = false
    history = [...history, reply]
    add(
      'memory',
      'History',
      'Remember delivered speech',
      'The conversation stores the prompt and completed sentences as text. Images, motion tags and interrupted fragments stay out of the next request. Older pairs are trimmed above 48,000 characters.',
      reply,
      { links: ['speaker>memory', 'memory>llm'] },
    )
  }
  function generate() {
    if (views.length) {
      add(
        'vision',
        'Vision encoder',
        'Encode the views',
        'The vision tower splits each image into patches. Sixteen transformer blocks mix the features before pooling and projection into the language model.',
        views.length + ' image' + (views.length > 1 ? 's' : '') + ' · ' + views.join(' → '),
        { model: 'vision', links: ['camera>vision'] },
      )
    }
    const thinking = id === 'reason'
    if (thinking)
      add(
        'llm',
        'Reasoning',
        'Work through the problem',
        llm +
          ' receives the prompt and its reasoning setting. The application keeps private reasoning out of spoken output.' +
          (c.emotions ? ' A thinking animation runs until speech begins.' : ''),
        c.llm === 'bolt-e4b' ? 'Thinking enabled' : 'Thinking · low',
        {
          model: c.llm,
          activity: c.emotions ? 'thinking' : 'rest',
          active: c.emotions ? ['motion', 'robot'] : [],
          links: ['intent>llm', ...(c.emotions ? ['llm>motion', 'motion>robot'] : [])],
        },
      )
    add(
      'llm',
      llm,
      'Compose a reply',
      llm +
        ' combines the request, local time and recent text history' +
        (views.length ? ' with the ordered visual tokens.' : '.') +
        ' Tokens stream into a parser that separates completed sentences and action tags.',
      reply,
      { model: c.llm, links: ['intent>llm', 'memory>llm', ...(views.length ? ['vision>llm'] : [])] },
    )
    if (id === 'emotion')
      add(
        'motion',
        'Expression',
        'Dispatch movement tags',
        c.emotions
          ? 'The parser routes a playful mood and a recorded happy expression to the motion worker. A short nod starts with the sentence. The controller allows up to four valid motion tags.'
          : 'Mood, recordings and antenna actions are disabled. An explicit nod can still run alongside the sentence.',
        c.emotions ? 'playful · happy · nod' : 'nod · head only',
        { activity: c.emotions ? 'joy' : 'rest', active: ['robot'], links: ['llm>motion', 'motion>robot'] },
      )
    speak()
  }
  listen(id === 'recognition' || id === 'reason')
  if (id === 'power') {
    classify(
      'sleep · confirmed',
      'A direct power command needs no greeting. The control pattern and classifier must agree before the robot changes its power state.',
    )
    add(
      'motion',
      'Sleep',
      'Fold into sleep',
      'Autonomy pauses. The head drops into the SDK sleep pose.' +
        (c.emotions ? ' The two antennas fold back.' : ' Antennas keep their positions.'),
      'Sleep · microphone remains on',
      {
        to: { ...sleepPose, ...(!c.emotions ? { left: -10, right: 10 } : {}) },
        active: ['robot'],
        links: ['intent>motion', 'motion>robot'],
      },
    )
    request = 'Wake up.'
    listen(false, false, true)
    classify(
      'wake · confirmed',
      'The listener still recognizes commands during sleep. A confirmed wake re-enables the body controller.',
    )
    add(
      'motion',
      'Wake',
      'Return to neutral',
      'Reachy rises to the neutral pose and becomes ready for a new request.',
      'Awake · listening',
      { to: neutral, active: ['robot'], links: ['intent>motion', 'motion>robot'] },
    )
    return steps
  }
  if (id === 'ignore' && c.wake) {
    classify(
      'ignore · missing name',
      'No greeting, control command or recent follow-up applies. The address gate ignores this transcript before calling the language model.',
      true,
    )
    add(
      'mic',
      'Listening',
      'Resume listening',
      'No speech, motion or conversation history was produced. The listener is ready for the next request.',
      'Listening · no reply',
      { links: [] },
    )
    return steps
  }
  if (id === 'turn' || id === 'control') {
    classify(
      'chat · direct ' + (id === 'turn' ? 'left' : 'right'),
      'An exact direction matches the local movement parser. A direct turn skips image capture and model generation. The controller will speak an acknowledgement.',
      true,
    )
    if (id === 'control') {
      add(
        'motion',
        'Lost link',
        'Lose the acknowledgement',
        'A simulated control connection drops after submission. The worker cannot confirm the final position. Audio and video keep their own WebRTC session.',
        'Pose unknown · no automatic replay',
        { trouble: true, active: ['robot'] },
      )
      add(
        'robot',
        'Reconnect',
        'Restore control',
        'The connection monitor reopens the socket in the background and checks pose feedback. Only a new command can request another turn.',
        'Link restored · pose rechecked',
        { active: ['motion'], links: ['robot>motion'] },
      )
    } else {
      add(
        'motion',
        'Turn left',
        'Turn the head and base',
        'A matching head and body yaw keeps the neck aligned. The stationary foot stays in place while the body turns to Reachy’s left.',
        'Target +45° · 1.2 s',
        { to: { body: 45 }, active: ['robot'], links: ['intent>motion', 'motion>robot'] },
      )
      add(
        'robot',
        'Pose check',
        'Confirm the turn',
        'Head and body yaw must both fall within 8° of the target. A successful check allows the spoken confirmation.',
        'Verified +45° · gaze held',
        { active: ['motion'], links: ['robot>motion'] },
      )
    }
    speak(true)
    return steps
  }
  if (id === 'scan') {
    classify(
      'chat · look around · reasoning off',
      'The address passes the local gate. ' +
        llm +
        ' chooses a multi-view search. The controller takes exclusive ownership of motion while the background gaze worker waits.',
    )
    for (const [view, angle] of [
      ['Left', 45],
      ['Center', 0],
      ['Right', -45],
    ] as const) {
      const direction = view.toLowerCase()
      add(
        'motion',
        'Turn ' + direction,
        'Aim ' + (angle === 0 ? 'straight ahead' : 'to the ' + direction),
        'The motion controller turns the head and base together. Pose feedback checks yaw within ' +
          (angle === 0 ? '5' : '8') +
          '° and pitch within 5° before requesting a frame.',
        'Target ' + (angle > 0 ? '+' : '') + angle + '° · 1.2 s',
        {
          to: { body: angle },
          active: ['robot'],
          links: ['intent>motion', 'motion>robot', 'robot>motion'],
        },
      )
      add(
        'camera',
        view + ' frame',
        'Capture the ' + direction + ' view',
        'After the pose check, the controller allows 150 ms for the video stream to catch up. It attaches a new JPEG with its direction.' +
          (angle < 0 ? ' The final heading stays held.' : ''),
        view + ' · fresh frame',
        { capture: view, links: ['motion>camera', 'intent>camera'], active: ['robot'] },
      )
    }
  } else if (id === 'view' || id === 'capture') {
    classify(
      'chat · current view',
      'An explicit visual question matches a local rule. MINERVA keeps the current angle and asks for a frame newer than the request.',
      true,
    )
    if (id === 'capture') {
      add(
        'camera',
        'Camera timeout',
        'Discard the stale image',
        'A capture error clears the frame buffer. No fresh image arrives within two seconds. The prompt explicitly reports the missing view.',
        '0 images · timeout',
        { trouble: true },
      )
      add(
        'camera',
        'Reconnect',
        'Restart camera capture',
        'The camera worker retries with increasing delays. New frames become available for the next request. This reply still carries no image.',
        'Feed restored · current prompt unchanged',
      )
    } else
      add(
        'camera',
        'Current frame',
        'Sample the current angle',
        'A fresh frame arrives after the request. This route has no turn or scan.',
        'Current · 1 new image',
        { capture: 'Current' },
      )
  } else if (id === 'self') {
    classify(
      'chat · self reference',
      'A question about MINERVA’s own body requests the bundled reference photo. The assistant does not turn to look at itself.',
    )
    add(
      'camera',
      'Reference',
      'Use the reference photo',
      'The controller attaches the saved image of Reachy’s body instead of reading the live camera.',
      'Self · bundled image',
      { capture: 'Reference', links: ['intent>camera'] },
    )
  } else {
    classify(
      id === 'reason' ? 'chat · reasoning on' : 'chat · no images',
      id === 'idle'
        ? 'A standalone greeting routes directly to chat. After the first accepted turn the body can engage in background tracking.'
        : (typed
            ? 'Typed input is always chat. '
            : c.wake
              ? 'The greeting passes the address gate. '
              : 'The idle listener accepts requests without a name. ') +
            llm +
            ' chooses a text-only reply. Camera frames remain outside the conversation.',
      id === 'idle',
    )
  }
  generate()
  if (id === 'view') {
    views = []
    request = 'Can you try again?'
    reply = 'I still see the blue sofa. There’s a lamp beside it.'
    listen()
    classify(
      'chat · current view retry',
      typed
        ? 'The previous typed question requests a fresh frame without another movement.'
        : 'This follow-up arrives within 12 seconds of the current-view reply. The original visual question is reused without repeating any physical movement.',
      true,
    )
    request = scenario.request
    add(
      'camera',
      'Retry',
      'Take a new picture',
      'The old image is excluded. Only a frame newer than the retry can accompany this request.',
      'Current · replacement image',
      { capture: 'Current', clear: true },
    )
    generate()
  }
  if (id === 'idle') {
    if (c.autonomy && c.tracking) {
      add(
        'camera',
        'Camera',
        'Sample an idle frame',
        'With no deliberate angle held, visual attention samples the camera up to four times per second. This separate stream stays local.',
        '320 × 192 · BGR',
        { links: ['camera>yunet'] },
      )
      add(
        'yunet',
        'YuNet',
        'Locate the largest face',
        'YuNet detects face boxes and landmarks. The worker keeps the direction of the largest face and can fall back to scene changes. No identity is inferred.',
        'Offset +0.38 · left of center',
        { model: 'yunet' },
      )
    }
    if (c.autonomy)
      add(
        'autonomy',
        'Autonomy',
        'Plan background motion',
        c.tracking
          ? 'The body eases its gaze toward the detected face. A deliberate turn or gesture would take priority.'
          : 'Face tracking is off. Only the idle motion generator contributes to this pose.',
        c.tracking ? 'Gaze left · +6°' : 'Idle · breathing',
        {
          active: ['motion', 'robot'],
          links: [...(c.tracking ? ['yunet>autonomy'] : []), 'autonomy>motion', 'motion>robot'],
          to: { yaw: c.tracking ? 6 : 0, z: 2 },
        },
      )
    else
      add(
        'robot',
        'Idle',
        'Hold position',
        'Disabling autonomy suspends idle poses, listening indicators and face tracking. Explicit commands remain available.',
        'No background movement',
        { links: [] },
      )
  }
  return steps
}

// A seek always derives the same pose. No animation state leaks from a previous turn.
export function poseAt(step: Step, fraction: number, c: Config): Pose {
  const t = Math.max(0, Math.min(1, fraction))
  const k = t * t * (3 - 2 * t)
  const p = { ...step.from }
  for (const key of Object.keys(p) as (keyof Pose)[]) p[key] += (step.to[key] - p[key]) * k
  const envelope = Math.sin(Math.PI * t)
  if (step.activity === 'listen' && c.emotions) {
    const swing = 5 * Math.sin(2 * Math.PI * 10 * t) * Math.min(1, 8 * envelope)
    p.left -= swing
    p.right += swing
  }
  if (step.activity === 'talk') p.pitch += 2.3 * envelope * Math.sin(t * 8 * Math.PI)
  if (step.activity === 'nod') p.pitch += 6 * envelope * Math.sin(t * 2 * Math.PI)
  if (step.activity === 'thinking' || step.activity === 'joy') {
    p.roll += (step.activity === 'joy' ? 8 : -7) * envelope
    p.pitch -= 4 * envelope
    p.left -= 24 * envelope
    p.right += 24 * envelope
  }
  return p
}
