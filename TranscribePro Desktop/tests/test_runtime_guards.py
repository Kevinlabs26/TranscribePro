import importlib
import sys

import httpx
import pytest


@pytest.fixture(autouse=True)
def isolate_provider_settings(monkeypatch):
    """Prevent local desktop profiles from changing legacy runtime tests."""
    from config import settings

    for field, value in (
        ("provider_profiles", []),
        ("text_provider_profile", ""),
        ("asr_provider_profile", ""),
        ("tts_provider_profile", ""),
        ("text_model_id", ""),
        ("asr_model_id", ""),
        ("tts_model_id", ""),
        ("openai_base_url", ""),
        ("openai_api_key", ""),
        ("openai_model", ""),
    ):
        monkeypatch.setattr(settings, field, value)


def test_importing_server_does_not_start_uvicorn(monkeypatch):
    import uvicorn

    calls = []
    monkeypatch.setattr(uvicorn, "run", lambda *args, **kwargs: calls.append((args, kwargs)))
    sys.modules.pop("core.server", None)
    importlib.import_module("core.server")
    assert calls == []


@pytest.mark.asyncio
async def test_missing_api_key_never_returns_mock(monkeypatch):
    from config import settings
    from core.asr_engine import asr_manager
    from core.mt_engine import mt_manager

    monkeypatch.setattr(settings, "groq_api_key", "")
    monkeypatch.setattr(settings, "groq_api_keys", [])
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "asr_engine", "groq_turbo")
    monkeypatch.setattr(settings, "api_provider", "groq")
    monkeypatch.setattr(settings, "mt_engine", "auto")

    with pytest.raises(RuntimeError, match="API key|not configured"):
        await asr_manager.transcribe([], language="en")
    with pytest.raises(RuntimeError, match="API key"):
        await mt_manager.translate("__uncached_runtime_guard__", "en", "zh")


def test_daemon_token_and_settings_validation(monkeypatch):
    from fastapi.testclient import TestClient
    import core.server as server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    client = TestClient(server.app)
    assert client.get("/api/settings").status_code == 401
    headers = {"X-TranscribePro-Token": "secret"}
    assert client.get("/api/settings", headers=headers).status_code == 200
    assert client.post("/api/settings", headers=headers, json={"vad_silence_duration": "bad"}).status_code == 422


@pytest.mark.parametrize("method,path", [
    ("get", "/api/auth/profile"),
    ("post", "/api/auth/login"),
    ("post", "/api/auth/logout"),
    ("post", "/api/billing/checkout"),
    ("get", "/api/billing/subscription"),
])
def test_public_byo_has_no_account_or_billing_endpoints(monkeypatch, method, path):
    from fastapi.testclient import TestClient
    import core.server as server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    client = TestClient(server.app)
    assert getattr(client, method)(path, headers={"X-TranscribePro-Token": "secret"}).status_code == 404


def test_websocket_requires_token_and_local_origin(monkeypatch):
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect
    import core.server as server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    client = TestClient(server.app)
    with client.websocket_connect("/ws/stream") as ws:
        ws.send_json({})
        with pytest.raises(WebSocketDisconnect):
            ws.receive_text()
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/ws/stream?token=secret", headers={"origin": "https://evil.example"}
        ):
            pass
    with client.websocket_connect("/ws/stream?token=secret") as ws:
        ws.send_json({"type": "auth", "token": "secret"})
        assert ws.receive_json()["type"] == "status"


def test_recording_paths_cannot_escape_directory(tmp_path):
    from core.recorder import AudioRecorder

    recordings = tmp_path / "recordings"
    outside = tmp_path / "outside.wav"
    outside.write_bytes(b"not audio")
    recorder = AudioRecorder(recordings)

    assert recorder.resolve_path("../outside.wav") is None
    assert recorder.delete_recording("../outside.wav") is False
    assert outside.exists()


@pytest.mark.asyncio
async def test_openai_compatible_chat_uses_configured_endpoint(monkeypatch):
    from config import settings
    import core.mt_engine_openai as openai_engine

    request = {}

    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {"choices": [{"message": {"content": "bonjour"}}]}

    class Client:
        def __init__(self, timeout, **client_options):
            request["timeout"] = timeout
            assert client_options == {"trust_env": False, "follow_redirects": False}

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def post(self, url, **kwargs):
            request.update(url=url, **kwargs)
            return Response()

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    monkeypatch.setattr(settings, "openai_base_url", "http://localhost:9999/v1/")
    monkeypatch.setattr(settings, "openai_model", "local-model")
    monkeypatch.setattr(settings, "openai_api_key", "")

    result = await openai_engine.OpenAILLMEngine().complete("Translate.", "hello")

    assert result == "bonjour"
    assert request["url"] == "http://127.0.0.1:9999/v1/chat/completions"
    assert request["json"]["model"] == "local-model"
    assert "Authorization" not in request["headers"]


