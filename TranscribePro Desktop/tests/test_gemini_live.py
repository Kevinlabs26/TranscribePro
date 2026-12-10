"""Tests for Gemini Live protocol, WebSocket client, pipeline, and server endpoint."""

import asyncio
import base64
import json
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
import pytest
from websockets.exceptions import ConnectionClosed
from websockets.frames import Close

from config import settings
from core import gemini_live_pipeline as pipeline_module
from core import gemini_live_turn as turn_module
from core import server
from core.gemini_live_client import GeminiLiveClient, GeminiLiveError
from core.gemini_live_protocol import (
    GEMINI_LIVE_OUTPUT_RATE,
    append_streaming_fragment,
    build_output_test_tone_pcm,
    build_setup_message,
    build_text_input_message,
    float32_to_pcm16_bytes,
    pcm16_bytes_to_float32,
    resolve_gemini_api_key,
)
from core.pipeline import PipelineDirection


class _FakeWebSocket:
    def __init__(self, incoming_frames):
        self.sent_frames: list[dict] = []
        self.closed = False
        self._queue: asyncio.Queue = asyncio.Queue()
        for item in incoming_frames:
            self._queue.put_nowait(item)

    async def send(self, payload: str):
        self.sent_frames.append(json.loads(payload))

    async def close(self):
        self.closed = True
        self._queue.put_nowait(StopAsyncIteration())

    def push(self, item):
        self._queue.put_nowait(item)

    def __aiter__(self):
        return self

    async def __anext__(self):
        item = await self._queue.get()
        if isinstance(item, StopAsyncIteration):
            raise StopAsyncIteration
        if isinstance(item, BaseException):
            raise item
        return json.dumps(item) if isinstance(item, dict) else item


