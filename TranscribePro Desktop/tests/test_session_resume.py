"""Tests for resuming previous sessions without splitting history or SRT timelines."""

import asyncio
from types import SimpleNamespace

import numpy as np
import pytest

from config import settings
from core import gemini_live_pipeline as gl_module
from core import pipeline as pipeline_module
from core import server
from core.database import history_db
from core.history import history_manager
from core.session_resume import SESSION_RESUME_GAP_MS, resolve_resumed_session


def _seed_session(session_id: str, session_name: str, scene: str, end_ms: int) -> None:
    history_manager.add(
        source_text="Bonjour",
        translated_text="你好",
        source_lang="fr",
        target_lang="zh",
        direction="receive",
        session_id=session_id,
        session_name=session_name,
        speaker_id=1,
        start_ms=100,
        end_ms=end_ms,
        scene=scene,
    )


def test_resolve_resumed_session_returns_meta_and_handles_missing():
    sid = "20261209_resume_meta_test"
    _seed_session(sid, "Client Call 01", "customer", 12500)

    meta = history_db.get_session_resume_meta(sid)
    assert meta is not None
    assert meta["session_name"] == "Client Call 01"
    assert meta["scene"] == "customer"
    assert meta["max_end_ms"] == 12500

    assert resolve_resumed_session(sid) == (
        sid,
        "Client Call 01",
        "customer",
        12500 + SESSION_RESUME_GAP_MS,
    )
    assert resolve_resumed_session("nonexistent_session_id") is None
    assert resolve_resumed_session("") is None
    assert resolve_resumed_session(None) is None


@pytest.mark.asyncio
async def test_audio_pipeline_resume_reuses_identity_and_offsets_timeline(monkeypatch):
    sid = "20261209_resume_audio_pipe"
    _seed_session(sid, "Lecture 01", "lecture", 8400)

    async def fake_transcribe(audio_data, sample_rate, source_lang):
        return "Merci", "fr", 0.0

    async def fake_translate(text, source_lang, target_lang):
        return "谢谢", "mock"

    monkeypatch.setattr(pipeline_module.asr_manager, "transcribe", fake_transcribe)
    monkeypatch.setattr(pipeline_module.mt_manager, "translate", fake_translate)
    monkeypatch.setattr(settings, "speaker_diarization_enabled", False)

    emitted = []
    monkeypatch.setattr(pipeline_module.translation_manager, "emit", lambda ev, data: emitted.append((ev, data)))

    pipe = pipeline_module.AudioTranslationPipeline(
        pipeline_module.PipelineDirection.RECEIVE,
        "fr",
        "zh",
        resume_session_id=sid,
    )
    pipe._scene = "meeting"
    pipe._set_session_identity()
    pipe._timeline_start = 0.0

    assert pipe._session_id == sid
    assert pipe._session_name == "Lecture 01"
    assert pipe._scene == "lecture"
    assert pipe._resumed is True
    assert pipe._timeline_offset_ms == 8400 + SESSION_RESUME_GAP_MS

    segment = SimpleNamespace(
        audio_data=np.zeros(1600, dtype=np.float32),
        sample_rate=16000,
        start_time=0.5,
        end_time=2.0,
        ready_at=0.0,
    )
    await pipe._process_segment_async(segment)

    final_events = [data for ev, data in emitted if ev == "translation" and data.get("is_final")]
    assert len(final_events) == 1
    assert final_events[0]["start_ms"] == 8400 + SESSION_RESUME_GAP_MS + 500
    assert final_events[0]["end_ms"] == 8400 + SESSION_RESUME_GAP_MS + 2000

    rows = history_manager.get_by_session(sid)
    assert len(rows) == 2
    assert rows[-1].session_name == "Lecture 01"
    assert rows[-1].start_ms == 8400 + SESSION_RESUME_GAP_MS + 500


def test_gemini_live_pipeline_resume_and_missing_fallback(monkeypatch):
    sid = "20261209_resume_gemini_pipe"
    _seed_session(sid, "Team Sync", "meeting", 15000)

    emitted = []
    monkeypatch.setattr(pipeline_module.translation_manager, "emit", lambda ev, data: emitted.append((ev, data)))

    resumed_pipe = gl_module.GeminiLivePipeline(
        pipeline_module.PipelineDirection.RECEIVE,
        "fr",
        "zh",
        resume_session_id=sid,
    )
    resumed_pipe._timeline_start = 100.0
    monkeypatch.setattr(gl_module.time, "monotonic", lambda: 102.5)
    resumed_pipe._handle_transcript(
        {"turn_id": "t1", "original_text": "Salut", "translated_text": "你好"},
        True,
    )

    assert resumed_pipe._resumed is True
    assert resumed_pipe._session_id == sid
    assert resumed_pipe._session_name == "Team Sync"
    assert resumed_pipe._timeline_offset_ms == 15000 + SESSION_RESUME_GAP_MS
    assert emitted[-1][1]["start_ms"] == 15000 + SESSION_RESUME_GAP_MS + 2500
    assert emitted[-1][1]["end_ms"] == 15000 + SESSION_RESUME_GAP_MS + 2500

    fresh_pipe = gl_module.GeminiLivePipeline(
        pipeline_module.PipelineDirection.RECEIVE,
        "fr",
        "zh",
        resume_session_id="missing_session_id",
    )
    assert fresh_pipe._resumed is False
    assert fresh_pipe._session_id != "missing_session_id"
    assert fresh_pipe._timeline_offset_ms == 0


@pytest.mark.asyncio
async def test_manager_receive_sentence_ids_are_monotonic_and_status_exposes_resumed(monkeypatch):
    sid = "20261209_resume_manager_test"
    _seed_session(sid, "Standup", "meeting", 4000)

    created = []

    class FakePipeline:
        def __init__(self, direction, source_lang, target_lang, device_id=None, process_id=None, *, sentence_ids=None, resume_session_id=None):
            self.direction = direction
            self.source_lang = source_lang
            self.target_lang = target_lang
            self.text_only = False
            self._stopping = False
            self._sentence_ids = sentence_ids
            self._requested_resume_session_id = resume_session_id
            resolved = resolve_resumed_session(resume_session_id) if resume_session_id else None
            self._session_id = resolved[0] if resolved else f"new_{len(created)}"
            self._resumed = resolved is not None
            created.append(self)

        def start(self):
            pass

        async def stop(self):
            pass

    manager = pipeline_module.TranslationManager()
    monkeypatch.setattr(pipeline_module, "_use_gemini_live", lambda **_: False)
    monkeypatch.setattr(pipeline_module, "AudioTranslationPipeline", FakePipeline)
    monkeypatch.setattr(server, "translation_manager", manager)

    await manager.start_receive("fr", "zh")
    first_id = next(created[0]._sentence_ids)
    assert server.pipeline_status("receive")["resumed"] is False

    await manager.start_receive("fr", "zh", resume_session_id=sid)
    second_id = next(created[1]._sentence_ids)
    status = server.pipeline_status("receive")

    assert second_id > first_id
    assert status["resumed"] is True
    assert status["session_id"] == sid
