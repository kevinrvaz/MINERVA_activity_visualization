"""Exercise the installed expressive_ai server with deterministic sensor inputs.

The only input to this fixture is a local pipe from Playwright. No microphone,
model weights, Ollama connection, browser launch or Reachy SDK are needed.
"""

import importlib.util
import math
import sys
import time
from pathlib import Path
from threading import Event, Thread

spec = importlib.util.spec_from_file_location("brain", sys.argv[1])
brain = importlib.util.module_from_spec(spec)
spec.loader.exec_module(brain)
config = {
    "mic": "local",
    "asr": "qwen-asr",
    "llm": "gemma4",
    "model": "gemma4:e4b",
    "voice": "machine",
    "gain": 6,
    "wake": False,
    "smart": True,
    "streaming": True,
    "interrupt": True,
    "emotions": True,
    "autonomy": True,
    "tracking": True,
}
stop = Event()


def sensors():
    while not stop.is_set():
        t = time.monotonic()
        brain.sensor("camera", online=True, width=1280, height=720)
        brain.sensor(
            "mic",
            listening=True,
            active=False,
            probability=0.04,
            ms=0.72,
            level=0.01 * (1 + math.sin(t * 13)),
        )
        brain.sensor("speaker", active=True, level=0.32 + 0.2 * math.sin(t * 19))
        brain.sensor(
            "robot",
            online=True,
            joints=[-3, 40.175, -36.237, 36.043, -31.944, 37.011, -34.718, -15, 20],
            pose={
                "body": -3,
                "yaw": 5.8,
                "pitch": -3,
                "roll": 2,
                "x": 0,
                "y": 0,
                "z": 0,
                "right": -15,
                "left": 20,
            },
        )
        brain.mark(
            "yunet",
            "Find faces",
            "camera>yunet",
            "yunet>autonomy",
            background=True,
            model="YuNet",
            detail="320 × 192 BGR",
            output="1 face",
        )
        brain.mark(
            "autonomy",
            "Update idle pose",
            "autonomy>motion",
            "motion>robot",
            background=True,
        )
        stop.wait(0.08)


with brain.serve(config, directory=Path("dist").resolve(), launch=False) as url:
    brain.phase("running")
    worker = Thread(target=sensors, daemon=True)
    worker.start()
    brain.set_turn(brain.new_turn())
    brain.accept("Minerva, what’s on the desk?", "chat", "current")
    brain.metric("first_audio", 1360)
    brain.metric("first_token", 450)
    brain.metric("asr_final", 83)
    with brain.span(
        "asr",
        "Transcribe speech",
        "vad>asr",
        model="Qwen3-ASR-1.7B",
        detail="2.3 s · 16 kHz",
    ) as call:
        time.sleep(0.08)
        call["output"] = "29 characters"
    with brain.span(
        "intent",
        "Classify request",
        "intent>llm",
        "llm>intent",
        model=config["model"],
        detail="29 characters",
    ) as call:
        time.sleep(0.05)
        call["output"] = "chat · view current"
    brain.start(
        "llm",
        "Multimodal reply",
        "intent>llm",
        "vision>llm",
        "camera>vision",
        model=config["model"],
        detail="0 prior exchanges · 1 image",
    )
    brain.update_turn(
        brain.turn_id(),
        reply="A cup and a notebook. The cup is blue.",
        delivered="A cup and a notebook.",
    )
    with brain.span(
        "tts",
        "Synthesize speech",
        "llm>tts",
        model="Kokoro-82M",
        detail="A cup and a notebook.",
    ) as call:
        time.sleep(0.03)
        call["output"] = "1.6 s · 48000 Hz"
    brain.start(
        "motion", "Perform action", "llm>motion", "motion>robot", detail="gesture"
    )
    brain.start(
        "speaker",
        "Play speech",
        "tts>speaker",
        "speaker>robot",
        "speaker>mic",
        detail="48000 Hz · WebRTC",
    )
    print(url, flush=True)
    try:
        for command in sys.stdin:
            if command.strip() == "stop":
                break
            brain.set_turn(brain.new_turn())
            brain.accept(command.strip(), "chat", "none")
    finally:
        stop.set()
        worker.join()