def test_protocol_setup_audio_fragments_and_key_resolution():
    translate_setup = build_setup_message(
        "gemini-4-live-translate", "zh-CN", "fr", resumption_handle="h-1", glossary_prompt="'API' -> 'interface'"
    )["setup"]
    assert translate_setup["model"] == "models/gemini-4-live-translate"
    assert translate_setup["generationConfig"]["translationConfig"]["targetLanguageCode"] == "fr"
    assert translate_setup["inputAudioTranscription"] == {"languageCodes": ["cmn-Hans-CN"]}
    assert translate_setup["sessionResumption"] == {"handle": "h-1"}
    assert "interface" in translate_setup["systemInstruction"]["parts"][0]["text"]
    assert "temperature" not in translate_setup["generationConfig"]
    assert "STRICT TRANSLATION ONLY" not in translate_setup["systemInstruction"]["parts"][0]["text"]

    general_setup = build_setup_message("gemini-4-live", "auto", "zh-TW")["setup"]
    assert general_setup["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "MINIMAL"}
    assert general_setup["generationConfig"]["temperature"] == 0.2
    assert "STRICT TRANSLATION ONLY" in general_setup["systemInstruction"]["parts"][0]["text"]
    assert "translationConfig" not in general_setup["generationConfig"]

    samples = np.array([0.0, 0.5, -0.5], dtype=np.float32)
    roundtrip = pcm16_bytes_to_float32(float32_to_pcm16_bytes(samples))
    assert np.allclose(roundtrip, samples, atol=1e-3)

    assert append_streaming_fragment("你好", "世界") == "你好世界"
    assert append_streaming_fragment("Hello", "world") == "Hello world"
    assert append_streaming_fragment("Hello world", "world!") == "Hello world!"

    mock_settings = SimpleNamespace(
        gemini_live_provider_profile="",
        provider_profiles=[
            {"id": "p1", "base_url": "https://api.openai.com/v1", "api_key": "sk-other"},
            {"id": "p2", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-auto"},
        ],
        get_provider_profile=lambda pid: next((p for p in mock_settings.provider_profiles if p["id"] == pid), {}),
    )
    assert resolve_gemini_api_key(mock_settings) == "AIza-auto"
    assert resolve_gemini_api_key(mock_settings, "p1") == "sk-other"


@pytest.mark.asyncio
async def test_client_streaming_reconnect_and_auth_rejection():
    sockets: list[_FakeWebSocket] = []
    transcripts = []
    audio_chunks = []
    interrupted = []
    errors = []

    async def fake_connect(api_key: str):
        assert api_key == "AIza-test-key"
        sock = _FakeWebSocket([{"setupComplete": {}}])
        sockets.append(sock)
        return sock

    client = GeminiLiveClient(
        api_key="AIza-test-key",
        model="gemini-4-live-translate",
        source_lang="zh",
        target_lang="fr",
        on_transcript=lambda turn, final: transcripts.append((turn["original_text"], turn["translated_text"], final)),
        on_audio=lambda pcm, tid: audio_chunks.append((len(pcm), tid)),
        on_interrupted=lambda: interrupted.append(True),
        on_error=lambda code, msg: errors.append((code, msg)),
        connect_fn=fake_connect,
    )
    await client.start()
    assert client.is_ready
    assert sockets[0].sent_frames[0]["setup"]["model"] == "models/gemini-4-live-translate"

    pcm_in = (np.ones(160, dtype="<i2") * 500).tobytes()
    await client.send_pcm16(pcm_in)
    assert sockets[0].sent_frames[1]["realtimeInput"]["audio"]["mimeType"] == "audio/pcm;rate=16000"

    voiced_24k = (np.ones(240, dtype="<i2") * 800).tobytes()
    sockets[0].push({
        "serverContent": {
            "inputTranscription": {"text": "你好"},
            "outputTranscription": {"text": "Bonjour"},
            "modelTurn": {"parts": [{"inlineData": {
                "mimeType": "audio/pcm;rate=24000",
                "data": base64.b64encode(voiced_24k).decode("ascii"),
            }}]},
            "interrupted": True,
            "turnComplete": True,
        }
    })
    await asyncio.sleep(0.05)
    assert ("你好", "Bonjour", True) in transcripts
    assert audio_chunks and audio_chunks[0][0] == len(voiced_24k)
    assert interrupted == [True]

    sockets[0].push({"sessionResumptionUpdate": {"resumable": True, "newHandle": "resume-99"}})
    sockets[0].push({"goAway": {"timeLeft": "5s"}})
    await asyncio.sleep(0.05)
    assert len(sockets) == 2
    assert sockets[1].sent_frames[0]["setup"]["sessionResumption"] == {"handle": "resume-99"}

    sockets[1].push(ConnectionClosed(Close(1008, "API key expired"), None))
    await asyncio.sleep(0.05)
    assert errors and errors[0][0] == "auth"
    assert len(sockets) == 2
    await client.close()


@pytest.mark.asyncio
async def test_gemini_live_pipeline_echo_guard_history_and_playback(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "auto_record", False)
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "g1", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-pipe",
    }])

    sent_pcm = []
    emitted_events = []
    history_rows = []
    played_rates = []
    played_blocks = []
    blocking_mic = False

    class FakeCapture:
        def __init__(self, **_kwargs):
            self.callbacks = []

        def add_callback(self, cb):
            self.callbacks.append(cb)

        def start(self):
            pass

        def stop(self):
            pass

    class FakePlayback:
        def __init__(self, _dev):
            self.device_id = "dev-out"
            self.on_started = None

        def check_device(self):
            pass

        def check_microphone_route(self, _capture):
            pass

        def blocks_microphone(self):
            return blocking_mic

        def abort(self):
            pass

        async def play_pcm_async(self, frames, sample_rate):
            played_rates.append(sample_rate)
            if self.on_started:
                self.on_started()
            async for block in frames:
                played_blocks.append(block)
            return True

    class FakeLiveClient:
        def __init__(self, *, on_transcript, on_audio, **_kwargs):
            self.on_transcript = on_transcript
            self.on_audio = on_audio

        async def start(self):
            pass

        async def send_pcm16(self, pcm_bytes: bytes):
            sent_pcm.append(pcm_bytes)

        async def send_audio_stream_end(self):
            pass

        async def close(self):
            pass

    from core import pipeline as pipeline_root
    monkeypatch.setattr(pipeline_module, "MicrophoneCapture", FakeCapture)
    monkeypatch.setattr(pipeline_module, "AudioPlayback", FakePlayback)
    monkeypatch.setattr(pipeline_module, "GeminiLiveClient", FakeLiveClient)
    monkeypatch.setattr(pipeline_module.history_manager, "add", lambda **kw: history_rows.append(kw) or 1)
    monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, data: emitted_events.append((ev, data)))

    pipe = pipeline_module.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", "mic:1", "dev-out")
    pipe.start()
    await asyncio.sleep(0.02)

    # First 100 ms voiced chunk passes through; second chunk while playback blocks becomes silence.
    pipe._on_capture_chunk(np.full(1600, 0.25, dtype=np.float32))
    blocking_mic = True
    pipe._on_capture_chunk(np.full(1600, 0.25, dtype=np.float32))
    await asyncio.sleep(0.05)

    assert len(sent_pcm) == 2
    assert np.max(np.abs(np.frombuffer(sent_pcm[0], dtype="<i2"))) > 1000
    assert np.max(np.abs(np.frombuffer(sent_pcm[1], dtype="<i2"))) == 0

    voiced_out = (np.ones(480, dtype="<i2") * 1200).tobytes()
    pipe._handle_translated_audio(voiced_out, "turn-1")
    pipe._handle_transcript({"turn_id": "turn-1", "original_text": "你好", "translated_text": "Bonjour"}, False)
    pipe._handle_transcript({"turn_id": "turn-1", "original_text": "你好", "translated_text": "Bonjour"}, True)
    await asyncio.sleep(0.05)

    assert played_rates == [GEMINI_LIVE_OUTPUT_RATE]
    assert sum(len(b) for b in played_blocks) == 480
    assert len(history_rows) == 1
    assert any(ev == "translation" and data["is_final"] is False for ev, data in emitted_events)
    assert any(ev == "translation" and data["is_final"] is True and data["text"] == "Bonjour" for ev, data in emitted_events)
    turn_speech_events = [data["status"] for ev, data in emitted_events if ev == "speech_output" and data.get("sentence_id") == 1]
    assert turn_speech_events == ["synthesizing", "playing", "played"]

    await pipe.stop()
    assert any(ev == "session_ended" for ev, _ in emitted_events)


