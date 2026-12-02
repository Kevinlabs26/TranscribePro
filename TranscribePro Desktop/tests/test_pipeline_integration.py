"""
Pipeline integration test (one big test, by design).

Covers the wiring that no other unit test exercises end-to-end:
  - capture.add_callback wires three real consumers (VAD, recorder,
    streaming-tap) without one clobbering another
  - the streaming partial tap does NOT corrupt the high-accuracy
    VAD-segment path; partials arrive while a segment is in flight,
    then a final translation lands after the segment closes
  - pipeline.stop() emits session_ended with the right shape and
    triggers AutomationRunner.schedule() (proves the hand-off, without
    running the automation itself - that has its own suite)

No real audio device, no real ASR, no real LLM, no real onnxruntime -
everything is monkeypatched through a few narrow seams.
"""
import asyncio

import numpy as np
import pytest


# ---------------------------------------------------------------- fakes

class FakeCapture:
    """Audio capture substitute. Accepts callback registration, lets the
    test drive data through all registered callbacks with a single call
    so we exercise the real wiring code path in pipeline.start()."""

    def __init__(self, *args, **kwargs):
        self._callbacks = []
        self.started = False
        self.stopped = False

    def add_callback(self, cb):
        self._callbacks.append(cb)

    def remove_callback(self, cb):
        try:
            self._callbacks.remove(cb)
        except ValueError:
            pass

    def start(self):
        self.started = True

    def stop(self):
        self.stopped = True

    def drive(self, data):
        """Push one audio chunk through every registered callback (same
        shape as the real capture thread)."""
        for cb in list(self._callbacks):
            cb(data)


class FakeVAD:
    """Stand-in for VADProcessor. We do not want this test to depend on
    RMS thresholds; we directly inject a segment via inject_segment()."""

    def __init__(self, sample_rate=16000, chunk_size=480, on_speech_segment=None,
                 min_silence_duration=0.4, engine="auto", on_warning=None):
        self.on_speech_segment = on_speech_segment
        self.reset_calls = 0

    def process_audio(self, data):
        # Real VAD analyzes energy; for the test we just verify the wiring
        # exists (callback was added by pipeline.start).
        return None

    def flush(self):
        pass

    def reset(self):
        self.reset_calls += 1

    def inject_segment(self, audio):
        from core.vad import SpeechSegment
        seg = SpeechSegment(audio_data=audio, sample_rate=16000, start_time=0.0, end_time=0.0)
        if self.on_speech_segment:
            self.on_speech_segment(seg)


class FakeStreaming:
    """Stand-in for the sherpa streaming recognizer. Returns an
    incrementing draft string for each feed() call so we can assert the
    pipeline's throttle hop-to-loop emit works."""

    def __init__(self):
        self.available = True
        self.last_error = None
        self.feed_count = 0
        self.finalize_count = 0

    def feed(self, data):
        self.feed_count += 1
        return f"draft {self.feed_count}"

    def finalize_segment(self):
        self.finalize_count += 1

    def close(self):
        self.available = False


class FakeRecorder:
    """Stand-in for AudioRecorder. We just want the pipeline to call
    add_audio_chunk without raising - that proves the third callback
    was wired correctly."""

    def __init__(self):
        self.is_recording = False
        self.session_id = None
        self.chunks = 0

    def start_session(self, recording_type=None, session_id=None):
        self.is_recording = True
        self.session_id = session_id

    def add_audio_chunk(self, data):
        self.chunks += 1

    def stop_session(self):
        self.is_recording = False


# ---------------------------------------------------------------- fixture