@pytest.mark.asyncio
async def test_provider_api_formats_use_matching_protocol(monkeypatch):
    from config import settings
    import core.mt_engine_openai as openai_engine

    request = {}

    class Response:
        status_code = 200

        def json(self):
            if request["url"].endswith("/messages"):
                return {"content": [{"type": "text", "text": "anthropic"}]}
            if request["url"].endswith("/responses"):
                return {"output_text": "responses"}
            return {"choices": [{"message": {"content": "chat"}}]}

    class Client:
        def __init__(self, timeout, **client_options):
            assert client_options == {"trust_env": False, "follow_redirects": False}
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def post(self, url, **kwargs):
            request.update(url=url, **kwargs)
            return Response()

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    monkeypatch.setattr(settings, "text_provider_profile", "test")
    for api_format, endpoint, expected in (
        ("chat_completions", "/chat/completions", "chat"),
        ("responses", "/responses", "responses"),
        ("anthropic_messages", "/messages", "anthropic"),
    ):
        monkeypatch.setattr(settings, "provider_profiles", [{
            "id": "test", "base_url": "http://localhost:9999/v1", "api_key": "key",
            "text_model": "model", "api_format": api_format,
        }])
        assert await openai_engine.OpenAILLMEngine().complete("System", "User") == expected
        assert request["url"].endswith(endpoint)


@pytest.mark.asyncio
async def test_openai_compatible_asr_uses_configured_endpoint(monkeypatch):
    import numpy as np
    from config import settings
    from core.asr_engine import asr_manager
    import core.asr_engine as asr_engine

    request = {}

    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {"text": "bonjour"}

    class Client:
        def __init__(self, timeout, **client_options):
            request["timeout"] = timeout
            assert client_options == {"trust_env": False, "follow_redirects": False}

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def post(self, url, **kwargs):
            request.update(url=url, **kwargs)
            return Response()

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    monkeypatch.setattr(settings, "asr_engine", "custom_openai")
    monkeypatch.setattr(settings, "openai_base_url", "http://localhost:9999/v1/")
    monkeypatch.setattr(settings, "openai_api_key", "test-key")
    monkeypatch.setattr(settings, "asr_openai_model", "whisper-test")

    text, language, provider = await asr_manager.transcribe(np.zeros(1600, dtype=np.float32), 16000, "fr")

    assert (text, language, provider) == ("bonjour", "fr", "OpenAI-compatible")
    assert request["url"] == "http://127.0.0.1:9999/v1/audio/transcriptions"
    assert request["data"]["model"] == "whisper-test"
    assert request["headers"]["Authorization"] == "Bearer test-key"


def test_summary_endpoint_calls_real_summary_provider(monkeypatch):
    from fastapi.testclient import TestClient
    from core.history import Entry, history_manager
    from core.mt_engine import mt_manager
    import core.server as server

    async def summarize(transcript, mode):
        assert transcript == "Translated sentence"
        assert mode == "brief"
        return "## Real summary"

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(history_manager, "get_by_session", lambda _sid: [Entry(translated_text="Translated sentence")])
    monkeypatch.setattr(mt_manager, "summarize", summarize)

    response = TestClient(server.app).post(
        "/api/history/summarize",
        headers={"X-TranscribePro-Token": "secret"},
        json={"session_id": "session-1", "mode": "brief"},
    )

    assert response.status_code == 200
    assert response.json()["summary"] == "## Real summary"