@pytest.mark.asyncio
async def test_gemini_live_playback_finish_turn_delivers_eof_even_when_queue_full(monkeypatch):
    from core import gemini_live_playback as playback_module
    from core import pipeline as pipeline_root

    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(playback_module, "_MAX_TURN_QUEUE_FRAMES", 2)

    emitted_events = []
    monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, data: emitted_events.append((ev, data)))

    class DrainingPlayback:
        def __init__(self):
            self.on_started = None
            self.frames = []

        async def play_pcm_async(self, frames, _sample_rate):
            await asyncio.sleep(0.02)
            if self.on_started:
                self.on_started()
            async for block in frames:
                self.frames.append(block)
            return True

        def abort(self):
            pass

    relay = playback_module.GeminiLivePlaybackRelay(DrainingPlayback())
    pcm_chunk = (np.ones(120, dtype="<i2") * 900).tobytes()
    relay.enqueue_audio(pcm_chunk, "turn-full", 12)
    relay.enqueue_audio(pcm_chunk, "turn-full", 12)
    relay.enqueue_audio(pcm_chunk, "turn-full", 12)
    relay.finish_turn("turn-full")

    await asyncio.wait_for(asyncio.sleep(0.08), timeout=1.0)
    statuses = [data["status"] for ev, data in emitted_events if ev == "speech_output" and data.get("sentence_id") == 12]
    assert statuses == ["synthesizing", "playing", "played"]


@pytest.mark.asyncio
async def test_gemini_live_turn_assembler_audio_extends_timer_and_closes_audio_only_turn():
    closed_turns = []
    transcripts = []
    audio_events = []

    assembler = turn_module.GeminiLiveTurnAssembler(
        on_transcript=lambda turn, final: transcripts.append((turn["turn_id"], final)),
        on_audio=lambda pcm, tid: audio_events.append((len(pcm), tid)),
        on_turn_closed=lambda tid: closed_turns.append(tid),
    )

    voiced_24k = (np.ones(240, dtype="<i2") * 900).tobytes()
    b64_pcm = base64.b64encode(voiced_24k).decode("ascii")

    assembler.process_server_content({
        "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": b64_pcm}}]},
    })
    assert len(audio_events) == 1
    assert assembler._finalize_handle is not None
    first_handle = assembler._finalize_handle

    # Next audio chunk resets the finalize timer so a slow audio tail doesn't split prematurely.
    assembler.process_server_content({
        "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": b64_pcm}}]},
    })
    assert assembler._finalize_handle is not first_handle
    assert first_handle.cancelled()

    turn_id = audio_events[0][1]
    assembler.process_server_content({"turnComplete": True})
    assert transcripts == []
    assert closed_turns == [turn_id]