@pytest.fixture
def integration_env(monkeypatch, tmp_path):
    """Wire all the seams the real pipeline touches, with no I/O, no LLM,
    no model load. Returns helpers for the test to drive the pipeline."""
    # Redirect data dir to tmp_path so exports (if any) stay sandboxed.
    # Don't reload config - other tests share the same settings object,
    # and reloading would invalidate their patches.
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))

    # Wipe the fake sherpa_onnx module that earlier tests in this run may
    # have dropped into sys.modules. Real sherpa_onnx is heavy and the
    # fake silently disables the streaming tap.
    import sys
    sys.modules.pop("sherpa_onnx", None)

    from config import settings
    monkeypatch.setattr(settings, "automation_enabled", True, raising=False)
    monkeypatch.setattr(settings, "automation_export_dir", str(tmp_path / "exports"))
    monkeypatch.setattr(settings, "auto_record", True, raising=False)
    monkeypatch.setattr(settings, "speaker_diarization_enabled", False, raising=False)
    monkeypatch.setattr(settings, "vad_engine", "energy", raising=False)  # bypass silero
    monkeypatch.setattr(settings, "asr_live_captions", True, raising=False)
    monkeypatch.setattr(settings, "active_scene", "meeting", raising=False)

    import core.pipeline as pipeline_mod
    import core.recorder as rec_mod
    import core.vad as vad_mod
    import core.asr_streaming as streaming_mod
    import core.speaker_diarization as speaker_mod
    import core.asr_engine as asr_mod
    import core.mt_engine as mt_mod

    # Replace the capture classes the pipeline imported with our fakes.
    monkeypatch.setattr(pipeline_mod, "MicrophoneCapture", FakeCapture)
    monkeypatch.setattr(pipeline_mod, "SystemAudioCapture", FakeCapture)
    monkeypatch.setattr(pipeline_mod, "ProcessAudioCapture", FakeCapture)
    # VADProcessor is referenced in pipeline.py as a module-level name;
    # patching it here is enough for `self.vad = VADProcessor(...)`.
    monkeypatch.setattr(pipeline_mod, "VADProcessor", FakeVAD)
    # Patch the streaming factory on BOTH namespaces: pipeline_mod
    # captured a reference at import time so it sees its own binding,
    # and streaming_mod keeps the canonical factory.
    monkeypatch.setattr(pipeline_mod, "create_streaming_asr", lambda sr: FakeStreaming())
    monkeypatch.setattr(streaming_mod, "create_streaming_asr", lambda sr: FakeStreaming())
    monkeypatch.setattr(rec_mod, "AudioRecorder", FakeRecorder)

    # No-op the speaker diarizer (would try to load a model otherwise).
    class _NoopDiarizer:
        def configure(self, **kw): pass
        def reset(self): pass
        def embed(self, *a, **k): return None
        @property
        def backend(self): return "disabled"
    monkeypatch.setattr(speaker_mod, "speaker_diarizer", _NoopDiarizer())
    monkeypatch.setattr(pipeline_mod, "speaker_diarizer", _NoopDiarizer())

    # ASR / MT fakes (async).
    async def fake_transcribe(audio, sample_rate, source_lang):
        return ("hello world", "en", None)
    async def fake_translate(text, src, tgt):
        return ("\u4f60\u597d\u4e16\u754c", "zh")
    monkeypatch.setattr(asr_mod.asr_manager, "transcribe", fake_transcribe)
    monkeypatch.setattr(mt_mod.mt_manager, "translate", fake_translate)

    # Reset automation dedup set so prior tests don't leak into this one.
    from core.automation import automation_runner
    automation_runner._done.clear()

    return {
        "tmp_path": tmp_path,
        "pipeline_mod": pipeline_mod,
        "settings": settings,
        "automation_runner": automation_runner,
    }


# ---------------------------------------------------------------- the test

@pytest.mark.asyncio
async def test_both_directions_started_in_same_second_have_separate_history(integration_env, monkeypatch):
    from datetime import datetime
    from types import SimpleNamespace

    pipeline = integration_env["pipeline_mod"]
    monkeypatch.setattr(pipeline, "datetime", SimpleNamespace(now=lambda: datetime(2026, 12, 2, 12)))
    monkeypatch.setattr(pipeline, "AudioRecorder", FakeRecorder)
    scheduled = []
    monkeypatch.setattr(integration_env["automation_runner"], "schedule", scheduled.append)
    manager = pipeline.TranslationManager()
    try:
        await manager.start_receive()
        await manager.start_send(transcribe_only=True)
        receive, send = manager.receive_pipeline, manager.send_pipeline
        assert receive._session_id != send._session_id
        for stream in (receive, send):
            assert stream.recorder.session_id == stream._session_id
            stream.vad.inject_segment(np.ones(16000, dtype=np.float32))
        await asyncio.sleep(0)
        await receive._queue.join()
        await send._queue.join()
        for stream in (receive, send):
            entries = pipeline.history_manager.get_by_session(stream._session_id)
            assert [entry.direction for entry in entries] == [stream.direction.value]
    finally:
        await manager.stop_all()
    assert scheduled == [receive._session_id, send._session_id]


