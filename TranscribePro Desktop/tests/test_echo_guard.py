"""Regression tests for cross-channel echo suppression and recent RECEIVE speech dedup."""

import asyncio
from types import SimpleNamespace

import numpy as np
import pytest

from core import gemini_live_pipeline as glp, pipeline as pipeline_root
from core.audio_capture import AudioPlayback
from core.echo_guard import RecentReceiveSpeechGuard
from core.pipeline import AudioTranslationPipeline, PipelineDirection, TypedSpeech


class _RecordingVad:
    def __init__(self):
        self.frames = []

    def process_audio(self, samples):
        self.frames.append(np.array(samples, copy=True))


class _RecordingStreamingAsr:
    available = True

    def __init__(self):
        self.fed_chunks = 0

    def feed(self, _samples):
        self.fed_chunks += 1
        return "echo"


class _FakeBlockingPlayback:
    def __init__(self, blocking: bool):
        self.blocking = blocking

    def blocks_microphone(self) -> bool:
        return self.blocking

    def is_muted(self) -> bool:
        return False


def test_recent_receive_speech_guard_catches_french_clauses_and_ignores_backchannels():
    guard = RecentReceiveSpeechGuard(ttl_seconds=25.0)
    full_receive_translation = (
        "Le seul Seigneur rédempteur Il faut toujours calmer votre cœur et être en Dieu. "
        "Dieu est votre rocher, il est votre soutien, ne gardez pas un cœur divisé, "
        "ayez un cœur unique pour venir."
    )
    guard.record_receive_speech(full_receive_translation, now=100.0)

    assert guard.is_likely_echo("Dieu est votre rocher. Il est votre soutien.", now=105.0)
    assert guard.is_likely_echo("Ne gardez pas un cœur divisé. Ayez un cœur unique pour venir.", now=108.0)
    assert guard.is_likely_echo("Dieu est votre roché, il est votre soutient", now=109.0)

    assert not guard.is_likely_echo("Oui", now=109.0)
    assert not guard.is_likely_echo("OK", now=109.0)
    assert not guard.is_likely_echo("Merci", now=109.0)
    assert not guard.is_likely_echo("Bonjour, est-ce que vous pouvez m'entendre maintenant ?", now=109.0)


def test_recent_receive_speech_guard_handles_cjk_and_ttl_expiry():
    guard = RecentReceiveSpeechGuard(ttl_seconds=25.0)
    guard.record_receive_speech("唯一的救赎主要时刻安静你们的心处在神里面", now=200.0)

    assert guard.is_likely_echo("安静你们的心处在神里面", now=210.0)
    assert not guard.is_likely_echo("好的", now=210.0)
    assert not guard.is_likely_echo("是的", now=210.0)
    assert not guard.is_likely_echo("安静你们的心处在神里面", now=230.0)


def test_classic_send_ducks_mic_and_streaming_while_receive_playback_active(monkeypatch):
    receive_playback = _FakeBlockingPlayback(True)
    monkeypatch.setattr(pipeline_root.translation_manager, "receive_pipeline", SimpleNamespace(playback=receive_playback))

    for transcribe_only in (False, True):
        receive_playback.blocking = True
        pipe = AudioTranslationPipeline(
            PipelineDirection.SEND, "fr", "zh", output_device="vb-cable", transcribe_only=transcribe_only,
        )
        if pipe.playback is not None:
            pipe.playback.uses_virtual_cable = True
        pipe.vad = _RecordingVad()
        pipe._streaming = _RecordingStreamingAsr()
        sample_chunk = np.full(480, 0.35, dtype=np.float32)

        pipe._feed_vad(sample_chunk)
        pipe._feed_streaming(sample_chunk)
        assert len(pipe.vad.frames) == 1
        assert float(np.max(np.abs(pipe.vad.frames[-1]))) == 0.0
        assert pipe._streaming.fed_chunks == 0

        receive_playback.blocking = False
        pipe._feed_vad(sample_chunk)
        pipe._feed_streaming(sample_chunk)
        assert float(np.max(np.abs(pipe.vad.frames[-1]))) == pytest.approx(0.35)
        assert pipe._streaming.fed_chunks == 1


