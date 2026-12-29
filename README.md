# MINERVA Brain

**MINERVA** stands for **Machine Intelligence for Natural Engagement, Reasoning, Vision, and Actioning**.

An interactive 3D view of the **Reachy Mini expressive speech pipeline**. Watch a live session or follow a scripted request through 15 connected stages. Open any of nine networks to explore how it transforms data.

![MINERVA Brain running the room scan](docs/brain.png)

[Watch the arcs react to speech](docs/speaking-rim.mp4) · [Orbit the sphere in 12 seconds](docs/brain-orbit.mp4) · [Follow a camera view into attention](docs/brain-walkthrough.mp4) · [See the first four stages at 2× speed](docs/path-fade.mp4)

## Run the standalone walkthrough

Use Node.js 22.12 or newer and npm. The project was tested on Node.js 24.

```sh
git clone https://github.com/kevinrvaz/MINERVA_activity_visualization.git
cd MINERVA_activity_visualization
npm ci
npm run view
```

Open the local URL printed by Vite in a WebGL2 browser. Once the dependencies are installed, the app runs offline. It bundles its fonts, models of the robot, illustrations and example data. No Python environment, microphone, camera, robot, Ollama server or model weights are needed. The viewer sends no commands to Reachy.

To serve a static copy, run `npm run build` then `npm run serve:dist`. The contents of `dist/` can also be served from a subdirectory over HTTP. The simulation worker and asset loading require a web origin.

## Watch a live conversation

[Live brain preview](docs/live-brain.png) · [A measured call beside the teaching diagram](docs/live-network.png). Both screenshots use test inputs from the local server.

Live mode requires a separate checkout of the Reachy Mini expressive speech pipeline with support for `expressive-ai --brain`. These commands assume the two repositories are side by side. Start in the viewer directory and keep the same terminal open.

```sh
npm ci
npm run build
export MINERVA_BRAIN_DIST="$PWD/dist"
cd ../reachy_mini_expressive_speech_pipeline/expressive_ai
uv run expressive-ai --brain
```

The assistant opens the live brain in your default browser. It serves the built files directly, so you can leave Vite off. If a tab doesn't open, use the private URL printed in the terminal. The assistant needs its usual robot, models and audio setup. Rebuild the viewer after changing its source. If you start a new terminal, set `MINERVA_BRAIN_DIST` again to the absolute path of the viewer's `dist/` folder.

| Assistant flags   | What opens        |
| ----------------- | ----------------- |
| None              | Assistant only    |
| `--brain`         | Live brain        |
| `--rerun`         | Rerun diagnostics |
| `--brain --rerun` | Both viewers      |

Use **Overview** for the latest accepted words, the reply and how much speech finished playing. The microphone meter shows RMS in dBFS. The speaker meter and the vibrating outer arcs follow the same audio level that drives Reachy’s speech gestures. Orange paths can light up together. The strongest connection follows the conversation, while background tracking stays dim. **Map** shows the individual connections. **Robot view** follows Reachy's head pose and nine joint sensors.

**Pause view** freezes the displayed readings. Opening a network also freezes them. The assistant keeps running and the browser keeps receiving snapshots. Press **Escape** to return to the same moment or **Go live** to jump to the newest readings. **Activity** lists recent calls, local routing decisions, movements and playback events. **Session** shows the effective settings and turn timings.

Each network separates measured inputs, outputs and durations from its **Simulation** or **Recorded example**. A multimodal Ollama call has one duration for vision and reply generation. Internal activations and the layers in the teaching diagram are illustrative.

### Stream and privacy

Python serves a read-only, per-session event stream at `/api/v1/events` on a random loopback port. Version 1 sends full snapshots up to 25 times per second and a heartbeat during idle periods. A slow reader can skip ahead. The feed keeps the current accepted request and three preceding exchanges, up to 32 recent foreground operations and the latest background readings in memory. Each text field is capped at 4,096 characters. Treat the session URL as private.

The stream includes accepted words, replies, level summaries, model timings and pose readings. It excludes audio samples, camera images, ignored transcripts, system prompts and private reasoning. The browser cannot send commands to the robot. Rerun has separate media diagnostics. Closing the browser leaves the assistant running. Stopping the assistant closes the stream. If the connection drops, live activity clears and the viewer retries. A paused snapshot stays visible with its connection status.

## Follow a request