@pytest.mark.asyncio
async def test_cancel_output_during_send_stop_keeps_receive_running(integration_env, monkeypatch):
    from core import server
    from core.tts_engine import tts_manager

    pipeline = integration_env["pipeline_mod"]
    monkeypatch.setattr(pipeline, "AudioRecorder", FakeRecorder)
    monkeypatch.setattr(pipeline.AudioPlayback, "check_device", lambda self: None)
    monkeypatch.setattr(pipeline.AudioPlayback, "check_microphone_route", lambda self, microphone: None)
    monkeypatch.setattr(integration_env["settings"], "automation_enabled", False)
    monkeypatch.setattr(integration_env["settings"], "tts_mute", False)
    monkeypatch.setattr(integration_env["settings"], "tts_volume", 100)
    started, stopping, cancelled = asyncio.Event(), asyncio.Event(), asyncio.Event()
    events = []

    async def speak(text, language, engine, playback):
        started.set()
        try:
            await asyncio.Future()
        finally:
            cancelled.set()

    def emit(event, data):
        events.append((event, data))
        if event == "status" and data["direction"] == "send" and data["status"] == "Stopping":
            stopping.set()

    manager = pipeline.TranslationManager()
    manager.set_event_sink(emit)
    monkeypatch.setattr(pipeline, "translation_manager", manager)
    monkeypatch.setattr(server, "translation_manager", manager)
    monkeypatch.setattr(tts_manager, "speak", speak)
    try:
        await manager.start_receive()
        await manager.start_send(source_lang="zh", target_lang="fr", transcribe_only=False)
        manager.send_pipeline.vad.inject_segment(np.ones(16000, dtype=np.float32))
        await asyncio.wait_for(started.wait(), 2)
        stop = asyncio.create_task(manager.stop_send())
        await asyncio.wait_for(stopping.wait(), 2)
        assert await server.cancel_tts_output() == {"status": "ok"}
        await asyncio.wait_for(stop, 2)
        assert cancelled.is_set()
        assert manager.send_pipeline is None
        assert manager.receive_pipeline.capture.started
        assert any(event == "speech_output" and data["status"] == "cancelled" for event, data in events)
    finally:
        await manager.stop_all()