def test_meeting_brief_keeps_only_transcript_timestamps(monkeypatch):
    from fastapi.testclient import TestClient
    from core.history import Entry, history_manager
    from core.mt_engine import mt_manager
    import core.server as server

    async def summarize(_transcript, mode):
        assert mode == "meeting_brief"
        return '''```json
        {"summary":"Plan agreed", "decisions":[{"text":"Ship it", "timestamp_ms":1200}],
        "action_items":[{"text":"Write README", "timestamp_ms":9999, "owner":"Alex", "due_date":"Friday"}],
        "risks":[], "open_questions":[]}
        ```'''

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(history_manager, "get_by_session", lambda _sid: [Entry(translated_text="Ship it", start_ms=1200)])
    monkeypatch.setattr(mt_manager, "summarize", summarize)

    response = TestClient(server.app).post(
        "/api/history/meeting-brief",
        headers={"X-TranscribePro-Token": "secret"},
        json={"session_id": "session-1"},
    )

    assert response.status_code == 200
    brief = response.json()["brief"]
    assert brief["decisions"][0]["timestamp_ms"] == 1200
    assert "timestamp_ms" not in brief["action_items"][0]


def test_insight_endpoints_validate_recommendation_and_generate_on_demand(monkeypatch):
    from fastapi.testclient import TestClient
    from core.history import Entry, history_manager
    from core.mt_engine import mt_manager
    import core.server as server

    async def summarize(_transcript, mode):
        if mode == "insight_recommendation":
            return '{"type":"tutorial","confidence":82,"reason":"Step-by-step instructions."}'
        assert mode == "insight_tutorial"
        return "## Steps\n- Prepare ingredients"

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(history_manager, "get_by_session", lambda _sid: [Entry(translated_text="Prepare ingredients")])
    monkeypatch.setattr(mt_manager, "summarize", summarize)
    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}

    recommendation = client.post("/api/history/insight-recommendation", headers=headers, json={"session_id": "session-1"})
    assert recommendation.status_code == 200
    assert recommendation.json()["recommendation"]["type"] == "tutorial"

    insight = client.post("/api/history/insight", headers=headers, json={"session_id": "session-1", "type": "tutorial"})
    assert insight.status_code == 200
    assert insight.json()["insight"] == "## Steps\n- Prepare ingredients"


def test_microphone_start_failure_is_reported(monkeypatch):
    import core.audio_capture as audio_capture

    monkeypatch.setattr(
        audio_capture.sd,
        "InputStream",
        lambda **_kwargs: (_ for _ in ()).throw(OSError("device busy")),
    )

    with pytest.raises(RuntimeError, match="device busy"):
        audio_capture.MicrophoneCapture().start()


@pytest.mark.asyncio
async def test_pipeline_processes_segments_in_order_and_cancels_on_stop():
    import asyncio
    from core.pipeline import AudioTranslationPipeline, PipelineDirection

    pipeline = AudioTranslationPipeline(PipelineDirection.RECEIVE)
    pipeline._loop = asyncio.get_running_loop()
    pipeline._queue = asyncio.Queue(maxsize=8)
    order = []

    async def process(segment):
        await asyncio.sleep(0.01)
        order.append(segment)

    pipeline._process_segment_async = process
    worker = asyncio.create_task(pipeline._process_queue())
    pipeline._worker = worker
    pipeline._enqueue_segment(1)
    pipeline._enqueue_segment(2)
    await asyncio.wait_for(pipeline._queue.join(), timeout=1)

    assert order == [1, 2]
    await pipeline.stop()
    assert worker.cancelled()