1. Press **Play** on the opening room scan, “Hey MINERVA, look around for my keys.” The caption next to the current region describes what changes. A small moving label identifies what the main connection carries. Bright orange marks the main signal, thinner paths show supporting activity, and dashed paths carry feedback. Earlier connections fade back to blue over three seconds.
2. Point to a region or its name to light it up. Select **Hearing** to reveal its four stages. Each icon on the sphere matches a row in the list. Opening a region keeps the walkthrough running. Selecting a network in Learn pauses playback and zooms into that network. Click empty space or press **Escape** to close the region.
3. At step 12, open **Vision encoder** and choose **Right**. The encoder samples the illustration and divides it into 36 patches. Visit **Pooling** to see how groups of nine patches become four summaries. Choose **Before** or **After** to highlight the corresponding data in 3D. **Inspect values** opens the underlying numbers.
4. At **Project**, choose **Follow into Gemma 4 E4B** or **Follow into Bolt E4B**. The decoder receives four visual tokens per image in capture order. **Right 1** highlights the upper-left quarter of the right view. Choose **keys** and advance to [**Attention**](docs/attention.png) to see which earlier pieces carry the most weight in the selected head.
5. Select **Brain**, press **Escape**, or use browser Back to restore the previous group, camera and playback position. A running walkthrough resumes. A paused one stays paused.

![Comparing 36 patches with four pooled regions in the vision encoder](docs/compare.png)

### Reading the sphere

The [Reasoning core](docs/core.png) contains Intent and the language model. The **Memory** ring carries earlier replies back to the model. Four sections surround Memory. **Hearing** and **Vision** take in sound and images. **Movement** and **Speech** control the robot and its voice. A signal can skip the core. For example, face tracking sends the direction of a face straight to the movement controller through Autonomy.

Each region keeps its own color on the sphere. The amber label and caption identify the current step. In the room scan, the highlight moves from [Hearing at step 1](docs/brain.png) to [Vision at step 12](docs/vision-route.png). Orange paths show which connections that step uses. Jump to a step from **Walkthrough** or drag the timeline.

[Watch the pulse move through the brain](docs/wisps.mp4) as the room scan moves from step 4 to step 7. During **Hearing**, peaks in the simulated input waveform brighten the dim inner fibers and the translucent sections in their own colors. The outer wisps swell more gently. Typed input stays quiet. During **Movement**, the wisps turn jade green, then fade back to blue as the camera takes over. **Reduce motion** keeps the glow steady.

Point to a label to light up its part of the sphere. Click **Hearing**, **Vision**, **Movement** or **Speech** on the sphere or its label to [lift the section out](docs/section-motion.mp4). Click again or press **Escape** to seat it. When a section processes the current step, it slides toward the purple Memory ring. You can see both motions together by opening **Vision** and stepping through the room scan from step 6 to step 9.

Drag to see the [view from above](docs/brain-above.png). Reasoning and Memory stay in place. You can select the four sections by their illuminated edges. Three blue arcs frame the sections and dim when you focus on a region.

[Watch the arcs vibrate during speech](docs/speaking-rim.mp4). Short bands lift away from the rim as MINERVA speaks and settle between syllables. In live mode the speaker meter drives the motion independently of the microphone. To preview it in the room scan, play **Step 15 · Playback**. The motion follows the illustrated output waveform. **Reduce motion** keeps the bands still.

In **Inspect**, choose a pipeline stage to read its status, incoming and outgoing signals, and source location. Inside a network, choose a layer and head, click a cell, or double-click a stage to expand its tensor. The 50 before-and-after examples in **Learn** use the same traces as the inspector. Miniatures sample large arrays and scale them for readability. Where both samples occupy one operation, select either side to see its outline.

**Experiment** changes the pipeline input, recognition, language model, voice, gain, wake-word policy, interruption, tracking and motion settings. Controls inside a network affect its example. **Highlight route** dims connections outside the scenario. Open **Robot view** during a turn to see the moving body, head platform and antennas. Hide the shell to follow the six Stewart linkages.

The title above the scene opens all 14 scenarios. Try **Reasoning** for streaming recognition, **Background speech** with and without a wake word, **Interrupt speech** for echo cancellation and partial delivery, or **Face tracking & idle** for the independent camera-to-motion path. The other examples cover everyday conversation, a current-view retry, a self portrait, direct movement, expression and gesture, sleep and wake, and camera, recognition and control failures.

### Navigation

| Action                           | Control                                                |
| -------------------------------- | ------------------------------------------------------ |
| Orbit, pan, zoom                 | Drag, Shift + drag or right drag, wheel or pinch       |
| Zoom, turn, reset camera         | + / −, R, 0                                            |
| Next or previous step            | Right or left arrow                                    |
| Play or pause                    | Space                                                  |
| Expand the canvas                | F                                                      |
| Present the hologram             | C in the brain view. Move the pointer to show controls |
| Open the network library or help | L or ?                                                 |
| Close a dialog, tensor or view   | Escape                                                 |

