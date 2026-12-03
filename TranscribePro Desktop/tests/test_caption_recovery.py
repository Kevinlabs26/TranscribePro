import asyncio
from types import SimpleNamespace

import numpy as np
import pytest

from test_pipeline_integration import integration_env
from test_vad_silero import FakeSherpaVad


@pytest.fixture
def recovery(integration_env, monkeypatch):
    import core.database as database
    import core.history as history
    from core.pipeline import AudioTranslationPipeline, PipelineDirection

    monkeypatch.setattr(database, "DB_PATH", integration_env["tmp_path"] / "history.db")
    monkeypatch.setattr(database, "_thread_local", SimpleNamespace(conn=None))
    db = database.HistoryDB()
    monkeypatch.setattr(history, "history_db", db)
    integration_env["settings"].auto_record = False
    events = []
    integration_env["pipeline_mod"].translation_manager.set_event_sink(
        lambda event, data: events.append((event, dict(data)))
    )
    pipeline = AudioTranslationPipeline(PipelineDirection.RECEIVE, "en", "zh")
    return pipeline, db, events


def segment():
    return SimpleNamespace(audio_data=np.ones(16000, dtype=np.float32) * 0.1,
                           sample_rate=16000, start_time=0, end_time=1)


@pytest.mark.asyncio
@pytest.mark.parametrize("muted,volume", [(True, 100), (False, 0)])
async def test_silent_send_mode_does_not_call_tts(recovery, monkeypatch, muted, volume):
    from config import settings
    from core.tts_engine import tts_manager
    pipeline, db, events = recovery
    pipeline.playback = object()
    monkeypatch.setattr(settings, "tts_mute", muted)
    monkeypatch.setattr(settings, "tts_volume", volume)
    async def unexpected(*args, **kwargs):
        pytest.fail("Muted output requested TTS")
    monkeypatch.setattr(tts_manager, "synthesize", unexpected)
    await pipeline._process_segment_async(segment())
    assert db.get_by_session(pipeline._session_id)[0]["translated_text"] == "你好世界"


@pytest.mark.asyncio
async def test_source_is_saved_and_visible_before_translation_then_survives_failure(recovery, monkeypatch):
    from core.mt_engine import mt_manager
    pipeline, db, events = recovery
    requested, finish = asyncio.Event(), asyncio.Event()

    async def translate(*args):
        requested.set()
        await finish.wait()
        raise RuntimeError("HTTP 429 rate limit")

    monkeypatch.setattr(mt_manager, "translate", translate)
    task = asyncio.create_task(pipeline._process_segment_async(segment()))
    await asyncio.wait_for(requested.wait(), 1)
    saved = db.get_by_session(pipeline._session_id)
    assert len(saved) == 1 and saved[0]["source_text"] == "hello world"
    assert saved[0]["translated_text"] == ""
    assert any(event == "translation" and not data["is_final"] for event, data in events)
    finish.set()
    await task
    assert db.get_by_session(pipeline._session_id)[0]["source_text"] == "hello world"
    assert any(event == "translation" and data.get("translation_failed") for event, data in events)
    assert any(event == "error" for event, data in events)


@pytest.mark.asyncio
async def test_success_updates_the_existing_history_row(recovery):
    pipeline, db, events = recovery
    await pipeline._process_segment_async(segment())
    rows = db.get_by_session(pipeline._session_id)
    assert len(rows) == 1 and rows[0]["translated_text"] == "你好世界"
    subtitles = [data for event, data in events if event == "translation"]
    assert len(subtitles) == 2
    assert subtitles[0]["sentence_id"] == subtitles[1]["sentence_id"]
    assert subtitles[1]["is_final"]


@pytest.mark.asyncio
async def test_stop_flushes_unfinished_speech_and_waits_for_translation(recovery, monkeypatch):
    from core.vad import VADProcessor
    import core.pipeline as module
    monkeypatch.setattr(module, "VADProcessor", VADProcessor)
    pipeline, db, events = recovery
    pipeline.start()
    for _ in range(20):
        pipeline.capture.drive(np.ones(480, dtype=np.float32) * 0.1)
    assert not db.get_by_session(pipeline._session_id)
    await pipeline.stop()
    rows = db.get_by_session(pipeline._session_id)
    assert len(rows) == 1 and rows[0]["translated_text"] == "你好世界"
    assert events[-1][0] == "session_ended"
    assert events[-1][1]["sentence_count"] == 1