def test_gemini_live_test_endpoint_validation_success_and_redaction(monkeypatch):
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "")
    monkeypatch.setattr(settings, "provider_profiles", [])
    http_client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})

    missing = http_client.post("/api/gemini-live/test", json={})
    assert missing.status_code == 422

    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "gem",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "api_key": "AIzaSecretKeyShouldNeverLeak123",
    }])

    async def fake_ok(api_key, model):
        assert api_key == "AIzaSecretKeyShouldNeverLeak123"
        return {"status": "ok", "model": model}

    monkeypatch.setattr(turn_module, "test_gemini_live_connection", fake_ok)
    ok_resp = http_client.post("/api/gemini-live/test", json={"model": "gemini-4-live-translate"})
    assert ok_resp.status_code == 200
    assert ok_resp.json() == {"status": "ok", "model": "gemini-4-live-translate"}

    async def fake_fail(_api_key, _model):
        raise GeminiLiveError("auth", "Rejected key AIzaSecretKeyShouldNeverLeak123")

    monkeypatch.setattr(turn_module, "test_gemini_live_connection", fake_fail)
    err_resp = http_client.post("/api/gemini-live/test", json={})
    assert err_resp.status_code == 502
    assert "AIzaSecretKeyShouldNeverLeak123" not in err_resp.text

# --- readiness endpoint -------------------------------------------------
# `settings.live_speech_mode` alone does not decide whether Gemini Live runs.
# Offline mode, a missing Google key and an unknown model name all change the
# outcome, and before the readiness endpoint the UI could not tell the user
# why a session silently produced standard-pipeline output.

def test_readiness_endpoint_reports_blockers(monkeypatch):
    from core import server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server.settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(server.settings, "offline_mode", False)
    monkeypatch.setattr(server.settings, "gemini_live_model", "gemini-4-live-translate")
    monkeypatch.setattr(server.settings, "gemini_live_provider_profile", "")
    monkeypatch.setattr(server.settings, "provider_profiles", [])

    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}

    payload = client.get("/api/gemini-live/readiness", headers=headers).json()
    assert payload["mode"] == "gemini_live"
    assert payload["active"] is False
    assert "missing_api_key" in payload["blockers"]
    assert payload["model_recognized"] is True
    assert payload["known_models"] == ["gemini-4-live-translate", "gemini-4-live"]


def test_readiness_endpoint_flags_offline_mode(monkeypatch):
    from core import server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server.settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(server.settings, "offline_mode", True)

    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}
    payload = client.get("/api/gemini-live/readiness", headers=headers).json()
    assert payload["active"] is False
    assert "offline_mode" in payload["blockers"]


def test_readiness_endpoint_flags_unknown_model(monkeypatch):
    from core import server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server.settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(server.settings, "offline_mode", False)
    monkeypatch.setattr(server.settings, "gemini_live_model", "gemini-99-live")

    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}
    payload = client.get("/api/gemini-live/readiness", headers=headers).json()
    assert payload["model_recognized"] is False
    assert payload["requested_model"] == "gemini-99-live"
    assert payload["model"] == "gemini-4-live-translate"


# --- localised interpreter constraints ---------------------------------
# Non-English target languages get a do-not-chat guard written in that
# language, because monotone interpreter output degrades on zh/ja/ko when the
# only negative constraint is English.

def test_interpreter_instruction_localises_constraint():
    from core.gemini_live_protocol import build_interpreter_instruction

    for target, marker in (
        ("zh", "\u53ea\u8f93\u51fa"),
        ("ja", "\u7ffb\u8a33\u306e\u307f"),
        ("ko", "\ubc88\uc5ed\ub9cc"),
        ("fr", "uniquement la traduction"),
        ("ru", "\u0442\u043e\u043b\u044c\u043a\u043e"),
    ):
        instruction = build_interpreter_instruction("en", target)
        assert marker in instruction, f"missing localised guard for {target}"
        assert instruction.splitlines()[-1].startswith("4.")


