import asyncio
import io
import re
from pathlib import Path
from types import SimpleNamespace

import edge_tts
import pytest

from config import settings
from core.tts_engine import EDGE_DEFAULT_VOICES, EDGE_SAMPLE_RATE, EDGE_UNSUPPORTED_LANGUAGES, TTSManager, TTSUnavailable


@pytest.fixture
def edge(monkeypatch):
    calls = []

    class Communicate:
        # Keep the installed library's signature: no output_format argument.
        def __init__(self, text, voice):
            calls.append({"text": text, "voice": voice})

        async def save(self, path):
            calls[-1]["path"] = Path(path)
            Path(path).write_bytes(b"ID3test-audio")

    monkeypatch.setattr(edge_tts, "Communicate", Communicate)
    monkeypatch.setattr(settings, "tts_voice_edge", "zh-CN-XiaoxiaoNeural")
    return calls


@pytest.mark.parametrize("language,expected", [
    ("zh", "zh-CN-XiaoxiaoNeural"),
    ("fr", "fr-FR-DeniseNeural"),
    ("FR_fr", "fr-FR-DeniseNeural"),
    ("en-US", "en-US-JennyNeural"),
    ("it", "it-IT-ElsaNeural"),
    ("no", "nb-NO-PernilleNeural"),
    ("sw", "sw-TZ-RehemaNeural"),
    ("sw-KE", "sw-TZ-RehemaNeural"),
])
def test_live_edge_selects_target_voice_and_returns_mp3(edge, language, expected):
    data, mime = asyncio.run(TTSManager().synthesize("test", language=language, engine="edge"))
    assert data == b"ID3test-audio"
    assert mime == "audio/mpeg"
    assert edge[0]["voice"] == expected
    assert edge[0]["path"].suffix == ".mp3"
    assert not edge[0]["path"].exists()


def test_live_edge_preserves_matching_preferred_voice(edge, monkeypatch):
    monkeypatch.setattr(settings, "tts_voice_edge", "fr-FR-HenriNeural")
    asyncio.run(TTSManager().synthesize("bonjour", language="fr", engine="edge"))
    assert edge[0]["voice"] == "fr-FR-HenriNeural"


@pytest.mark.asyncio
async def test_french_edge_audio_reaches_playback_before_synthesis_finishes(monkeypatch):
    import numpy as np
    import soundfile as sf

    recording = io.BytesIO()
    samples = .1 * np.sin(2 * np.pi * 440 * np.arange(EDGE_SAMPLE_RATE) / EDGE_SAMPLE_RATE)
    sf.write(recording, samples, EDGE_SAMPLE_RATE, format="MP3")
    audio = recording.getvalue()
    halfway = len(audio) // 2
    first_playback = asyncio.Event()
    blocks = []

    async def stream():
        yield {"type": "audio", "data": audio[:halfway]}
        await asyncio.wait_for(first_playback.wait(), 2)
        yield {"type": "audio", "data": audio[halfway:]}

    async def play_pcm(frames, sample_rate):
        assert sample_rate == EDGE_SAMPLE_RATE
        async for block in frames:
            blocks.append(block)
            first_playback.set()
        return bool(blocks)

    manager = TTSManager()
    monkeypatch.setattr(manager, "_edge_communicate", lambda *_: SimpleNamespace(stream=stream))
    playback = SimpleNamespace(play_pcm_async=play_pcm)
    assert await manager.speak("Bonjour", "fr", "edge", playback)
    decoded = np.concatenate(blocks)
    assert len(decoded) > EDGE_SAMPLE_RATE * .9
    assert np.max(np.abs(decoded)) > .05


def test_preview_honors_explicit_voice(edge):
    asyncio.run(TTSManager().synthesize("preview", voice="en-US-GuyNeural", language="fr", engine="edge"))
    assert edge[0]["voice"] == "en-US-GuyNeural"


def test_preview_endpoint_returns_playable_mime_and_forwards_language(edge, monkeypatch):
    from fastapi.testclient import TestClient
    import core.server as server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "edge-test")
    response = TestClient(server.app).post(
        "/api/tts/preview", headers={"X-TranscribePro-Token": "edge-test"},
        json={"text": "Bonjour", "language": "fr", "engine": "edge"},
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/mpeg"
    assert response.content == b"ID3test-audio"
    assert edge[0]["voice"] == "fr-FR-DeniseNeural"


def test_edge_defaults_cover_every_console_target_language():
    source = (Path(__file__).resolve().parents[1] / "src/shared/languages.ts").read_text(encoding="utf-8")
    codes = re.findall(r"'([a-z]+)'", source.split('] as const')[0])
    assert set(codes) - {"auto"} - EDGE_UNSUPPORTED_LANGUAGES <= EDGE_DEFAULT_VOICES.keys()


@pytest.mark.parametrize("lang_code", ["mg", "ht", "hmn"])
def test_edge_rejects_unsupported_languages_with_clear_error(edge, lang_code):
    manager = TTSManager()
    with pytest.raises(TTSUnavailable, match=r"Gemini Live"):
        asyncio.run(manager._synthesize_edge("Hello", language=lang_code))
    with pytest.raises(TTSUnavailable):
        asyncio.run(manager.synthesize("Hello", language=lang_code, engine="edge"))
    assert edge == []


@pytest.mark.parametrize("code,expected_voice", [
    ("fil", "fil-PH-BlessicaNeural"), ("uk", "uk-UA-PolinaNeural"),
    ("ne", "ne-NP-HemkalaNeural"), ("ro", "ro-RO-AlinaNeural"),
    ("bg", "bg-BG-KalinaNeural"), ("my", "my-MM-NilarNeural"),
    ("hu", "hu-HU-NoemiNeural"), ("el", "el-GR-AthinaNeural"),
    ("sr", "sr-RS-SophieNeural"), ("sk", "sk-SK-ViktoriaNeural"),
    ("mn", "mn-MN-YesuiNeural"), ("he", "he-IL-HilaNeural"),
    ("km", "km-KH-SreymomNeural"), ("lo", "lo-LA-KeomanyNeural"),
    ("hr", "hr-HR-GabrijelaNeural"), ("ka", "ka-GE-EkaNeural"),
    ("hy", "hy-AM-AnahitNeural"), ("lt", "lt-LT-OnaNeural"),
])
def test_edge_supports_new_languages(edge, code, expected_voice):
    assert EDGE_DEFAULT_VOICES[code] == expected_voice
    data, mime = asyncio.run(TTSManager().synthesize("test", language=code, engine="edge"))
    assert data == b"ID3test-audio" and mime == "audio/mpeg"
    assert edge[0]["voice"] == expected_voice


@pytest.mark.parametrize("failure", ["empty", "network", "timeout"])
def test_edge_failure_cleans_temp_file(monkeypatch, failure):
    paths = []

    class Communicate:
        def __init__(self, text, voice):
            pass

        async def save(self, path):
            paths.append(Path(path))
            if failure == "timeout":
                await asyncio.sleep(1)
            if failure == "network":
                raise OSError("network unavailable")

    monkeypatch.setattr(edge_tts, "Communicate", Communicate)
    manager = TTSManager()
    monkeypatch.setattr(manager, "EDGE_TTS_TIMEOUT_S", 0.01)
    with pytest.raises(TTSUnavailable, match={"empty": "no audio", "network": "network unavailable", "timeout": "timed out"}[failure]):
        asyncio.run(manager._synthesize_edge("test", language="fr"))
    assert len(paths) == 1
    assert not paths[0].exists()