@pytest.mark.asyncio
async def test_stop_keeps_tail_even_when_processing_queue_is_full(recovery, monkeypatch):
    from core.vad import VADProcessor
    import core.pipeline as module
    monkeypatch.setattr(module, "VADProcessor", VADProcessor)
    pipeline, db, events = recovery
    pipeline.start()
    pipeline._queue = asyncio.Queue(maxsize=1)
    pipeline._enqueue_segment(segment())
    for _ in range(20):
        pipeline.capture.drive(np.ones(480, dtype=np.float32) * 0.1)
    await pipeline.stop()
    assert len(db.get_by_session(pipeline._session_id)) == 2


@pytest.mark.asyncio
async def test_stop_has_a_deadline_and_retains_already_recognized_source(recovery, monkeypatch):
    import core.pipeline as module
    from core.mt_engine import mt_manager
    pipeline, db, events = recovery
    requested = asyncio.Event()

    async def translate(*args):
        requested.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(mt_manager, "translate", translate)
    monkeypatch.setattr(module, "PIPELINE_DRAIN_TIMEOUT", 0.02)
    pipeline.start()
    pipeline._enqueue_segment(segment())
    await asyncio.wait_for(requested.wait(), 1)
    await asyncio.wait_for(pipeline.stop(), 1)
    assert db.get_by_session(pipeline._session_id)[0]["source_text"] == "hello world"
    assert any(event == "error" and data.get("code") == "drain_timeout" for event, data in events)
    assert pipeline._worker is None


def test_energy_flush_emits_tail_once_and_uses_actual_chunk_duration():
    from core.vad import VADProcessor
    seen = []
    vad = VADProcessor(engine="energy", on_speech_segment=seen.append, chunk_size=480)
    vad.process_audio(np.full(16000, 0.1, dtype=np.float32))
    vad.process_audio(np.zeros(16000, dtype=np.float32))
    assert len(seen) == 1
    vad.flush()
    assert len(seen) == 1


def test_silero_copies_samples_before_popping_native_buffer():
    from core.vad import SileroBackend
    samples = np.full(9600, 0.2, dtype=np.float32)
    fake = FakeSherpaVad()
    fake._queue.append(SimpleNamespace(start=0, samples=samples))
    def pop():
        samples.fill(0)
        fake._queue.pop(0)
    fake.pop = pop
    seen = []
    SileroBackend(SimpleNamespace(sample_rate=16000, on_speech_segment=seen.append), fake)._drain()
    assert len(seen) == 1 and seen[0].audio_data.mean() == pytest.approx(0.2)


def test_stalled_silero_warns_once_for_audible_audio_but_not_silence(monkeypatch):
    from core.vad import VADProcessor
    monkeypatch.setattr("core.vad._try_init_silero", lambda *args: FakeSherpaVad(trigger_after=100000))
    warnings = []
    vad = VADProcessor(engine="silero", on_warning=warnings.append)
    for _ in range(20):
        vad.process_audio(np.zeros(16000, dtype=np.float32))
    assert warnings == []
    for _ in range(20):
        vad.process_audio(np.full(16000, 0.1, dtype=np.float32))
    assert len(warnings) == 1


def test_silero_does_not_warn_during_continuous_detected_speech(monkeypatch):
    from core.vad import VADProcessor
    fake = FakeSherpaVad(trigger_after=100000)
    fake.is_speech_detected = lambda: True
    monkeypatch.setattr("core.vad._try_init_silero", lambda *args: fake)
    warnings = []
    vad = VADProcessor(engine="silero", on_warning=warnings.append)
    for _ in range(20):
        vad.process_audio(np.full(16000, 0.1, dtype=np.float32))
    assert warnings == []