def test_interpreter_instruction_keeps_english_concise_and_appends_glossary():
    from core.gemini_live_protocol import build_interpreter_instruction

    english = build_interpreter_instruction("en", "en")
    assert english.splitlines()[-1].startswith("3."), "English must not duplicate the guard"

    with_glossary = build_interpreter_instruction("en", "fr", 'GLOSSARY: "API" -> "interface"')
    assert with_glossary.splitlines()[-1].startswith("GLOSSARY")
    assert "API" in with_glossary


@pytest.mark.asyncio
async def test_gemini_live_playback_emits_muted_once_when_tts_muted(monkeypatch):
    from core import gemini_live_playback as playback_module
    from core import pipeline as pipeline_root

    monkeypatch.setattr(settings, "tts_mute", True)
    monkeypatch.setattr(settings, "tts_volume", 100)

    emitted_events = []
    monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, data: emitted_events.append((ev, data)))

    class GuardPlayback:
        async def play_pcm_async(self, _frames, _rate):
            raise AssertionError("Muted playback must not open output stream")

        def abort(self):
            pass

    relay = playback_module.GeminiLivePlaybackRelay(GuardPlayback())
    pcm_chunk = (np.ones(120, dtype="<i2") * 900).tobytes()
    relay.enqueue_audio(pcm_chunk, "turn-muted", 21)
    relay.enqueue_audio(pcm_chunk, "turn-muted", 21)
    relay.finish_turn("turn-muted")

    assert emitted_events == [(
        "speech_output",
        {
            "direction": "send",
            "status": "muted",
            "pending": 0,
            "failed": 0,
            "virtual_cable_unavailable": False,
            "message": None,
            "sentence_id": 21,
        },
    )]


def test_setup_voice_config_and_typed_text_message():
    default_setup = build_setup_message("gemini-4-live-translate", "zh", "fr")["setup"]
    assert "speechConfig" not in default_setup["generationConfig"]

    voiced_setup = build_setup_message("gemini-4-live-translate", "zh", "fr", voice_name="Kore")["setup"]
    assert voiced_setup["generationConfig"]["speechConfig"] == {
        "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Kore"}},
    }

    typed_payload = build_text_input_message("Bonjour")
    assert typed_payload == {
        "clientContent": {
            "turns": [{"role": "user", "parts": [{"text": "Bonjour"}]}],
            "turnComplete": True,
        }
    }

    tone = build_output_test_tone_pcm(GEMINI_LIVE_OUTPUT_RATE)
    assert tone.dtype == np.float32
    assert tone.size > 10000
    assert float(np.max(np.abs(tone))) <= 0.3


@pytest.mark.asyncio
async def test_gemini_live_pipeline_queue_typed_speech_sends_client_content(monkeypatch):
    monkeypatch.setattr(settings, "auto_record", False)
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "gemini_live_model", "gemini-4-live-translate")
    monkeypatch.setattr(settings, "gemini_live_voice", "Kore")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "g1", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-typed",
    }])

    sent_records = []
    captured_models = []
    captured_voices = []

    class FakeCapture:
        def __init__(self, **_kwargs):
            pass

        def add_callback(self, _cb):
            pass

        def start(self):
            pass

        def stop(self):
            pass

    class FakePlayback:
        def __init__(self, _dev):
            self.device_id = "dev-out"
            self.on_started = None

        def check_device(self):
            pass

        def check_microphone_route(self, _capture):
            pass

        def blocks_microphone(self):
            return False

        def abort(self):
            pass

    class FakeLiveClient:
        def __init__(self, *, model="", voice_name="", **_kwargs):
            self.model = model
            self.closed = False
            captured_models.append(model)
            captured_voices.append(voice_name)

        async def start(self):
            pass

        async def send_text(self, text: str):
            sent_records.append((self.model, text))

        async def send_audio_stream_end(self):
            pass

        async def close(self):
            self.closed = True

    monkeypatch.setattr(pipeline_module, "MicrophoneCapture", FakeCapture)
    monkeypatch.setattr(pipeline_module, "AudioPlayback", FakePlayback)
    monkeypatch.setattr(pipeline_module, "GeminiLiveClient", FakeLiveClient)

    pipe = pipeline_module.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", "mic:1", "dev-out")
    pipe.start()
    assert captured_models == ["gemini-4-live-translate"]

    pipe.queue_typed_speech("  请慢一点说  ")
    await asyncio.sleep(0.05)

    assert captured_models == ["gemini-4-live-translate", "gemini-4-live"]
    assert captured_voices == ["Kore", "Kore"]
    assert sent_records == [("gemini-4-live", "请慢一点说")]
    await pipe.stop()

    # When main session already runs gemini-4-live, typed speech reuses that single client.
    sent_records.clear()
    captured_models.clear()
    monkeypatch.setattr(settings, "gemini_live_model", "gemini-4-live")
    single_pipe = pipeline_module.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", "mic:1", "dev-out")
    single_pipe.start()
    single_pipe.queue_typed_speech("继续说")
    await asyncio.sleep(0.05)
    assert captured_models == ["gemini-4-live"]
    assert sent_records == [("gemini-4-live", "继续说")]
    await single_pipe.stop()


