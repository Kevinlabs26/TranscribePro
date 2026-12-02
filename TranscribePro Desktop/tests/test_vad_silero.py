"""Tests for the layered VAD: Silero backend + energy fallback."""
import sys
from types import SimpleNamespace

import numpy as np
import pytest

from core.vad import EnergyBackend, SileroBackend, SpeechSegment, VADProcessor


def _loud(n=512):
    return np.ones(n, dtype=np.float32) * 0.5


def _quiet(n=512):
    return np.zeros(n, dtype=np.float32)


class FakeSherpaVad:
    """Mimics the sherpa-onnx VoiceActivityDetector surface."""

    def __init__(self, samples_per_segment=9600, trigger_after=3, sample_value=0.2):
        self._chunks = []
        self._queue = []
        self.samples_per_segment = samples_per_segment
        self.trigger_after = trigger_after
        self.sample_value = sample_value
        self.resets = 0

    def accept_waveform(self, samples):
        self._chunks.append(np.asarray(samples))
        if len(self._chunks) >= self.trigger_after:
            self._chunks.clear()
            self._queue.append(
                SimpleNamespace(start=0, samples=[self.sample_value] * self.samples_per_segment)
            )

    def is_speech_detected(self):
        return False

    def empty(self):
        return not self._queue

    @property
    def front(self):
        return self._queue[0]

    def pop(self):
        self._queue.pop(0)

    def reset(self):
        self.resets += 1
        self._chunks.clear()
        self._queue.clear()


def test_silero_constructor_uses_installed_api(monkeypatch, tmp_path):
    import sherpa_onnx
    from core.vad import _try_init_silero
    captured = {}
    def detector(config, buffer_size_in_seconds):
        captured.update(rate=config.sample_rate, silence=config.silero_vad.min_silence_duration)
        assert buffer_size_in_seconds == 60.0
        return FakeSherpaVad()
    monkeypatch.setattr("core.model_fetch.ensure_onnx_model", lambda *a, **k: tmp_path / "vad.onnx")
    monkeypatch.setattr(sherpa_onnx, "VoiceActivityDetector", detector)
    assert _try_init_silero(16000, 0.8) is not None
    assert captured["rate"] == 16000
    assert captured["silence"] == pytest.approx(0.8)


def test_silero_accepts_numpy_segment_samples():
    fake = FakeSherpaVad()
    fake._queue.append(SimpleNamespace(start=0, samples=np.full(9600, 0.2, dtype=np.float32)))
    seen = []
    owner = SimpleNamespace(sample_rate=16000, on_speech_segment=seen.append)
    SileroBackend(owner, fake)._drain()
    assert len(seen) == 1
    assert seen[0].audio_data.size == 9600


@pytest.fixture()
def no_silero(monkeypatch):
    monkeypatch.setattr("core.vad._try_init_silero", lambda *a, **k: None)


def test_auto_falls_back_to_energy_when_silero_unavailable(no_silero):
    vad = VADProcessor(engine="auto")
    assert vad.engine_name == "energy"
    assert isinstance(vad.backend, EnergyBackend)


def test_energy_backend_emits_segments():
    seen = []
    vad = VADProcessor(min_silence_duration=0.8, on_speech_segment=seen.append,
                       engine="energy")
    assert vad.engine_name == "energy"
    for _ in range(40):  # ~1.28 s of speech
        vad.process_audio(_loud())
    for _ in range(vad.silence_threshold_frames + 2):
        vad.process_audio(_quiet())
    assert len(seen) == 1
    seg = seen[0]
    assert isinstance(seg, SpeechSegment)
    assert seg.audio_data.shape[0] >= vad.sample_rate * 0.3


def test_energy_backend_drops_click_followed_by_silence():
    seen = []
    vad = VADProcessor(engine="energy", on_speech_segment=seen.append)
    vad.process_audio(_loud())
    for _ in range(vad.silence_threshold_frames + 2):
        vad.process_audio(_quiet())
    vad.flush()
    assert seen == []


def test_silero_backend_bridges_segments(monkeypatch):
    fake = FakeSherpaVad(samples_per_segment=9600, trigger_after=3)
    monkeypatch.setattr("core.vad._try_init_silero", lambda *a, **k: fake)
    seen = []
    vad = VADProcessor(on_speech_segment=seen.append, engine="auto")
    assert vad.engine_name == "silero"
    assert isinstance(vad.backend, SileroBackend)

    for _ in range(4):  # triggers one fake segment on the 3rd chunk
        vad.process_audio(_loud())
    assert len(seen) == 1
    seg = seen[0]
    assert seg.audio_data.dtype == np.float32
    assert abs(seg.end_time - seg.start_time - 0.6) < 0.01  # 9600 / 16000

    # short segments below the 300 ms floor are dropped
    fake.samples_per_segment = 1600  # 0.1 s
    before = len(seen)
    vad.process_audio(_loud())
    vad.process_audio(_loud())
    assert len(seen) == before


def test_silero_backend_drops_near_silent_segments(monkeypatch):
    fake = FakeSherpaVad(samples_per_segment=16000, trigger_after=1, sample_value=0.0005)
    monkeypatch.setattr("core.vad._try_init_silero", lambda *a, **k: fake)
    seen = []
    vad = VADProcessor(on_speech_segment=seen.append, engine="auto")

    vad.process_audio(_loud())

    assert seen == []


def test_silero_requested_but_missing_degrades(no_silero):
    vad = VADProcessor(engine="silero")
    assert vad.engine_name == "energy"
    vad.process_audio(None)  # never raises


def test_reset_resets_active_backend(monkeypatch):
    fake = FakeSherpaVad(trigger_after=10**9)  # never emits
    monkeypatch.setattr("core.vad._try_init_silero", lambda *a, **k: fake)
    vad = VADProcessor(engine="silero")
    vad.process_audio(_loud())
    vad.reset()
    assert fake.resets == 1
