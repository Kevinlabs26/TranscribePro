import numpy as np
import pytest


def _tone(freq: float, seconds: float = 0.6, sr: int = 16000, amp: float = 0.3) -> np.ndarray:
    t = np.arange(int(sr * seconds), dtype=np.float32) / sr
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def test_diarizer_available_and_status():
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(threshold=0.6)
    assert d.is_available() is True
    status = d.status()
    assert status["available"] is True
    assert status["speakers_seen"] == 0


def test_same_voice_keeps_same_id():
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(threshold=0.55)
    a = _tone(220.0)
    b = _tone(220.0, amp=0.28)
    id1 = d.identify(a, 16000)
    id2 = d.identify(b, 16000)
    assert id1 == 1
    assert id2 == 1


def test_different_voices_get_new_ids():
    from core.speaker_diarization import SpeakerDiarizer

    # Low threshold makes matching looser; use high threshold so distinct tones split.
    d = SpeakerDiarizer(threshold=0.85)
    low = _tone(180.0)
    high = _tone(1200.0)
    noise = np.random.default_rng(0).normal(0, 0.2, size=int(16000 * 0.7)).astype(np.float32)

    id_low = d.identify(low, 16000)
    id_high = d.identify(high, 16000)
    id_noise = d.identify(noise, 16000)

    assert id_low == 1
    assert id_high >= 1
    # At least two distinct clusters for clearly different spectra
    assert len({id_low, id_high, id_noise}) >= 2


def test_short_or_silent_returns_zero():
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer()
    assert d.identify(np.zeros(100, dtype=np.float32), 16000) == 0
    assert d.identify(np.zeros(8000, dtype=np.float32), 16000) == 0


def test_reset_clears_centroids():
    from core.speaker_diarization import SpeakerDiarizer

    d = SpeakerDiarizer(threshold=0.6)
    d.identify(_tone(300.0), 16000)
    assert d.status()["speakers_seen"] == 1
    d.reset()
    assert d.status()["speakers_seen"] == 0
    assert d.identify(_tone(300.0), 16000) == 1


def test_config_allows_diarization_toggle():
    from config import Settings

    s = Settings(speaker_diarization_enabled=True, speaker_similarity_threshold=0.75)
    assert s.speaker_diarization_enabled is True
    assert s.speaker_similarity_threshold == 0.75

    s2 = Settings(speaker_similarity_threshold=2.0)
    assert s2.speaker_similarity_threshold == 0.95


def test_pipeline_resolve_speaker_send_is_me(monkeypatch):
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection

    monkeypatch.setattr(settings, "speaker_diarization_enabled", True)
    pipe = AudioTranslationPipeline(PipelineDirection.SEND, "zh", "en")

    class Seg:
        audio_data = _tone(440.0)
        sample_rate = 16000

    # _resolve_speaker_id now returns (speaker_id, diarization_failed)
    # so the data dict can carry a 'diarization_failed' flag.
    assert pipe._resolve_speaker_id(Seg()) == (2, False)


def test_pipeline_resolve_speaker_receive_diarization(monkeypatch):
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection
    from core import speaker_diarization as sd

    monkeypatch.setattr(settings, "speaker_diarization_enabled", True)
    monkeypatch.setattr(settings, "speaker_similarity_threshold", 0.6)

    class FakeDiarizer:
        def is_available(self):
            return True

        def set_threshold(self, t):
            pass

        def configure(self, **kwargs):
            pass

        def identify(self, audio, sr):
            return 3

        def reset(self):
            pass

        def _ensure_neural(self):
            return False

    fake = FakeDiarizer()
    monkeypatch.setattr(sd, "speaker_diarizer", fake)
    # pipeline imported speaker_diarizer at module level — rebind there too
    import core.pipeline as pipeline_mod
    monkeypatch.setattr(pipeline_mod, "speaker_diarizer", fake)

    pipe = AudioTranslationPipeline(PipelineDirection.RECEIVE, "en", "zh")

    class Seg:
        audio_data = _tone(440.0)
        sample_rate = 16000

    # (id, not failed) — diarization ran and returned 3.
    assert pipe._resolve_speaker_id(Seg()) == (3, False)


def test_pipeline_receive_fallback_when_disabled(monkeypatch):
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection

    monkeypatch.setattr(settings, "speaker_diarization_enabled", False)
    pipe = AudioTranslationPipeline(PipelineDirection.RECEIVE, "en", "zh")

    class Seg:
        audio_data = _tone(440.0)
        sample_rate = 16000

    # Diarization not enabled — this is the clean "not configured" path,
    # so diarization_failed must be False (NOT True). The fallback only
    # flips to True when diarization was attempted and crashed, which is
    # the bug round 25 was guarding against (silent identical fallbacks).
    assert pipe._resolve_speaker_id(Seg()) == (1, False)


def test_pipeline_resolve_speaker_failed_path_signals_failure(monkeypatch):
    """Round 25: when diarization is enabled but the identify() call
    raises, the fallback must surface that fact. Before the fix the
    fallback returned plain `1` which was indistinguishable from the
    "diarization not enabled" path — operators could not tell from the
    data whether diarization was broken or just not configured."""
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection
    from core import speaker_diarization as sd

    monkeypatch.setattr(settings, "speaker_diarization_enabled", True)

    class BrokenDiarizer:
        def is_available(self):
            return True

        def configure(self, **kwargs):
            pass

        def identify(self, audio, sr):
            raise RuntimeError("sherpa-onnx crashed")

    monkeypatch.setattr(sd, "speaker_diarizer", BrokenDiarizer())
    import core.pipeline as pipeline_mod
    monkeypatch.setattr(pipeline_mod, "speaker_diarizer", BrokenDiarizer())

    pipe = AudioTranslationPipeline(PipelineDirection.RECEIVE, "en", "zh")

    class Seg:
        audio_data = _tone(440.0)
        sample_rate = 16000

    spk_id, failed = pipe._resolve_speaker_id(Seg())
    assert spk_id == 1, "fallback speaker must still be 1 (Other)"
    assert failed is True, (
        "diarization_failed must be True so the data dict can carry the"
        " speaker_id_fallback flag — the whole point of round 25."
    )