**Key labels** cycles between the six groups, all 15 stage names and a clear view. **Map** shows each branch as a separate object. Turn on **Reduce motion** in Help for instant transitions. Direct links use the URL fragments `#pipeline`, `#presentation`, `#map`, `#robot` and `#network/<id>`. With WebGL2 unavailable the stage list, controls, comparisons, motor readouts and 2D tensor inspector remain usable.

[Expanded Hearing region](docs/regions.png) · [Presentation](docs/presentation.png) · [Vision route](docs/vision-route.png) · [Playback and echo](docs/playback-route.png) · [Map](docs/overview.png) · [Camera views](docs/scan.png) · [Robot](docs/robot.png) · [Cutaway](docs/cutaway.png) · [Vision example](docs/vision.png) · [Decoder](docs/gemma.png) · [3D tensor](docs/tensor.png)

## What the values mean

The **Scripted** walkthrough follows the local `reachy_mini_expressive_speech_pipeline/expressive_ai` source. Branches respond to the chosen settings. Utterances, room illustrations, timing, probabilities, motion and waveforms are illustrative. The timeline is an educational sequence of steps, including some concurrent work. The assistant does not run in the browser, and audio is visualized silently.

The seven networks marked **Simulation** run deterministic calculations with generated weights in a Web Worker. Dimensions are reduced and the language example uses a word and punctuation tokenizer. The equation panel and model specifications describe the original architecture where indicated. The heatmaps and 3D bars describe the example tensors. Changing a layer or head selects a slice from the calculation. The displayed candidate scores do not generate the scripted replies.

| Network ID           | Example                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `silero`             | Two-tone input, spectrum, temporal convolutions, LSTM and speech score                                                                |
| `smart-turn`         | Recorded ONNX run on an eight-second synthetic pulsed chirp                                                                           |
| `qwen-asr`           | 24 encoder blocks and 28 causal decoder blocks                                                                                        |
| `cohere`             | 48 encoder blocks, a 4-bit quantization example and eight cross-attentive decoder blocks                                              |
| `gemma4`, `bolt-e4b` | Two 42-layer E4B examples with grouped queries, local and full attention, shared keys and values, gated MLPs and per-layer embeddings |
| `vision`             | 16 blocks and 12 heads, spatial pooling and projection into the demo decoder                                                          |
| `yunet`              | Recorded ONNX run on a 640 × 640 checkerboard and disk. The assistant uses 320 × 192 frames                                           |
| `kokoro`             | Contextual units, duration, pitch, a Machine preset and an illustrative sinusoidal output                                             |

The two recordings have independent inputs. Their grids are sampled, with full-tensor shapes and statistics. `public/examples/` includes their runtime and model revision metadata. The **Recorded** badge distinguishes them from simulations.

## Development

```sh
npm run check
npm test
npx playwright install chromium
npm run test:e2e
```

The browser suite builds a production copy, starts its own loopback preview on port 4386 and writes screenshots to `test-results/`. It checks label placement, keyboard and touch controls, camera and playback restoration, the vision-to-language handoff and the WebGL2 fallback. Pixel tests measure the width and spacing of the rim at three zoom levels and from above. They check the vibrating bands during live speech, pauses and reduced motion. They also check the response of the wisps to sound and movement, the highlight on each region and the fading orange paths. The unit suite covers the gap between the rim and the four sections, 3D picking, all 50 comparisons, attention masks, layer selection, projected vectors, route consistency, cancellation and pose geometry.

- `src/brain/` builds the procedural hologram, its selectable signal paths, the animated light field and the bloom renderer.
- `src/live/` validates snapshots, maps concurrent operations to the sphere and displays real calls. The server lives in `expressive_ai/src/expressive_ai/brain.py`. The browser tests detect that checkout at the sibling path above or through `EXPRESSIVE_AI_ROOT`. The CLI test uses its Python virtual environment with simulated device and inference inputs. Native tests run with `uv run python -m unittest discover -s tests` in the assistant checkout.
- `src/pipeline/` contains the graph, scripted turns, poses and separate routing map. Inspector paths are relative to `expressive_ai/src/expressive_ai/`.
- `src/data/`, `src/engine/` and `src/scene/` define the model examples, calculations and interactive tensor geometry.
- `src/robot/` uses the original URDF transforms and a geometric inverse-kinematics solver. After replacing the corresponding source assets, run `python3 tools/rig.py` to regenerate the checked-in mesh and joint index.

The network explorer and ONNX examples were adapted from the local `neural_network_visualizer` project. The pipeline descriptions and robot geometry come from the local expressive speech project. See [third-party notices](public/THIRD-PARTY-NOTICES.txt), [expressive_ai license](public/expressive-ai-LICENSE) and [Reachy asset notice](public/reachy/NOTICE.md).
