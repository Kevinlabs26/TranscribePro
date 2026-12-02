import numpy as np
import pytest


def test_local_status_rejects_previous_device_configuration(monkeypatch):
    from config import MODELS_DIR, settings
    from core.asr_engine import ASRManager
    manager = ASRManager()
    monkeypatch.setattr(manager, '_faster_whisper_available', lambda: True)
    monkeypatch.setattr(settings, 'asr_local_model', 'tiny')
    monkeypatch.setattr(settings, 'asr_local_device', 'cpu')
    monkeypatch.setattr(settings, 'asr_local_compute_type', 'int8')
    manager._local_model = object()
    manager._local_model_key = ('tiny', 'cpu', 'int8', str(MODELS_DIR.resolve()))
    assert manager.local_status()['loaded'] is True
    monkeypatch.setattr(settings, 'asr_local_device', 'cuda')
    assert manager.local_status()['loaded'] is False


@pytest.mark.asyncio
@pytest.mark.parametrize(("language", "recognized", "expected"), [
    ("en", " hello world ", "hello world"),
    ("zh", " 請開會 ", "请开会"),
])
async def test_local_asr_uses_mock_model(monkeypatch, language, recognized, expected):
    from config import settings
    from core.asr_engine import ASRManager

    manager = ASRManager()
    monkeypatch.setattr(settings, "asr_engine", "local")
    monkeypatch.setattr(settings, "asr_local_model", "tiny")
    monkeypatch.setattr(settings, "asr_local_device", "cpu")
    monkeypatch.setattr(settings, "asr_local_compute_type", "int8")

    class FakeSegment:
        text = recognized

    class FakeInfo:
        pass

    class FakeModel:
        def transcribe(self, audio, **kwargs):
            assert isinstance(audio, np.ndarray)
            assert audio.dtype == np.float32
            assert kwargs.get("vad_filter") is False
            assert kwargs["initial_prompt"] is None
            return [FakeSegment()], FakeInfo()

    monkeypatch.setattr(manager, "_ensure_local_model", lambda: FakeModel())
    monkeypatch.setattr(manager, "_glossary_prompt", lambda: "")

    audio = np.zeros(16000, dtype=np.float32)
    audio[100:400] = 0.1
    text, lang, provider = await manager.transcribe(audio, sample_rate=16000, language=language)
    assert text == expected
    assert lang == language
    assert provider.startswith("local:")


@pytest.mark.asyncio
async def test_local_asr_missing_package_message(monkeypatch):
    from config import settings
    from core.asr_engine import ASRManager

    manager = ASRManager()
    monkeypatch.setattr(settings, "asr_engine", "local")

    def boom():
        raise RuntimeError("faster-whisper is not installed. Run: pip install faster-whisper")

    monkeypatch.setattr(manager, "_ensure_local_model", boom)

    with pytest.raises(RuntimeError, match="faster-whisper"):
        await manager.transcribe(np.zeros(8000, dtype=np.float32), sample_rate=16000, language="en")


def test_local_status_reports_package(monkeypatch):
    from core.asr_engine import ASRManager

    manager = ASRManager()
    monkeypatch.setattr(manager, "_faster_whisper_available", lambda: False)
    status = manager.local_status()
    assert status["available"] is False
    assert status["engine"] == "faster-whisper"
    assert "models_dir" in status


def test_asr_engine_accepts_local():
    from config import Settings

    s = Settings(asr_engine="local", asr_local_model="base", asr_local_device="cpu")
    assert s.asr_engine == "local"
    assert s.asr_local_model == "base"


def test_asr_engine_rejects_unknown_local_model():
    from config import Settings

    s = Settings(asr_local_model="not-a-model")
    assert s.asr_local_model == "tiny"
