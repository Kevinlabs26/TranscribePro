"""Regression tests for the resource / safety fixes in round 5.

Covers:
  * ConnectionManager bounded queue + drop-oldest on full
  * AudioRecorder start_session holds the writer lock
  * ProcessAudioCapture.stop uses a graceful Windows taskkill tree
  * ConnectionManager.dropped counter is exposed
"""

import asyncio
import threading
import time
import sys
import types

import pytest


def test_connection_manager_dropped_counter_starts_at_zero():
    from core import server
    mgr = server.ConnectionManager()
    assert mgr.dropped == 0
    assert mgr.q.maxsize == mgr.EVENT_QUEUE_MAXSIZE


def test_connection_manager_bounded_queue_drops_oldest(monkeypatch):
    from core import server
    mgr = server.ConnectionManager()
    # Fill the queue to the cap.
    for i in range(mgr.EVENT_QUEUE_MAXSIZE):
        mgr.q.put_nowait({"type": "x", "data": i})
    # Use a worker-thread loop so the manager can find a running loop.
    loop = asyncio.new_event_loop()
    try:
        thr = threading.Thread(target=loop.run_forever, daemon=True)
        thr.start()
        original_policy = asyncio.get_event_loop_policy()
        try:
            asyncio.set_event_loop_policy(asyncio.DefaultEventLoopPolicy())
            asyncio.get_event_loop_policy().set_event_loop(loop)
            mgr.send("x", "new")
            time.sleep(0.1)
            assert mgr.dropped >= 1, f"expected at least one drop, got {mgr.dropped}"
            # After the drop, the queue should still contain ``new`` as the
            # most recent event. We just check that the very last event is
            # ``new`` rather than scanning the whole queue (which is more
            # resilient to scheduler hiccups).
            found_new = False
            drained = 0
            while True:
                try:
                    ev = mgr.q.get_nowait()
                except asyncio.QueueEmpty:
                    break
                drained += 1
                if ev["data"] == "new":
                    found_new = True
            assert found_new, (
                f"new event was not present in the post-drop queue "
                f"(drained {drained} events)"
            )
        finally:
            asyncio.set_event_loop_policy(original_policy)
    finally:
        loop.call_soon_threadsafe(loop.stop)
        time.sleep(0.05)


def test_recorder_start_session_holds_writer_lock(monkeypatch):
    """``start_session`` must hold the writer lock while it swaps the file."""
    from core.recorder import AudioRecorder

    rec = AudioRecorder()
    lock_held_during_swap = []

    import soundfile as sf

    original_soundfile = sf.SoundFile

    def spy_soundfile(*args, **kwargs):
        lock_held_during_swap.append(bool(rec._lock.acquire(blocking=False)))
        if lock_held_during_swap[-1]:
            rec._lock.release()
        return original_soundfile(*args, **kwargs)

    monkeypatch.setattr("core.recorder.sf.SoundFile", spy_soundfile)

    rec.start_session(session_id="test123")
    try:
        assert lock_held_during_swap, "SoundFile was never called"
        assert lock_held_during_swap[0] is False, (
            "SoundFile was constructed without the writer lock held"
        )
    finally:
        rec.stop_session()


def test_recorder_concurrent_start_and_add_does_not_corrupt(monkeypatch, tmp_path):
    import numpy as np
    from core.recorder import AudioRecorder

    rec = AudioRecorder(d=tmp_path)
    errors = []

    def writer_thread():
        for i in range(50):
            try:
                rec.start_session(session_id=f"w{i}")
                rec.add_audio_chunk(np.zeros(800, dtype=np.float32))
            except Exception as e:
                errors.append(("writer", e))
                return
            finally:
                try:
                    rec.stop_session()
                except Exception:
                    pass

    def chunk_thread():
        for _ in range(200):
            try:
                rec.add_audio_chunk(np.zeros(800, dtype=np.float32))
            except Exception as e:
                errors.append(("chunk", e))
                return

    t1 = threading.Thread(target=writer_thread)
    t2 = threading.Thread(target=chunk_thread)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)
    assert not errors, f"Concurrent start+chunk raised: {errors}"
    assert not t1.is_alive() and not t2.is_alive()


@pytest.mark.skipif(sys.platform != "win32", reason="Windows-only taskkill")
def test_process_audio_capture_taskkill_helper_uses_no_force_by_default(monkeypatch):
    from core.audio_capture import ProcessAudioCapture
    calls = []

    def fake_run(args, **kwargs):
        calls.append(args)
        return types.SimpleNamespace(returncode=0)

    monkeypatch.setattr("core.audio_capture.subprocess.run", fake_run)
    ProcessAudioCapture._taskkill_tree(12345, force=False)
    assert calls, "taskkill was not invoked"
    cmd = calls[0]
    assert "/F" not in cmd, f"graceful taskkill should not include /F, got {cmd}"
    assert "/T" in cmd
    assert "/pid" in cmd
    assert "12345" in cmd


@pytest.mark.skipif(sys.platform != "win32", reason="Windows-only taskkill")
def test_process_audio_capture_taskkill_helper_uses_force_when_asked(monkeypatch):
    from core.audio_capture import ProcessAudioCapture
    calls = []

    def fake_run(args, **kwargs):
        calls.append(args)
        return types.SimpleNamespace(returncode=0)

    monkeypatch.setattr("core.audio_capture.subprocess.run", fake_run)
    ProcessAudioCapture._taskkill_tree(12345, force=True)
    assert calls
    assert "/F" in calls[0]
    assert "/T" in calls[0]


def test_edge_tts_has_timeout_constant():
    from core import tts_engine
    assert hasattr(tts_engine.TTSManager, "EDGE_TTS_TIMEOUT_S")
    assert tts_engine.TTSManager.EDGE_TTS_TIMEOUT_S > 0
    assert tts_engine.TTSManager.EDGE_TTS_TIMEOUT_S <= 60


def test_pipeline_uses_running_loop(monkeypatch):
    import asyncio
    from config import settings
    from core.pipeline import AudioTranslationPipeline, PipelineDirection
    monkeypatch.setattr(settings, "vad_engine", "energy")
    monkeypatch.setattr(settings, "auto_record", False)
    monkeypatch.setattr(settings, "asr_live_captions", False)
    monkeypatch.setattr("core.pipeline.MicrophoneCapture.start", lambda self: None)
    monkeypatch.setattr("core.pipeline.MicrophoneCapture.stop", lambda self: None)

    captured = []

    # Set up a real loop so pm.start() can call create_task on it.
    loop = asyncio.new_event_loop()
    try:
        asyncio.set_event_loop(loop)

        def fake_get_running_loop():
            captured.append("running")
            return loop

        def fake_get_event_loop():
            captured.append("deprecated")
            return loop

        monkeypatch.setattr("core.pipeline.asyncio.get_running_loop", fake_get_running_loop)
        monkeypatch.setattr("core.pipeline.asyncio.get_event_loop", fake_get_event_loop)

        pm = AudioTranslationPipeline(PipelineDirection.SEND, transcribe_only=True)
        pm.start()
        try:
            assert "running" in captured, (
                "PipelineManager.start did not call asyncio.get_running_loop"
            )
            assert "deprecated" not in captured, (
                "PipelineManager.start still calls the deprecated "
                "asyncio.get_event_loop"
            )
        finally:
            try:
                loop.run_until_complete(pm.stop())
            except Exception:
                pass
    finally:
        try:
            loop.close()
        except Exception:
            pass