@pytest.mark.asyncio
@pytest.mark.parametrize("with_mic", [False, True])
async def test_typed_speech_uses_same_queue_and_selected_virtual_output(integration_env, monkeypatch, with_mic):
    from core import server
    from core.errors import VirtualCableUnavailable
    from core.tts_engine import tts_manager

    pipeline = integration_env["pipeline_mod"]
    settings = integration_env["settings"]
    monkeypatch.setattr(pipeline, "AudioRecorder", FakeRecorder)
    monkeypatch.setattr(settings, "tts_engine", "google")
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "automation_enabled", False)
    if not with_mic:
        monkeypatch.setattr(pipeline, "MicrophoneCapture", lambda *args, **kwargs: pytest.fail("Microphone opened"))
    monkeypatch.setattr(pipeline.AudioPlayback, "check_microphone_route", lambda self, microphone: None)
    available = False

    def check_device(playback):
        assert playback.device_id == "vb-cable"
        if not available:
            raise VirtualCableUnavailable()

    monkeypatch.setattr(pipeline.AudioPlayback, "check_device", check_device)
    asr_started, release = asyncio.Event(), asyncio.Event()
    heard, events = [], []

    async def asr(_audio, _rate, _lang):
        assert with_mic, "Typed text reached speech recognition"
        asr_started.set()
        await release.wait()
        return "语音输入", "zh", "test"

    async def translate(source, source_lang, target_lang):
        assert (source_lang, target_lang) == ("zh", "fr")
        return {"语音输入": "Phrase prononcée.", "打字输入": "Phrase saisie."}[source], "test"

    async def speak(text, language, engine, playback):
        assert (language, engine) == ("fr", "google")
        playback.check_device()
        playback.on_started()
        heard.append(text)
        return True

    monkeypatch.setattr(pipeline.asr_manager, "transcribe", asr)
    monkeypatch.setattr(pipeline.mt_manager, "translate", translate)
    monkeypatch.setattr(tts_manager, "speak", speak)
    manager = pipeline.TranslationManager()
    manager.set_event_sink(lambda kind, data: events.append((kind, data)))
    monkeypatch.setattr(pipeline, "translation_manager", manager)
    monkeypatch.setattr(server, "translation_manager", manager)
    monkeypatch.setattr(server, "send_status", lambda direction: manager.emit("status", server.pipeline_status(direction)))
    payload = {"text": "打字输入", "source_lang": "zh", "target_lang": "fr", "output_device": "vb-cable"}
    try:
        assert (await server.send_typed_speech({**payload, "text": "字" * 501})).status_code == 422
        assert (await server.send_typed_speech(payload)).status_code == 409
        assert manager.send_pipeline is None
        available = True
        if with_mic:
            await manager.start_send("zh", "fr", output_device="vb-cable", transcribe_only=False)
            manager.send_pipeline.vad.inject_segment(np.ones(16000, dtype=np.float32))
            await asyncio.wait_for(asr_started.wait(), 2)
            assert (await server.send_typed_speech({**payload, "output_device": "system"})).status_code == 409

        assert await server.send_typed_speech(payload) == {"status": "queued"}
        sender = manager.send_pipeline
        assert server.pipeline_status("send")["running"] is with_mic
        assert not sender.recorder.is_recording or with_mic
        release.set()
        await asyncio.wait_for(sender._queue.join(), 2)
        await asyncio.wait_for(sender._speech_queue.join(), 2)
        assert heard == (["Phrase prononcée.", "Phrase saisie."] if with_mic else ["Phrase saisie."])
        typed = next(data for kind, data in events if kind == "translation" and data.get("input_kind") == "typed" and data["is_final"])
        assert (typed["source_text"], typed["text"]) == ("打字输入", "Phrase saisie.")
        assert any(kind == "speech_output" and data["status"] == "played"
                   and data["sentence_id"] == typed["sentence_id"] for kind, data in events)
        rows = pipeline.history_manager.get_by_session(sender._session_id)
        assert any(row.source_text == "打字输入" and row.translated_text == "Phrase saisie." for row in rows)
    finally:
        release.set()
        await manager.stop_all()


