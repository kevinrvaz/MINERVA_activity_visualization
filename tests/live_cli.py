"""Drive the real CLI with a software microphone and model doubles.

Only the device and inference boundaries are replaced. The CLI, worker queues,
classification rules, playback clock, dashboard capture, and HTTP server run.
"""

import contextlib
import io
import json
import select
import sys
import time
from types import SimpleNamespace
from unittest.mock import Mock, patch

import expressive_ai as app
import numpy as np
from expressive_ai.rerun import dashboard
from expressive_ai.rerun.reachy_vad import create_vad


class Microphone:
    def __init__(self):
        self.frames = 0
        self.text = ""
        self.deadline = 0.0

    def read(self):
        # Anchor samples to the device clock. Sleeping a full block on each
        # read accumulates scheduler delays and creates false microphone gaps.
        now = time.monotonic()
        self.deadline = max(self.deadline + 512 / 16000, now)
        time.sleep(self.deadline - now)
        if select.select([sys.stdin], [], [], 0)[0]:
            self.text = sys.stdin.readline().strip()
            self.frames = 18 if self.text else 0
        self.frames = max(0, self.frames - 1)
        return np.full((512, 1), 0.1 if self.frames else 0, np.float32)


mic = Microphone()


def frame():
    time.sleep(0.03)
    return np.zeros((48, 80, 3), np.uint8)


mini = SimpleNamespace(
    get_current_joint_positions=lambda: (np.zeros(7), [0, 0]),
    get_current_head_pose=lambda: np.eye(4),
    media=SimpleNamespace(
        get_frame=frame,
        get_audio_sample=mic.read,
        get_input_audio_samplerate=lambda: 16000,
        get_input_channels=lambda: 1,
        get_output_audio_samplerate=lambda: 24000,
        get_output_channels=lambda: 1,
        start_recording=Mock(),
        stop_recording=Mock(),
        start_playing=Mock(),
        stop_playing=Mock(),
        push_audio_sample=Mock(),
    ),
)


def voice(text, **kwargs):
    yield None, None, np.full(4800, 0.1, np.float32)


def recognize(listener):
    listener.session = SimpleNamespace(
        transcribe=lambda *a, **kw: SimpleNamespace(text=mic.text)
    )


def chat(**kwargs):
    if kwargs["stream"]:
        message = SimpleNamespace(
            thinking="private model thoughts",
            content="<sentence>There is a lamp.</sentence>",
        )
        return iter([SimpleNamespace(message=message)])
    content = json.dumps({"intent": "chat", "look": "current", "reasoning": False})
    return SimpleNamespace(message=SimpleNamespace(content=content))


def browser(url):
    print(url, file=sys.__stdout__, flush=True)
    return True


modules = {
    "kokoro": SimpleNamespace(KPipeline=lambda **kwargs: voice),
    "ollama": SimpleNamespace(
        Client=lambda **kwargs: contextlib.nullcontext(SimpleNamespace(chat=chat))
    ),
    "reachy_mini": SimpleNamespace(
        ReachyMini=lambda **kwargs: contextlib.nullcontext(mini)
    ),
    "reachy_mini.utils": SimpleNamespace(create_head_pose=Mock()),
}

with (
    patch.dict(sys.modules, modules),
    patch.object(app.brain.webbrowser, "open_new_tab", browser),
    patch.object(app.Listener, "warmup", recognize),
    patch.object(app, "SmartTurn", return_value=lambda samples: True),
    patch.object(
        dashboard,
        "create_vad",
        lambda **kw: create_vad(score=lambda samples: float(samples[0] > 0), **kw),
    ),
    patch.object(
        dashboard.rr,
        "RecordingStream",
        side_effect=AssertionError("Unexpected Rerun recording"),
    ),
    contextlib.redirect_stdout(io.StringIO()),
):
    app.main(
        [
            "--brain",
            "--llm",
            app.NEMOTRON,
            "--no-autonomy",
            "--no-emotions",
            "--no-barge-in",
        ]
    )
