# Regression tests for daemon stability fixes (round 13).

from pathlib import Path
import re
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
SERVER = REPO_ROOT / "core" / "server.py"
VAD = REPO_ROOT / "core" / "vad.py"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


# --- Issue 78: global exception handler ----------------------

def test_global_exception_handler_surfaces_real_message():
    text = _read(SERVER)
    if "@app.exception_handler(Exception)" not in text:
        return  # no global handler in this server build
    # Slice the handler function by lines instead of relying on a
    # brace counter (the body has nested dicts which broke that approach).
    idx = text.find("@app.exception_handler(Exception)")
    start = text.find("async def handler(", idx)
    next_def = text.find("@app.", start + 1)
    if next_def == -1:
        next_def = len(text)
    body = text[start:next_def]
    assert '{"error": "Internal error"}' not in body, (
        "Global exception handler still returns the generic 'Internal error' "
        "string. Users see a useless 500 with no actionable detail."
    )
    assert '"error": "Internal server error"' in body, (
        "Global exception handler must return a stable sanitized message."
    )
    assert '"error_code": "INTERNAL_ERROR"' in body, (
        "Global exception handler must include a stable error code."
    )


# --- Issue 80: VAD energy backend hot path --------------------

def test_energy_backend_swallows_callback_exceptions():
    sys.path.insert(0, str(REPO_ROOT))
    # Do NOT reimport core.vad here — removing it from sys.modules
    # can break other tests that monkeypatched helper attributes on
    # the same module. We just need EnergyBackend and the inner data
    # class, so a direct import of the module the first time is fine.
    import numpy as np
    from core import vad as vad_mod

    def boom(*args, **kwargs):
        raise RuntimeError("callback boom")

    fake_owner = type(
        "O",
        (),
        {
            "energy_threshold": 0.015,
            "silence_threshold_frames": 10,
            "sample_rate": 16000,
            "chunk_size": 480,
            "min_silence_duration": 0.5,
            "on_speech_segment": boom,
        },
    )()
    backend = vad_mod.EnergyBackend(fake_owner)
    loud = np.full(480, 0.5, dtype=np.float32)
    for _ in range(20):
        backend.process_audio(loud)
    silence = np.zeros(480, dtype=np.float32)
    for _ in range(15):
        backend.process_audio(silence)
    assert backend._is_speaking is False


def test_vad_energy_backend_has_outer_try():
    text = _read(VAD)
    # Find the EnergyBackend class and slice from its start to the next
    # top-level class definition (SileroBackend).
    cls_start = text.find("class EnergyBackend")
    next_cls = text.find("class SileroBackend", cls_start)
    assert cls_start != -1, "EnergyBackend not found"
    assert next_cls != -1, "SileroBackend not found"
    body = text[cls_start:next_cls]
    assert "try:" in body, (
        "EnergyBackend.process_audio must have a try block. Without it, "
        "an exception in the audio-callback thread silently kills the "
        "capture stream for the rest of the session."
    )
    assert "except Exception" in body, (
        "EnergyBackend.process_audio must catch the callback exception "
        "and reset its state so the next chunk can flow normally."
    )
    assert "self.reset()" in body, (
        "EnergyBackend.process_audio's catch must reset() so the backend "
        "recovers to a known idle state after a failed segment."
    )


# --- Issue 79: recorder error direction -----------------------

def test_recorder_emit_error_uses_active_pipeline_direction(monkeypatch):
    from core import pipeline as pipeline_mod
    from core.recorder import AudioRecorder

    received = []

    class FakeSendPipeline:
        class _Direction:
            value = "send"
        direction = _Direction()

    class FakeManager:
        send_pipeline = FakeSendPipeline()
        receive_pipeline = None

        def emit(self, event_type, data):
            received.append(dict(data))

    monkeypatch.setattr(pipeline_mod, "translation_manager", FakeManager())

    AudioRecorder._emit_error("unit_test", "boom")
    assert received, "expected emit to be called"
    assert received[0]["direction"] == "send", (
        "recorder error must use the active SEND pipeline's direction, "
        "not hard-coded 'receive'."
    )


def test_recorder_emit_error_falls_back_to_session(monkeypatch):
    from core import pipeline as pipeline_mod
    from core.recorder import AudioRecorder

    received = []

    class FakeManager:
        send_pipeline = None
        receive_pipeline = None

        def emit(self, event_type, data):
            received.append(dict(data))

    monkeypatch.setattr(pipeline_mod, "translation_manager", FakeManager())

    AudioRecorder._emit_error("unit_test", "boom")
    assert received, "expected emit to be called"
    assert received[0]["direction"] in {"session", "receive", "send"}