@pytest.mark.asyncio
async def test_gemini_live_turn_assembler_preserves_typed_source_text():
    emitted = []
    assembler = turn_module.GeminiLiveTurnAssembler(
        on_transcript=lambda turn, is_final: emitted.append((dict(turn), is_final)),
    )
    assembler.queue_typed_input("请慢一点说")
    assembler.process_server_content({
        "outputTranscription": {"text": "Parlez plus lentement.", "finished": True},
        "turnComplete": True,
    })

    assert len(emitted) == 2
    assert emitted[-1][1] is True
    assert emitted[-1][0]["original_text"] == "请慢一点说"
    assert emitted[-1][0]["translated_text"] == "Parlez plus lentement."
    assert emitted[-1][0]["input_kind"] == "typed"


def test_test_output_endpoint_uses_builtin_chime_in_gemini_live_mode(monkeypatch):
    from core import audio_capture, tts_engine

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(tts_engine.tts_manager, "synthesize", lambda *args, **kwargs: pytest.fail("Legacy TTS must not run in Gemini Live mode"))

    played_rates = []
    played_samples = []

    class FakePlayback:
        def __init__(self, _dev):
            pass

        def check_device(self):
            pass

        async def play_pcm_async(self, frames, sample_rate):
            played_rates.append(sample_rate)
            async for block in frames:
                played_samples.append(block)
            return True

    monkeypatch.setattr(audio_capture, "AudioPlayback", FakePlayback)
    http_client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    response = http_client.post("/api/tts/test-output", json={"output_device": "default", "language": "fr"})
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert played_rates == [GEMINI_LIVE_OUTPUT_RATE]
    assert sum(len(block) for block in played_samples) > 10000


def test_gemini_live_malagasy_setup_and_language_mapping():
    from core.mt_engine_base import get_language_display_name
    from core.zh_normalize import language_display_name, recognized_language

    to_malagasy = build_setup_message("gemini-4-live-translate", "zh", "mg")["setup"]
    assert to_malagasy["model"] == "models/gemini-4-live"
    assert "translationConfig" not in to_malagasy["generationConfig"]
    instruction_mg = to_malagasy["systemInstruction"]["parts"][0]["text"]
    assert "into mg." in instruction_mg
    assert "Ny dikanteny ihany no avoahy." in instruction_mg

    from_malagasy = build_setup_message("gemini-4-live-translate", "mg-MG", "zh")["setup"]
    assert from_malagasy["model"] == "models/gemini-4-live"
    assert "translationConfig" not in from_malagasy["generationConfig"]
    assert from_malagasy["inputAudioTranscription"] == {}
    instruction_zh = from_malagasy["systemInstruction"]["parts"][0]["text"]
    assert "from mg into zh-Hans" in instruction_zh

    assert recognized_language("mg") == "mg"
    assert recognized_language("Malagasy") == "mg"
    assert language_display_name("mg") == "Malagasy"
    assert get_language_display_name("mg") == "Malagasy"