@pytest.mark.asyncio
async def test_send_pipeline_plays_translated_speech(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection, translation_manager
    from core.asr_engine import asr_manager
    from core.mt_engine import mt_manager
    from core.tts_engine import tts_manager
    from core.history import history_manager
    from core.stats import stats_manager

    played = []
    events = []
    playing, finish = asyncio.Event(), asyncio.Event()

    class Playback:
        device_id = "default"

        async def play_async(self, audio):
            self.on_started()
            playing.set()
            await finish.wait()
            played.append(audio)
            return True

    async def transcribe(audio, *_args):
        return audio, "en", "groq"

    async def translate(text, *_args):
        return {"hello": "bonjour", "bye": "au revoir"}[text], "groq"

    async def synthesize(text, **_kwargs):
        return text.encode(), "audio/wav"

    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "tts_engine", "local")
    monkeypatch.setattr(asr_manager, "transcribe", transcribe)
    monkeypatch.setattr(mt_manager, "translate", translate)
    monkeypatch.setattr(tts_manager, "synthesize", synthesize)
    monkeypatch.setattr(history_manager, "add", lambda **_kwargs: None)
    monkeypatch.setattr(stats_manager, "record_translation", lambda *_args: None)
    monkeypatch.setattr(stats_manager, "record_tts", lambda: None)
    monkeypatch.setattr(translation_manager, "emit", lambda event, data: events.append((event, dict(data))))

    pipeline = AudioTranslationPipeline(PipelineDirection.SEND, "en", "fr")
    pipeline.playback = Playback()
    pipeline._queue = asyncio.Queue()
    pipeline._worker = asyncio.create_task(pipeline._process_queue())
    pipeline._speech_queue = asyncio.Queue()
    pipeline._speech_worker = asyncio.create_task(pipeline._process_speech_queue())
    try:
        pipeline._enqueue_segment(SimpleNamespace(audio_data="hello", sample_rate=16000, start_time=0, end_time=1))
        await asyncio.wait_for(playing.wait(), 1)
        pipeline._enqueue_segment(SimpleNamespace(audio_data="bye", sample_rate=16000, start_time=1, end_time=2))
        await asyncio.wait_for(pipeline._queue.join(), 1)
        assert [data["text"] for event, data in events if event == "translation" and data["is_final"]] == [
            "bonjour", "au revoir",
        ]
        assert played == []
    finally:
        finish.set()
        await pipeline.stop()
    assert played == [b"bonjour", b"au revoir"]
    assert [data["sentence_id"] for event, data in events
            if event == "speech_output" and data["status"] == "played"] == [1, 2]
    for sentence_id in [1, 2]:
        assert [data["status"] for event, data in events
                if event == "speech_output" and data["sentence_id"] == sentence_id] == [
            "queued", "synthesizing", "playing", "played",
        ]


def test_recorder_streams_audio_to_disk(tmp_path):
    import numpy as np
    from core.recorder import AudioRecorder

    recorder = AudioRecorder(tmp_path)
    recorder.start_session("source")
    recorder.add_audio_chunk(np.ones(16000, dtype=np.float32) * 0.1)
    active_file = next(tmp_path.glob("rec_*.wav"))

    assert active_file.stat().st_size > 44
    saved = recorder.stop_session()
    assert saved == [active_file.name]
    assert active_file.exists()


def test_export_endpoint_honors_session_and_rejects_unknown_format(monkeypatch):
    from fastapi.testclient import TestClient
    from core.history import history_manager
    import core.server as server

    exported = {}

    def export_txt(path, session_id=""):
        exported["session_id"] = session_id
        path.write_text("session export", encoding="utf-8")
        return True

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(history_manager, "export_txt", export_txt)
    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}

    response = client.get("/api/history/export?fmt=txt&session_id=session-1", headers=headers)
    assert response.status_code == 200
    assert response.text == "session export"
    assert exported["session_id"] == "session-1"
    assert client.get("/api/history/export?fmt=xyz", headers=headers).status_code == 400


def test_translation_setting_change_clears_cache(monkeypatch):
    from fastapi.testclient import TestClient
    from config import settings
    from core.cache import translation_cache
    import core.server as server

    cleared = []
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server, "save_settings", lambda: True)
    monkeypatch.setattr(translation_cache, "clear", lambda: cleared.append(True))

    response = TestClient(server.app).post(
        "/api/settings",
        headers={"X-TranscribePro-Token": "secret"},
        json={"openai_model": settings.openai_model},
    )

    assert response.status_code == 200
    assert cleared == [True]


def test_provider_model_catalog_migrates_legacy_models():
    from config import Settings

    configured = Settings(
        provider_profiles=[{
            "id": "provider-1",
            "name": "Provider",
            "text_model": "text-model",
            "asr_model": "asr-model",
            "tts_model": "tts-model",
        }],
        text_provider_profile="provider-1",
    )

    assert configured.migrate_provider_models() is True
    assert configured.get_provider_model("provider-1", "text") == "text-model"
    assert configured.get_provider_model("provider-1", "asr") == "asr-model"


def test_provider_model_test_checks_the_selected_model(monkeypatch):
    from fastapi.testclient import TestClient
    from config import settings
    from core.mt_engine_openai import OpenAILLMEngine
    import core.server as server

    async def fake_complete(self, *args, **kwargs):
        assert kwargs["model"] == "configured-model"
        return "OK"

    class Response:
        status_code = 200

        @staticmethod
        def json():
            return {"data": [{"id": "configured-model"}]}

    class Client:
        def __init__(self, timeout, **client_options):
            assert client_options == {"trust_env": True, "follow_redirects": False}
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def get(self, url, **_kwargs):
            assert url.endswith("/models")
            return Response()

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server.httpx, "AsyncClient", Client)
    monkeypatch.setattr(OpenAILLMEngine, "complete", fake_complete)
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "provider-1", "base_url": "https://example.test/v1", "api_key": "key",
        "models": [{"id": "model-1", "type": "text", "name": "configured-model"}],
    }])

    response = TestClient(server.app).post(
        "/api/providers/test-model",
        headers={"X-TranscribePro-Token": "secret"},
        json={"profile_id": "provider-1", "model_id": "model-1"},
    )

    assert response.status_code == 200
    assert response.json()["model"] == "configured-model"