@pytest.mark.asyncio
async def test_classic_receive_records_speech_and_send_suppresses_echo_except_typed(monkeypatch):
    pipeline_root.translation_manager.echo_guard.clear()
    try:
        from core import tts_engine

        events = []
        spoken_calls = []
        mt_calls = []

        recv_playback = _FakeBlockingPlayback(False)
        monkeypatch.setattr(pipeline_root, "AudioPlayback", lambda *_a, **_kw: recv_playback)
        monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, payload: events.append((ev, payload)))
        monkeypatch.setattr(pipeline_root.stats_manager, "record_tts", lambda: None)
        monkeypatch.setattr(pipeline_root.stats_manager, "record_translation", lambda *_a: None)
        monkeypatch.setattr(pipeline_root.history_manager, "add", lambda **_kw: 1)
        monkeypatch.setattr(pipeline_root.history_manager, "update_translation", lambda *_a: True)

        async def fake_speak(text, *_a):
            spoken_calls.append(text)
            return True

        monkeypatch.setattr(tts_engine.tts_manager, "speak", fake_speak)

        recv_pipe = AudioTranslationPipeline(
            PipelineDirection.RECEIVE, "zh", "fr", output_device="system", receive_tts_enabled=True,
        )
        recv_pipe._loop = asyncio.get_running_loop()
        recv_pipe._speech_queue = asyncio.Queue(maxsize=4)
        recv_worker = asyncio.create_task(recv_pipe._process_speech_queue())
        await recv_pipe._speech_queue.put((1, "Dieu est votre rocher, il est votre soutien.", 0.0))
        await recv_pipe._speech_queue.join()
        recv_worker.cancel()

        assert spoken_calls == ["Dieu est votre rocher, il est votre soutien."]
        assert pipeline_root.translation_manager.echo_guard.is_likely_echo("Dieu est votre rocher. Il est votre soutien.")

        async def fake_transcribe(*_a):
            return ("Dieu est votre rocher. Il est votre soutien.", "fr", {})

        async def fake_translate(text, *_a):
            mt_calls.append(text)
            return ("神是你的磐石，是你的靠山。", "mock")

        monkeypatch.setattr(pipeline_root.asr_manager, "transcribe", fake_transcribe)
        monkeypatch.setattr(pipeline_root.mt_manager, "translate", fake_translate)
        events.clear()

        send_pipe = AudioTranslationPipeline(PipelineDirection.SEND, "fr", "zh", output_device="vb-cable")
        send_pipe._timeline_start = 0.0
        await send_pipe._process_segment_async(SimpleNamespace(
            audio_data=np.zeros(480, dtype=np.float32),
            sample_rate=16000, start_time=0.0, end_time=0.5, ready_at=0.5, boundary_wait=0.0,
        ))
        assert mt_calls == []
        assert events == []

        await send_pipe._process_segment_async(TypedSpeech(text="Dieu est votre rocher, il est votre soutien.", ready_at=1.0))
        assert len(mt_calls) == 1
        assert any(ev == "translation" and payload["is_final"] for ev, payload in events)
    finally:
        pipeline_root.translation_manager.echo_guard.clear()


@pytest.mark.asyncio
async def test_gemini_live_cross_channel_ducking_and_echo_turn_suppression(monkeypatch):
    pipeline_root.translation_manager.echo_guard.clear()
    receive_playback = _FakeBlockingPlayback(True)
    monkeypatch.setattr(pipeline_root.translation_manager, "receive_pipeline", SimpleNamespace(playback=receive_playback))
    try:
        events = []
        relayed_turns = []

        class FakeSendRelay:
            speech_pending = 0

            def enqueue_audio(self, _pcm, turn_id, _sid):
                relayed_turns.append(turn_id)

            def finish_turn(self, _turn_id):
                pass

            def interrupt(self):
                pass

        monkeypatch.setattr(pipeline_root.history_manager, "add", lambda **_kw: 1)
        monkeypatch.setattr(pipeline_root.stats_manager, "record_translation", lambda *_a: None)
        monkeypatch.setattr(glp, "emit_translation_event", lambda direction, sid, src, tr, is_final, *_a, **_kw: events.append((direction, src, tr, is_final)))

        send_pipe = glp.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", output_device="vb-cable")
        send_pipe.playback.uses_virtual_cable = True
        send_pipe._relay = FakeSendRelay()
        send_pipe._loop = asyncio.get_running_loop()
        send_pipe._audio_send_queue = asyncio.Queue(maxsize=8)
        send_pipe._timeline_start = 0.0

        send_pipe._on_capture_chunk(np.full(1600, 0.3, dtype=np.float32))
        await asyncio.sleep(0.01)
        muted_pcm = send_pipe._audio_send_queue.get_nowait()
        assert int(np.max(np.abs(np.frombuffer(muted_pcm, dtype="<i2")))) == 0

        recv_pipe = glp.GeminiLivePipeline(PipelineDirection.RECEIVE, "zh", "fr", output_device="system", receive_tts_enabled=True)
        recv_pipe.playback = receive_playback
        recv_pipe._loop = asyncio.get_running_loop()
        recv_pipe._audio_send_queue = asyncio.Queue(maxsize=8)
        recv_pipe._timeline_start = 0.0

        recv_pipe._on_capture_chunk(np.full(1600, 0.3, dtype=np.float32))
        await asyncio.sleep(0.01)
        live_recv_pcm = recv_pipe._audio_send_queue.get_nowait()
        assert int(np.max(np.abs(np.frombuffer(live_recv_pcm, dtype="<i2")))) > 1000

        recv_pipe._handle_transcript({
            "turn_id": "turn-r", "original_text": "神是你的磐石",
            "translated_text": "Dieu est votre rocher, il est votre soutien.",
        }, True)

        send_pipe._handle_transcript({
            "turn_id": "turn-echo", "original_text": "Dieu est votre rocher. Il est votre soutien.",
            "translated_text": "神是你的磐石，是你的靠山。",
        }, True)
        send_pipe._handle_translated_audio(b"\x01\x00" * 100, "turn-echo")
        assert relayed_turns == []
        assert not any(direction == "send" for direction, *_rest in events)

        send_pipe._handle_transcript({
            "turn_id": "turn-typed", "original_text": "Dieu est votre rocher.",
            "translated_text": "神是你的磐石。", "input_kind": "typed",
        }, True)
        send_pipe._handle_translated_audio(b"\x01\x00" * 100, "turn-typed")
        assert relayed_turns == ["turn-typed"]
        assert any(direction == "send" for direction, *_rest in events)
        assert AudioPlayback.ECHO_TAIL_SECONDS == 0.6
    finally:
        pipeline_root.translation_manager.echo_guard.clear()
