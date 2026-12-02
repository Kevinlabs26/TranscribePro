import asyncio
import io
import wave
from types import SimpleNamespace
from unittest.mock import AsyncMock

import grpc
import numpy as np
import pytest
from google.cloud import texttospeech as tts
from google.cloud.texttospeech_v1.services.text_to_speech.transports import TextToSpeechGrpcAsyncIOTransport

from config import settings
from core import audio_capture, tts_engine
from core.audio_capture import AudioPlayback
from core.database import google_tts_characters, reserve_google_tts_characters
from core.tts_engine import TTSManager, TTSUnavailable


@pytest.mark.asyncio
@pytest.mark.parametrize(("interrupt", "voice"), [(False, "Kore"), (True, "Charon")])
async def test_google_sdk_stream_plays_on_selected_output_before_synthesis_ends(monkeypatch, interrupt, voice):
    month = "2098-04" if interrupt else "2098-03"
    monkeypatch.setattr(tts_engine, "google_tts_month", lambda: month)
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "tts_google_voice", voice)
    loop = asyncio.get_running_loop()
    first_write = asyncio.Event()
    writes = []
    pcm = b"\x00\x40" * 2880
    playback = AudioPlayback("6")

    async def stream(requests, context):
        config, line = [request async for request in requests]
        assert config.streaming_config.voice.name == f"fr-FR-Chirp3-HD-{voice}"
        assert config.streaming_config.voice.language_code == "fr-FR"
        assert config.streaming_config.streaming_audio_config.audio_encoding == tts.AudioEncoding.PCM
        assert config.streaming_config.streaming_audio_config.sample_rate_hertz == 24000
        assert line.input.text == "Ça va ?"
        assert google_tts_characters(month) == len("Ça va ?")
        yield tts.StreamingSynthesizeResponse(audio_content=pcm + pcm[:1])
        await first_write.wait()
        if interrupt:
            await context.abort(grpc.StatusCode.UNAVAILABLE, "connection lost")
        yield tts.StreamingSynthesizeResponse(audio_content=pcm[1:])

    class Output:
        active = False

        def start(self):
            self.active = True

        def write(self, data):
            assert playback.blocks_microphone()
            np.testing.assert_array_equal(data, np.full((2880, 1), 0.5, dtype=np.float32))
            writes.append("audio")
            loop.call_soon_threadsafe(first_write.set)

        def stop(self):
            self.active = False
            writes.append("drained")

        def abort(self):
            self.active = False
            writes.append("aborted")

        def close(self):
            pass

    def open_output(**options):
        assert options["device"] == 6 and options["samplerate"] == 24000
        return Output()

    monkeypatch.setattr(playback, "_device_options", lambda: (6, None))
    monkeypatch.setattr(audio_capture.sd, "OutputStream", open_output)
    server = grpc.aio.server()
    server.add_generic_rpc_handlers([grpc.method_handlers_generic_handler(
        "google.cloud.texttospeech.v1.TextToSpeech",
        {"StreamingSynthesize": grpc.stream_stream_rpc_method_handler(
            stream, request_deserializer=tts.StreamingSynthesizeRequest.deserialize,
            response_serializer=tts.StreamingSynthesizeResponse.serialize,
        )},
    )])
    port = server.add_insecure_port("127.0.0.1:0")
    await server.start()
    manager = TTSManager()
    manager._google_client = tts.TextToSpeechAsyncClient(transport=TextToSpeechGrpcAsyncIOTransport(
        channel=grpc.aio.insecure_channel(f"127.0.0.1:{port}"),
    ))
    try:
        speech = manager.speak("  Ça va ?  ", "fr", "google", playback)
        if interrupt:
            with pytest.raises(RuntimeError, match="Speech streaming interrupted"):
                await asyncio.wait_for(speech, 5)
            assert writes == ["audio", "aborted"]
        else:
            assert await asyncio.wait_for(speech, 5)
            assert writes == ["audio", "audio", "drained"]
    finally:
        await manager.close_google_client()
        await server.stop(0)