def test_settings_json_never_contains_api_secrets(monkeypatch, tmp_path):
    import json
    import config

    stored = {}
    monkeypatch.setattr(config, "_SETTINGS_FILE", tmp_path / "settings.json")
    monkeypatch.setattr(config, "_save_keyring_secret", lambda name, value: stored.setdefault(name, value) is not None)
    monkeypatch.setattr(config.settings, "groq_api_key", "gsk_primary")
    monkeypatch.setattr(config.settings, "groq_api_keys", ["gsk_backup"])
    monkeypatch.setattr(config.settings, "openai_api_key", "sk_openai")

    assert config.save_settings() is True
    data = json.loads((tmp_path / "settings.json").read_text(encoding="utf-8"))
    assert not {"groq_api_key", "groq_api_keys", "openai_api_key"} & data.keys()
    assert stored["groq_api_key"] == "gsk_primary"
    assert json.loads(stored["groq_api_keys"]) == ["gsk_backup"]
    assert stored["openai_api_key"] == "sk_openai"


def test_provider_profile_keys_are_not_written_to_settings_json(monkeypatch, tmp_path):
    import json
    import config

    stored = {}
    monkeypatch.setattr(config, "_SETTINGS_FILE", tmp_path / "settings.json")
    monkeypatch.setattr(config, "_save_keyring_secret", lambda name, value: stored.setdefault(name, value) is not None)
    (tmp_path / "settings.json").write_text(json.dumps({"provider_profiles": [{"id": "removed-provider"}]}), encoding="utf-8")
    monkeypatch.setattr(config.settings, "provider_profiles", [{
        "id": "provider-1", "name": "Test", "base_url": "https://example.test/v1",
        "api_key": "secret-profile-key", "text_model": "model", "asr_model": "asr", "tts_model": "tts",
    }])

    assert config.save_settings() is True
    data = json.loads((tmp_path / "settings.json").read_text(encoding="utf-8"))
    assert "api_key" not in data["provider_profiles"][0]
    assert stored["provider:provider-1"] == "secret-profile-key"
    assert stored["provider:removed-provider"] == ""


def test_srt_uses_recorded_segment_timing(tmp_path):
    from core.history import Entry
    from core.history_export import export_srt

    path = tmp_path / "session.srt"
    entry = Entry(source_text="hello", translated_text="你好", start_ms=1250, end_ms=3750)

    assert export_srt([entry], path)
    content = path.read_text(encoding="utf-8")
    assert "00:00:01,250 --> 00:00:03,750" in content
    assert content.count("-->") == 1
    assert "你好\nhello" in content


@pytest.mark.asyncio
async def test_sapi_failure_is_not_reported_as_silent_success(monkeypatch):
    from core.tts_engine import TTSUnavailable, tts_manager

    # _synthesize_sapi delegates to _synthesize_sapi_sync on a worker thread;
    # any failure there must surface as TTSUnavailable — never silent success.
    def fail_sync(text):
        raise TTSUnavailable("Windows SAPI voice is unavailable.")

    monkeypatch.setattr(tts_manager, "_synthesize_sapi_sync", fail_sync)
    with pytest.raises(TTSUnavailable, match="unavailable"):
        await tts_manager._synthesize_sapi("hello")


@pytest.mark.asyncio
async def test_long_summary_is_chunked_and_consolidated(monkeypatch):
    from config import settings
    from core.mt_engine import mt_manager

    calls = []

    async def chat(prompt, text, timeout, **kwargs):
        calls.append((prompt, text, timeout))
        return f"summary-{len(calls)}"

    monkeypatch.setattr(settings, "api_provider", "groq")
    monkeypatch.setattr(mt_manager, "_groq_chat", chat)
    result = await mt_manager.summarize("x" * 31000, "brief")

    assert result == "summary-4"
    assert len(calls) == 4
    assert "Consolidate" in calls[-1][0]