def test_gemini_live_swahili_setup_and_language_mapping():
    from core.mt_engine_base import get_language_display_name
    from core.zh_normalize import language_display_name, recognized_language

    to_swahili = build_setup_message("gemini-4-live-translate", "zh", "sw")["setup"]
    assert to_swahili["generationConfig"]["translationConfig"]["targetLanguageCode"] == "sw"
    instruction_sw = to_swahili["systemInstruction"]["parts"][0]["text"]
    assert "into sw." in instruction_sw
    assert "Toa tafsiri pekee." in instruction_sw

    from_swahili = build_setup_message("gemini-4-live-translate", "sw-KE", "zh")["setup"]
    assert from_swahili["inputAudioTranscription"] == {}
    instruction_zh = from_swahili["systemInstruction"]["parts"][0]["text"]
    assert "from sw into zh-Hans" in instruction_zh

    assert recognized_language("sw") == "sw"
    assert recognized_language("Swahili") == "sw"
    assert language_display_name("sw") == "Swahili"
    assert get_language_display_name("sw") == "Swahili"


def test_gemini_live_twenty_new_languages_setup_and_mappings():
    from core.glossary_direction import normalize_glossary_lang
    from core.mt_engine_base import get_language_display_name
    from core.zh_normalize import language_display_name, recognized_language

    translate_supported = [
        "fil", "uk", "ne", "ro", "bg", "my", "hu", "el", "sr",
        "sk", "mn", "he", "km", "lo", "hr", "ka", "hy", "lt",
    ]
    for code in translate_supported:
        payload = build_setup_message("gemini-4-live-translate", "zh", code)["setup"]
        assert payload["model"] == "models/gemini-4-live-translate"
        assert payload["generationConfig"]["translationConfig"]["targetLanguageCode"] == code
        assert recognized_language(code) == code
        assert language_display_name(code) != code
        assert get_language_display_name(code) != code

    for fallback_code in ("ht", "hmn"):
        payload = build_setup_message("gemini-4-live-translate", "zh", fallback_code)["setup"]
        assert payload["model"] == "models/gemini-4-live"
        assert "translationConfig" not in payload["generationConfig"]
        assert recognized_language(fallback_code) == fallback_code

    assert normalize_glossary_lang("马扎尔语") == "hu"
    assert normalize_glossary_lang("蒙语") == "mn"
    assert normalize_glossary_lang("克里奥尔语") == "ht"
    assert normalize_glossary_lang("苗语") == "hmn"
    assert normalize_glossary_lang("格鲁吉亚语") == "ka"
    assert normalize_glossary_lang("亚美尼亚") == "hy"
    assert normalize_glossary_lang("立陶宛") == "lt"
    assert normalize_glossary_lang("高棉语") == "km"
    assert normalize_glossary_lang("乌克兰语") == "uk"


