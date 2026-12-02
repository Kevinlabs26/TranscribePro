import numpy as np
import pytest


def _tone(freq: float, seconds: float = 0.6, sr: int = 16000, amp: float = 0.3) -> np.ndarray:
    t = np.arange(int(sr * seconds), dtype=np.float32) / sr
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def test_configure_backend_and_model():
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(backend="auto", model_id="titanet_small")
    assert d.model_id == "titanet_small"
    d.configure(backend="acoustic", model_id="eres2net_base", threshold=0.7)
    assert d.backend == "acoustic"
    assert d.model_id == "eres2net_base"
    assert d.threshold == 0.7


def test_acoustic_forced_never_needs_sherpa(monkeypatch):
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(backend="acoustic", threshold=0.55)
    monkeypatch.setattr(d, "sherpa_installed", lambda: False)
    monkeypatch.setattr(d, "_ensure_neural", lambda: False)
    id1 = d.identify(_tone(220.0), 16000)
    id2 = d.identify(_tone(220.0, amp=0.25), 16000)
    assert id1 == 1
    assert id2 == 1
    assert d.status()["backend_active"] == "acoustic"


def test_neural_identify_uses_manager(monkeypatch):
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(backend="neural", threshold=0.5)

    class FakeManager:
        def __init__(self):
            self.num_speakers = 0
            self._speakers = {}

        def search(self, emb, threshold=0.5):
            # Match first registered if any
            for name in self._speakers:
                return name
            return ""

        def add(self, name, emb):
            self._speakers[name] = emb
            self.num_speakers = len(self._speakers)
            return True

        @property
        def all_speakers(self):
            return list(self._speakers.keys())

        @property
        def dim(self):
            return 4

    class FakeStream:
        def accept_waveform(self, sr, samples):
            self.sr = sr
            self.samples = samples

        def input_finished(self):
            return None

    class FakeExtractor:
        dim = 4

        def create_stream(self):
            return FakeStream()

        def is_ready(self, stream):
            return True

        def compute(self, stream):
            return [0.1, 0.2, 0.3, 0.4]

    monkeypatch.setattr(d, "_ensure_neural", lambda: True)
    d._extractor = FakeExtractor()
    d._manager = FakeManager()
    d._neural_dim = 4

    a = d.identify(_tone(300.0), 16000)
    b = d.identify(_tone(300.0), 16000)
    assert a == 1
    assert b == 1
    assert d._manager.num_speakers == 1


def test_neural_fallback_to_acoustic_when_ensure_fails(monkeypatch):
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(backend="neural", threshold=0.55)
    monkeypatch.setattr(d, "_ensure_neural", lambda: False)
    spk = d.identify(_tone(400.0), 16000)
    assert spk == 1
    assert d.status()["backend_active"] == "acoustic"


def test_status_lists_models():
    from core.speaker_diarization import SpeakerDiarizer, SPEAKER_EMBEDDING_MODELS

    d = SpeakerDiarizer()
    status = d.status()
    assert "eres2net_base" in status["models"]
    assert set(status["models"]) == set(SPEAKER_EMBEDDING_MODELS)


def test_config_accepts_neural_fields():
    from config import Settings

    s = Settings(
        speaker_diarization_enabled=True,
        speaker_diarization_backend="neural",
        speaker_embedding_model="titanet_small",
    )
    assert s.speaker_diarization_backend == "neural"
    assert s.speaker_embedding_model == "titanet_small"
