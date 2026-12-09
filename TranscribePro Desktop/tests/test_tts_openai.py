"""Tests for streaming OpenAI-compatible TTS and voice style instructions."""

import json
from types import SimpleNamespace

import httpx
import numpy as np
import pytest

from config import settings
from core.tts_engine import TTSManager, TTSUnavailable
from core.tts_openai import OPENAI_TTS_SAMPLE_RATE, _build_openai_tts_request


@pytest.mark.asyncio
async def test_openai_tts_streams_pcm_at_24khz(monkeypatch):
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "tts_provider_profile", "openai-tts")
    monkeypatch.setattr(settings, "tts_openai_voice", "coral")
    monkeypatch.setattr(settings, "tts_openai_instructions", "Speak calmly")
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "openai-tts",
        "base_url": "https://api.openai.com/v1",
        "api_key": "sk-test",
        "api_format": "chat_completions",
        "tts_model": "gpt-4o-mini-tts",
    }])

    captured_payloads = []
    pcm_samples = (np.ones(OPENAI_TTS_SAMPLE_RATE // 4, dtype="<i2") * 1000).tobytes()

    def handle(request):
        captured_payloads.append(json.loads(request.content))
        return httpx.Response(200, content=pcm_samples)

    original_client = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: original_client(transport=httpx.MockTransport(handle), **kwargs))

    played_blocks = []
    played_rates = []

    async def play_pcm_async(chunks, sample_rate):
        played_rates.append(sample_rate)
        async for chunk in chunks:
            played_blocks.append(chunk)
        return True

    manager = TTSManager()
    spoken = await manager.speak("Bonjour tout le monde", "fr", "openai", SimpleNamespace(play_pcm_async=play_pcm_async))
    assert spoken is True
    assert played_rates == [OPENAI_TTS_SAMPLE_RATE]
    assert sum(len(block) for block in played_blocks) == len(pcm_samples) // 2
    assert captured_payloads[0]["response_format"] == "pcm"
    assert captured_payloads[0]["voice"] == "coral"
    assert captured_payloads[0]["instructions"] == "Speak calmly"


@pytest.mark.asyncio
async def test_openai_tts_falls_back_to_buffered_wav_when_pcm_fails(monkeypatch):
    monkeypatch.setattr(settings, "offline_mode", False)
    manager = TTSManager()

    async def fail_pcm(self, _text, voice=None):
        raise TTSUnavailable("PCM unsupported")
        yield  # pragma: no cover

    async def fake_synthesize(self, _text, language=None, engine=None):
        assert engine == "openai"
        return b"RIFF\x00\x00\x00\x00WAVE", "audio/wav"

    played = []

    async def play_pcm_async(chunks, _sample_rate):
        async for _chunk in chunks:
            pass
        return True

    async def play_async(audio):
        played.append(audio)
        return True

    monkeypatch.setattr(TTSManager, "_stream_openai_pcm", fail_pcm)
    monkeypatch.setattr(TTSManager, "synthesize", fake_synthesize)

    spoken = await manager.speak("Hello", "en", "openai", SimpleNamespace(
        play_pcm_async=play_pcm_async,
        play_async=play_async,
    ))
    assert spoken is True
    assert played == [b"RIFF\x00\x00\x00\x00WAVE"]


def test_openai_tts_instructions_and_loopback_key_policy(monkeypatch):
    monkeypatch.setattr(settings, "tts_provider_profile", "local-tts")
    monkeypatch.setattr(settings, "tts_openai_instructions", "Warm tone")

    # Loopback gateways may omit API key; tts-1 must omit instructions.
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "local-tts",
        "base_url": "http://127.0.0.1:8317/v1",
        "api_key": "",
        "tts_model": "tts-1",
    }])
    base_url, headers, payload = _build_openai_tts_request("Salut", None, "pcm")
    assert base_url == "http://127.0.0.1:8317/v1"
    assert headers == {}
    assert "instructions" not in payload

    # Remote HTTPS endpoints must still require an API key.
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "local-tts",
        "base_url": "https://api.openai.com/v1",
        "api_key": "",
        "tts_model": "gpt-4o-mini-tts",
    }])
    with pytest.raises(TTSUnavailable, match="requires an API key"):
        _build_openai_tts_request("Salut", None, "pcm")