@pytest.mark.asyncio
async def test_summary_reduces_rejected_requests_without_losing_source(monkeypatch):
    from core.mt_engine import MTManager
    manager = MTManager()
    leaves = []
    async def complete(prompt, text, **kwargs):
        assert kwargs["max_tokens"] == 2048
        if len(text) > 600:
            raise RuntimeError("Provider chat failed with HTTP 413: Request too large")
        if "Consolidate" not in prompt:
            leaves.append(text)
        return "short summary", "fake"
    monkeypatch.setattr(manager, "_complete_text_provider", complete)
    original = "".join(f"{number:04d}|" for number in range(400))
    assert await manager.summarize(original) == "short summary"
    assert "".join(leaves) == original


@pytest.mark.asyncio
@pytest.mark.parametrize("error", ["HTTP 401 invalid key", "HTTP 429 rate limit", "network failed"])
async def test_summary_does_not_split_unrelated_failures(monkeypatch, error):
    from core.mt_engine import MTManager
    manager = MTManager()
    calls = []
    async def complete(*args, **kwargs):
        calls.append(1)
        raise RuntimeError(error)
    monkeypatch.setattr(manager, "_complete_text_provider", complete)
    with pytest.raises(RuntimeError, match=error):
        await manager.summarize("x" * 4000)
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_history_retry_updates_only_the_selected_missing_translation(recovery, monkeypatch):
    from fastapi.testclient import TestClient
    import core.server as server
    pipeline, db, events = recovery
    row = db.add(source_text="hello world", source_lang="en", target_lang="zh", session_id="finished")
    monkeypatch.setattr(server, "DAEMON_TOKEN", "test")
    monkeypatch.setattr(server.translation_manager, "receive_pipeline", None)
    monkeypatch.setattr(server.translation_manager, "send_pipeline", None)
    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "test"}
    response = client.post(f"/api/history/session/finished/entry/{row}/translate", headers=headers)
    assert response.status_code == 200 and response.json()["text"] == "你好世界"
    assert len(db.get_by_session("finished")) == 1
    assert client.post(f"/api/history/session/other/entry/{row}/translate", headers=headers).status_code == 404


@pytest.mark.asyncio
async def test_live_subtitle_retry_uses_the_new_model_and_updates_the_same_row(recovery, monkeypatch):
    from fastapi.testclient import TestClient
    from config import settings
    from core.mt_engine import mt_manager
    import core.server as server

    pipeline, db, events = recovery
    calls = []

    async def translate(source, source_lang, target_lang):
        calls.append((settings.text_model_id, source, source_lang, target_lang))
        return (" " if settings.text_model_id == "wrong-model" else "你好世界", "test")

    monkeypatch.setattr(mt_manager, "translate", translate)
    monkeypatch.setattr(settings, "text_model_id", "wrong-model")
    monkeypatch.setattr(server, "DAEMON_TOKEN", "test")
    monkeypatch.setattr(server.translation_manager, "receive_pipeline", pipeline)
    monkeypatch.setattr(server.translation_manager, "send_pipeline", None)
    await pipeline._process_segment_async(segment())
    failure = next(data for event, data in events if event == "translation" and data.get("translation_failed"))
    session_id, entry_id = failure["session_id"], failure["history_entry_id"]
    assert session_id == pipeline._session_id
    assert db.get_session_entry(session_id, entry_id)["translated_text"] == ""

    pending = db.add(source_text="unfinished", source_lang="en", target_lang="zh", session_id=session_id)
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "test"})
    base = f"/api/history/session/{session_id}/entry"
    assert client.post(f"{base}/{pending}/translate").status_code == 409
    assert client.post(f"{base}/{entry_id}/translate").status_code == 502
    assert db.get_session_entry(session_id, entry_id)["translated_text"] == ""

    monkeypatch.setattr(settings, "text_model_id", "correct-model")
    assert client.post(f"{base}/{entry_id}/translate").json() == {"id": entry_id, "text": "你好世界"}
    assert client.post(f"{base}/{entry_id}/translate").status_code == 200
    assert calls == [
        ("wrong-model", "hello world", "en", "zh"),
        ("wrong-model", "hello world", "en", "zh"),
        ("correct-model", "hello world", "en", "zh"),
    ]
    assert db.get_session_entry(session_id, pending)["translated_text"] == ""
    assert db.get_session_entry(session_id, entry_id)["translated_text"] == "你好世界"