@pytest.mark.asyncio
async def test_google_budget_is_shared_by_concurrent_requests_and_resets_next_month(monkeypatch):
    month = "2099-11"
    limit = 14
    monkeypatch.setattr(tts_engine, "google_tts_month", lambda: month)
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "tts_google_monthly_limit", limit)
    monkeypatch.setattr(settings, "tts_google_voice", "Aoede")
    assert reserve_google_tts_characters(month, limit - 7, limit)
    manager = TTSManager()

    class Response:
        async def __aiter__(self):
            yield tts.StreamingSynthesizeResponse(audio_content=b"\x01\x00")

        def cancel(self):
            pass

    async def synthesize(requests, **kwargs):
        config, _ = [request async for request in requests]
        assert config.streaming_config.voice.name == "fr-FR-Chirp3-HD-Aoede"
        return Response()

    rpc = AsyncMock(side_effect=synthesize)
    monkeypatch.setattr(manager, "_get_google_client", AsyncMock(return_value=SimpleNamespace(streaming_synthesize=rpc)))
    results = await asyncio.gather(*[
        manager.synthesize("Bonjour", language="fr", engine="google") for _ in range(2)
    ], return_exceptions=True)
    assert rpc.await_count == 1
    assert tts_engine.google_tts_usage() == {"month": month, "used": limit, "limit": limit}
    assert sum(isinstance(result, TTSUnavailable) and "monthly character limit" in str(result) for result in results) == 1
    data, mime = next(result for result in results if isinstance(result, tuple))
    assert mime == "audio/wav"
    with wave.open(io.BytesIO(data), "rb") as wav:
        assert wav.getframerate() == 24000 and wav.readframes(1) == b"\x01\x00"

    async def edge(text, language, voice):
        assert (text, language, voice) == ("Bonjour", "fr", "fr-FR-HenriNeural")
        yield "Henri"

    async def play(frames, rate):
        assert rate == 24000
        assert [frame async for frame in frames] == ["Henri"]
        return True

    monkeypatch.setattr(manager, "_stream_edge_pcm", edge)
    assert await manager.speak("Bonjour", "fr", "google", SimpleNamespace(play_pcm_async=play))
    assert rpc.await_count == 1

    settings.tts_google_monthly_limit = 21
    await manager.synthesize("Bonjour", language="fr", engine="google")
    assert rpc.await_count == 2 and tts_engine.google_tts_usage()["used"] == 21

    settings.tts_google_monthly_limit = 7
    assert await manager.speak("Bonjour", "fr", "google", SimpleNamespace(play_pcm_async=play))
    assert rpc.await_count == 2 and tts_engine.google_tts_usage()["used"] == 21
    month = "2099-12"
    assert tts_engine.google_tts_usage()["used"] == 0
    await manager.synthesize("Bonjour", language="fr", engine="google")
    assert rpc.await_count == 3 and tts_engine.google_tts_usage()["used"] == 7


def test_google_preview_requires_credentials_and_does_not_spend_quota(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from core import server

    month = "2099-10"
    monkeypatch.setattr(tts_engine, "google_tts_month", lambda: month)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "google-test")
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setenv("CLOUDSDK_CONFIG", str(tmp_path))
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "google-test"})
    assert client.get("/api/tts/google-usage").json() == {
        "month": month, "used": 0, "limit": settings.tts_google_monthly_limit,
    }
    response = client.post("/api/tts/preview", json={"text": "Bonjour", "language": "fr", "engine": "google"})
    assert response.status_code == 503
    assert "gcloud auth application-default login" in response.json()["error"]
    assert client.get("/api/tts/google-usage").json()["used"] == 0


def test_google_voice_and_limit_default_and_round_trip_through_settings(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    import config
    from core import server

    active_settings = config.Settings()
    monkeypatch.setattr(config, "settings", active_settings)
    monkeypatch.setattr(server, "settings", active_settings)
    monkeypatch.setattr(tts_engine, "settings", active_settings)
    monkeypatch.setattr(config, "_SETTINGS_FILE", tmp_path / "settings.json")
    monkeypatch.setattr(config, "_load_keyring_secret", lambda name: None)
    monkeypatch.setattr(config, "_save_keyring_secret", lambda name, value: True)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "google-test")
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "google-test"})

    initial = client.get("/api/settings").json()
    assert initial["tts_google_monthly_limit"] == 990_000
    assert initial["tts_google_voice"] == "Charon"
    assert "Charon" in initial["tts_google_voices"]["male"]
    assert "Kore" in initial["tts_google_voices"]["female"]
    configured = client.post("/api/settings", json={"tts_google_monthly_limit": 42_000, "tts_google_voice": "Kore"})
    assert configured.status_code == 200
    assert client.get("/api/tts/google-usage").json()["limit"] == 42_000
    restored = config._init_settings()
    assert restored.tts_google_monthly_limit == 42_000
    assert restored.tts_google_voice == "Kore"
    assert client.post("/api/settings", json={"tts_google_voice": "fr-FR-Studio-A"}).status_code == 422
    assert client.get("/api/settings").json()["tts_google_voice"] == "Kore"
    for invalid in (-1, 0.5, True, 9_007_199_254_740_992):
        assert client.post("/api/settings", json={"tts_google_monthly_limit": invalid}).status_code == 422
    assert client.get("/api/tts/google-usage").json()["limit"] == 42_000