@pytest.mark.asyncio
async def test_start_send_surfaces_real_gemini_live_start_error(monkeypatch):
    from core.pipeline import TranslationManager

    monkeypatch.setattr(settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(settings, "offline_mode", False)

    def raise_missing_device(self):
        raise RuntimeError("Playback device missing")

    monkeypatch.setattr(pipeline_module.GeminiLivePipeline, "start", raise_missing_device)
    with pytest.raises(RuntimeError, match="Playback device missing"):
        await TranslationManager().start_send("zh", "fr", "mic:1", "out:1")


def test_gemini_live_strict_language_and_low_vad_setup_options():
    locked = build_setup_message("gemini-4-live-translate", "zh", "fr", strict_language=True, low_vad=True)["setup"]
    locked_text = locked["systemInstruction"]["parts"][0]["text"]
    assert "Treat input speech strictly as zh-Hans" in locked_text
    assert locked["realtimeInputConfig"]["automaticActivityDetection"]["startOfSpeechSensitivity"] == "START_SENSITIVITY_LOW"
    assert locked["realtimeInputConfig"]["automaticActivityDetection"]["silenceDurationMs"] == 500

    unlocked = build_setup_message("gemini-4-live-translate", "zh", "fr", strict_language=False, low_vad=False)["setup"]
    assert "Treat input speech strictly as" not in unlocked["systemInstruction"]["parts"][0]["text"]
    assert "realtimeInputConfig" not in unlocked


def test_gemini_noise_gate_filters_idle_noise_and_keeps_tail():
    from core.gemini_live_capture import GeminiNoiseGate

    quiet = np.full(1600, 0.001, dtype=np.float32)
    speech = np.full(1600, 0.05, dtype=np.float32)

    disabled_gate = GeminiNoiseGate(enabled=False)
    assert np.allclose(disabled_gate.filter_chunk(quiet), quiet)

    gate = GeminiNoiseGate(enabled=True, threshold_rms=0.008, hangover_chunks=2)
    assert np.count_nonzero(gate.filter_chunk(quiet)) == 0
    assert np.allclose(gate.filter_chunk(speech), speech)
    # Tail frames within hangover pass through untouched; afterwards silence resumes.
    assert np.allclose(gate.filter_chunk(quiet), quiet)
    assert np.allclose(gate.filter_chunk(quiet), quiet)
    assert np.count_nonzero(gate.filter_chunk(quiet)) == 0


@pytest.mark.asyncio
async def test_preview_gemini_live_voice_and_http_endpoint(monkeypatch):
    import io
    import wave
    from core import gemini_live_preview as preview_module

    sent_frames = []
    sample_pcm = (np.ones(2400, dtype=np.int16) * 1000).tobytes()
    b64_pcm = base64.b64encode(sample_pcm).decode("ascii")

    class FakePreviewSocket:
        def __init__(self):
            self._incoming = asyncio.Queue()

        async def send(self, raw_text: str):
            frame = json.loads(raw_text)
            sent_frames.append(frame)
            if "setup" in frame:
                await self._incoming.put(json.dumps({"setupComplete": {}}))
            elif "clientContent" in frame:
                await self._incoming.put(json.dumps({
                    "serverContent": {
                        "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": b64_pcm}}]},
                        "turnComplete": True,
                    }
                }))

        def __aiter__(self):
            return self

        async def __anext__(self):
            item = await self._incoming.get()
            if item is None:
                raise StopAsyncIteration
            return item

        async def close(self):
            await self._incoming.put(None)

    wav_bytes = await preview_module.preview_gemini_live_voice(
        "AIza-preview", voice_name="Charon", language="zh", connect_fn=lambda _key: asyncio.sleep(0, result=FakePreviewSocket()),
    )
    assert sent_frames[0]["setup"]["model"] == "models/gemini-4-live"
    assert sent_frames[0]["setup"]["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"] == "Charon"
    assert "clientContent" in sent_frames[1]
    with wave.open(io.BytesIO(wav_bytes), "rb") as wav_file:
        assert wav_file.getframerate() == 24000
        assert wav_file.readframes(2400) == sample_pcm

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [])
    http_client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    missing_key_resp = http_client.post("/api/gemini-live/preview-voice", json={"voice_name": "Charon", "language": "zh"})
    assert missing_key_resp.status_code == 422

    monkeypatch.setattr(settings, "provider_profiles", [{"id": "g1", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-ok"}])
    async def fake_preview(api_key, voice_name="", language="zh"):
        return wav_bytes
    monkeypatch.setattr(preview_module, "preview_gemini_live_voice", fake_preview)
    ok_resp = http_client.post("/api/gemini-live/preview-voice", json={"voice_name": "Charon", "language": "zh"})
    assert ok_resp.status_code == 200
    assert ok_resp.headers["content-type"].startswith("audio/wav")
    assert ok_resp.content == wav_bytes


def test_gemini_live_voices_cover_all_30_official_voices(monkeypatch):
    from config import GOOGLE_FRENCH_VOICES
    from core import gemini_live_preview as preview_module
    from core.gemini_live_protocol import GEMINI_LIVE_VOICES

    expected_voices = set(GOOGLE_FRENCH_VOICES["male"]) | set(GOOGLE_FRENCH_VOICES["female"])
    assert len(GEMINI_LIVE_VOICES) == 30
    assert set(GEMINI_LIVE_VOICES) == expected_voices

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(
        settings,
        "provider_profiles",
        [{"id": "g1", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-ok"}],
    )

    async def fake_preview(api_key, voice_name="", language="zh"):
        return f"wav:{voice_name}".encode("ascii")

    monkeypatch.setattr(preview_module, "preview_gemini_live_voice", fake_preview)
    http_client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})

    for voice_name in ("Gacrux", "Algenib"):
        accepted_resp = http_client.post("/api/gemini-live/preview-voice", json={"voice_name": voice_name, "language": "zh"})
        assert accepted_resp.status_code == 200
        assert accepted_resp.content == f"wav:{voice_name}".encode("ascii")

    rejected_resp = http_client.post("/api/gemini-live/preview-voice", json={"voice_name": "UnknownVoice", "language": "zh"})
    assert rejected_resp.status_code == 422