@pytest.mark.asyncio
async def test_pipeline_full_path_does_not_break_when_streaming_tap_is_on(integration_env):
    """One end-to-end shot. If the streaming tap and the segment path are
    wired correctly, both produce events, and the automation hand-off fires."""
    pipeline_mod = integration_env["pipeline_mod"]
    automation_runner = integration_env["automation_runner"]

    received = {"events": []}
    pipeline_mod.translation_manager.set_event_sink(
        lambda ev_type, data: received["events"].append((ev_type, dict(data)))
    )

    pipeline = pipeline_mod.AudioTranslationPipeline(
        direction=pipeline_mod.PipelineDirection.RECEIVE,
        source_lang="en",
        target_lang="zh",
    )
    pipeline.start()
    # Register the pipeline with the manager the way the real entry points
    # (start_receive / start_send) do, so stop_receive() actually runs the
    # stop + automation hand-off path under test.
    pipeline_mod.translation_manager.receive_pipeline = pipeline

    fake_capture = pipeline.capture
    assert fake_capture.started, "capture.start() was not called by pipeline.start()"
    for callback in (pipeline.vad.process_audio, pipeline._report_volume,
                     pipeline.recorder.add_audio_chunk, pipeline._feed_streaming):
        assert callback in fake_capture._callbacks

    # Drive 5 audio chunks so the streaming tap has something to feed.
    chunk = np.zeros(480, dtype=np.float32)
    for _ in range(5):
        fake_capture.drive(chunk)
        await asyncio.sleep(0)  # let the loop hop the asr_partial emit

    # Now inject a VAD segment so the final path runs.
    pipeline.vad.inject_segment(np.zeros(16000, dtype=np.float32))
    # Wait for the worker to drain the queue + emit.
    for _ in range(50):
        if any(ev == "translation" for ev, _ in received["events"]):
            break
        await asyncio.sleep(0.02)
    else:
        pytest.fail("no 'translation' event after VAD segment")

    # Stop the pipeline the way production does: via the manager, which
    # also drains finished_session_ids and triggers automation scheduling.
    await pipeline_mod.translation_manager.stop_receive()

    event_types = [ev for ev, _ in received["events"]]
    # Partials are throttled at 150ms - 5 quick feeds may collapse to 1.
    assert "asr_partial" in event_types, f"no asr_partial among {event_types}"
    volume = next(data for event, data in received["events"] if event == "volume")
    assert volume == {"direction": "receive", "value": 0.0}
    assert "translation" in event_types, f"no translation among {event_types}"
    assert "session_ended" in event_types, f"no session_ended among {event_types}"

    # session_ended must carry the right shape (frontend relies on these fields).
    ended = next(d for ev, d in received["events"] if ev == "session_ended")
    assert ended["direction"] == "receive"
    assert ended["session_id"] == pipeline._session_id
    assert ended["session_name"], "session_name must be populated"
    assert ended["scene"] == "meeting"
    assert ended["sentence_count"] >= 1

    # translation must have the right shape too.
    tr = next(d for ev, d in received["events"] if ev == "translation" and d["is_final"])
    assert tr["source_text"] == "hello world"
    assert tr["text"] == "\u4f60\u597d\u4e16\u754c"
    assert tr["direction"] == "receive"
    assert tr["is_final"] is True
    assert tr["sentence_id"] == 1
    assert tr["start_ms"] is not None and tr["end_ms"] is not None

    # Automation must have been scheduled (sid in dedup set means schedule ran).
    assert pipeline._session_id in automation_runner._done, (
        f"AutomationRunner.schedule() was not called after stop() (sid={pipeline._session_id!r})"
    )


@pytest.mark.asyncio
async def test_set_live_captions_toggles_streaming_tap_mid_session(integration_env):
    """Mid-session toggle of asr_live_captions must add/remove the
    streaming tap without disturbing the primary VAD/ASR/MT path."""
    pipeline_mod = integration_env["pipeline_mod"]

    pipeline = pipeline_mod.AudioTranslationPipeline(
        direction=pipeline_mod.PipelineDirection.RECEIVE,
        source_lang="en",
        target_lang="zh",
    )
    # Fixture sets asr_live_captions=True, so the streaming tap is attached
    # on start().
    pipeline.start()
    pipeline_mod.translation_manager.receive_pipeline = pipeline
    fake_capture = pipeline.capture
    assert any(
        getattr(cb, "__self__", None) is pipeline and cb.__name__ == "_feed_streaming"
        for cb in fake_capture._callbacks
    ), "streaming tap was not attached on start()"
    initial_streaming = pipeline._streaming
    assert initial_streaming is not None and initial_streaming.available

    # Turn OFF mid-session: tap must be removed and the FakeStreaming closed.
    await pipeline.set_live_captions(False)
    assert pipeline._streaming is None, "streaming should be cleared after disable"
    assert not any(
        getattr(cb, "__self__", None) is pipeline and cb.__name__ == "_feed_streaming"
        for cb in fake_capture._callbacks
    ), "streaming tap was not removed after disable"
    assert initial_streaming.available is False, "FakeStreaming.close() was not called"

    # Turn ON mid-session: tap must be re-attached and a fresh FakeStreaming used.
    await pipeline.set_live_captions(True)
    assert pipeline._streaming is not None
    assert any(
        getattr(cb, "__self__", None) is pipeline and cb.__name__ == "_feed_streaming"
        for cb in fake_capture._callbacks
    ), "streaming tap was not re-attached after re-enable"
    assert pipeline._streaming is not initial_streaming, "re-enable should create a new streaming instance"

    # Idempotency: calling twice in a row must not double-attach.
    await pipeline.set_live_captions(True)
    count = sum(
        1 for cb in fake_capture._callbacks
        if getattr(cb, "__self__", None) is pipeline and cb.__name__ == "_feed_streaming"
    )
    assert count == 1, f"expected exactly 1 streaming tap, got {count}"

    await pipeline_mod.translation_manager.stop_receive()
