"""Regression tests preventing RECEIVE self-loopback on Windows default system audio."""

import asyncio
import os
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
import pytest

from core import audio_capture as ac, gemini_live_pipeline as glp, pipeline as pipeline_root, server
from core.echo_guard import (
    create_receive_capture,
    create_send_capture,
    record_receive_turn_texts,
    should_duck_pipeline_capture,
    should_suppress_gemini_send_turn,
    should_suppress_receive_self_echo,
    start_capture_with_fallback,
)
from core.errors import AudioDeviceError
from core.gemini_live_protocol import build_interpreter_instruction
from core.pipeline import AudioTranslationPipeline, PipelineDirection


class _DummyPopen:
    launched_args = []

    def __init__(self, args, **_kwargs):
        type(self).launched_args.append(args)
        self.returncode = None

    def poll(self):
        return 0


class _BlockingPlayback:
    def __init__(self, blocking: bool):
        self.blocking = blocking

    def blocks_microphone(self) -> bool:
        return self.blocking


def test_local_send_monitor_does_not_feed_unisolated_receive_input(monkeypatch):
    monkeypatch.setattr(pipeline_root.settings, "send_monitor_mode", "monitor")
    send_player = ac.AudioPlayback("vb-cable")
    send_player.uses_virtual_cable = True
    send_player._echo_until = float("inf")
    manager = SimpleNamespace(send_pipeline=SimpleNamespace(playback=send_player))

    assert not send_player.blocks_microphone()
    assert should_duck_pipeline_capture("receive", ac.MicrophoneCapture(), None, manager=manager)
    assert not should_duck_pipeline_capture("receive", ac.ProcessAudioCapture(123), None, manager=manager)


def test_send_source_keeps_microphone_and_playback_routes_separate(monkeypatch):
    import psutil

    monkeypatch.setattr(ac.os, "name", "nt")
    monkeypatch.setattr(psutil, "pid_exists", lambda pid: pid == 12345)
    monkeypatch.setattr(psutil, "Process", lambda: SimpleNamespace(parents=lambda: []))
    args = {"mic_cls": ac.MicrophoneCapture, "process_cls": ac.ProcessAudioCapture, "mac_audio": False}

    mic = create_send_capture("mic:7", 16000, **args)
    assert mic.device_id == "7" and mic.filter_system_playback
    selected_app = create_send_capture("app:12345", 16000, **args)
    assert selected_app.process_id == 12345 and selected_app.mode == "includetree"
    assert not should_duck_pipeline_capture("send", selected_app, _BlockingPlayback(True))
    with pytest.raises(AudioDeviceError, match="unavailable"):
        create_send_capture("app:12346", 16000, **args)

    mac_input = create_send_capture("system:default", 16000, **{**args, "mac_audio": True})
    assert mac_input.device_id == "BlackHole 16ch" and not mac_input.filter_system_playback


def test_receive_chinese_lock_rejects_kana_and_keeps_translation(monkeypatch):
    captions = []
    saved = []
    monkeypatch.setattr(glp, "emit_translation_event", lambda *args, **_kw: captions.append(args))
    monkeypatch.setattr(glp.history_manager, "add", lambda **row: saved.append(row))
    monkeypatch.setattr(glp.stats_manager, "record_translation", lambda *_args: None)
    monkeypatch.setattr(glp, "record_receive_turn_texts", lambda *_args, **_kw: None)

    pipe = glp.GeminiLivePipeline(PipelineDirection.RECEIVE, "zh", "fr")
    pipe._handle_transcript({"turn_id": "1", "interim_text": "はい、こんにちは"}, False)
    pipe._handle_transcript({
        "turn_id": "1", "original_text": "あの、こんにちは", "translated_text": "Bonjour.",
    }, True)
    pipe._handle_transcript({"turn_id": "2", "original_text": "这是下一句。"}, True)

    assert [(row[2], row[3]) for row in captions] == [("", ""), ("", "Bonjour."), ("这是下一句。", "")]
    assert [row["source_text"] for row in saved] == ["", "这是下一句。"]
    assert "Transcribe the source in Simplified Chinese" in build_interpreter_instruction("zh", "fr")


def test_process_audio_capture_supports_excludetree_and_rejects_invalid_mode(monkeypatch, tmp_path):
    with pytest.raises(ValueError, match="Unsupported process capture mode"):
        ac.ProcessAudioCapture(process_id=1234, mode="invalid")

    monkeypatch.setattr(ac, "__file__", str(tmp_path / "core" / "audio_capture.py"))
    helper_path = tmp_path / "native" / "bin" / "ApplicationLoopback.exe"
    helper_path.parent.mkdir(parents=True, exist_ok=True)
    helper_path.write_bytes(b"")
    _DummyPopen.launched_args = []
    monkeypatch.setattr(ac.subprocess, "Popen", _DummyPopen)

    capture = ac.ProcessAudioCapture(process_id=4321, sample_rate=16000, mode="excludetree")
    assert capture.mode == "excludetree"
    assert (ac.ProcessAudioCapture.helper_available() is True) or (os.name != "nt")
    capture.start()
    capture.stop()

    assert _DummyPopen.launched_args
    assert _DummyPopen.launched_args[-1][1:3] == ["4321", "excludetree"]


def test_create_receive_capture_routes_default_system_audio_to_self_excluded_loopback(monkeypatch):
    monkeypatch.setattr(ac.os, "name", "nt")
    monkeypatch.setattr(ac.ProcessAudioCapture, "helper_available", staticmethod(lambda: True))

    common = {
        "mic_cls": ac.MicrophoneCapture,
        "process_cls": ac.ProcessAudioCapture,
        "system_cls": ac.SystemAudioCapture,
        "mac_audio": False,
        "mac_receive_device": "BlackHole 16ch",
        "default_monitor_device": "system:default",
        "real_process_cls": ac.ProcessAudioCapture,
        "real_system_cls": ac.SystemAudioCapture,
    }

    for dev_id in ("system:default", "", None):
        # Default system audio always uses endpoint WASAPI loopback (with ducking + echo guard)
        # so VoIP communication streams in WhatsApp Desktop and Microsoft Teams are never silenced.
        for tts_flag in (True, False):
            cap = create_receive_capture(dev_id, None, 16000, receive_tts_enabled=tts_flag, **common)
            assert isinstance(cap, ac.SystemAudioCapture)

    app_cap = create_receive_capture("system:default", 7788, 16000, **common)
    assert isinstance(app_cap, ac.ProcessAudioCapture)
    assert app_cap.mode == "includetree"
    assert app_cap.process_id == 7788

    specific_speaker_cap = create_receive_capture("Speakers (Realtek)", None, 16000, **common)
    assert isinstance(specific_speaker_cap, ac.SystemAudioCapture)

    # When unit tests monkeypatch only SystemAudioCapture, keep routing to the mocked SystemAudioCapture.
    class FakeSystemCapture:
        def __init__(self, **_kw):
            pass

    mock_cap = create_receive_capture(
        "system:default", None, 16000, **{**common, "system_cls": FakeSystemCapture}
    )
    assert isinstance(mock_cap, FakeSystemCapture)


def test_start_capture_with_fallback_transfers_callbacks_and_guards_unisolated_receive(monkeypatch):
    monkeypatch.setattr(ac, "__file__", str("missing_dir/core/audio_capture.py"))
    failing_excludetree = ac.ProcessAudioCapture(process_id=os.getpid(), sample_rate=16000, mode="excludetree")
    failing_excludetree.start = lambda: (_ for _ in ()).throw(RuntimeError("helper blocked"))
    cb = lambda _samples: None
    failing_excludetree.add_callback(cb)

    started_callbacks = []

    class FallbackSystemCapture(ac.SystemAudioCapture):
        def __init__(self):
            super().__init__()
            self.started = False

        def add_callback(self, callback):
            super().add_callback(callback)
            started_callbacks.append(callback)

        def start(self):
            self.started = True

    active = start_capture_with_fallback(failing_excludetree, FallbackSystemCapture)
    assert isinstance(active, FallbackSystemCapture)
    assert active.started is True
    assert started_callbacks == [cb]

    blocking_playback = _BlockingPlayback(True)
    # Process-isolated RECEIVE stays full-duplex even while RECEIVE TTS is playing.
    assert not should_duck_pipeline_capture("receive", failing_excludetree, blocking_playback)
    # Unisolated SystemAudioCapture fallback must duck RECEIVE while RECEIVE TTS plays.
    assert should_duck_pipeline_capture("receive", active, blocking_playback)
    blocking_playback.blocking = False
    assert not should_duck_pipeline_capture("receive", active, blocking_playback)
    # Unrecognized FakeCapture in other unit tests must not be accidentally ducked.
    assert not should_duck_pipeline_capture("receive", SimpleNamespace(), _BlockingPlayback(True))


@pytest.mark.parametrize(
    ("device_id", "device_name", "mac_audio", "isolated"),
    [
        ("12", "Microphone (Realtek USB Audio)", False, False),
        ("12", "CABLE Output (VB-Audio Virtual Cable)", False, True),
        ("BlackHole 16ch", "BlackHole 16ch", True, True),
    ],
)
def test_receive_microphone_uses_resolved_input_to_decide_echo_guard(
    monkeypatch, device_id, device_name, mac_audio, isolated,
):
    device = {"name": device_name, "max_input_channels": 16}
    monkeypatch.setattr(ac, "MAC_AUDIO", mac_audio)
    monkeypatch.setattr(ac.sd, "query_devices", lambda index=None, *_: [device] if index is None else device)
    stream = SimpleNamespace(start=lambda: None, stop=lambda: None, close=lambda: None)
    monkeypatch.setattr(ac.sd, "InputStream", lambda **_kwargs: stream)
    from core import mac_audio_fallback

    monkeypatch.setattr(mac_audio_fallback, "open_mac_input_stream", lambda *_args: stream)
    capture = ac.MicrophoneCapture(device_id=device_id)
    capture.start()
    try:
        assert should_duck_pipeline_capture("receive", capture, _BlockingPlayback(True)) is not isolated
    finally:
        capture.stop()


@pytest.mark.asyncio
@pytest.mark.parametrize("device_id", ["mic:12", "system:default"])
async def test_classic_receive_guards_vad_when_playback_is_enabled_mid_session(monkeypatch, device_id):
    frames = []
    monkeypatch.setattr(pipeline_root, "MAC_AUDIO", False)
    monkeypatch.setattr(ac.ProcessAudioCapture, "helper_available", staticmethod(lambda: False))
    monkeypatch.setattr(ac.MicrophoneCapture, "start", lambda self: None)
    monkeypatch.setattr(ac.SystemAudioCapture, "start", lambda self: None)
    monkeypatch.setattr(pipeline_root.settings, "auto_record", False)
    monkeypatch.setattr(pipeline_root.settings, "speaker_diarization_enabled", False)
    monkeypatch.setattr(pipeline_root.settings, "asr_live_captions", False)
    monkeypatch.setattr(pipeline_root, "VADProcessor", lambda **_kwargs: SimpleNamespace(process_audio=frames.append))
    pipe = AudioTranslationPipeline(PipelineDirection.RECEIVE, device_id=device_id, receive_tts_enabled=False)
    pipe.start()
    try:
        on_audio = pipe.capture._callbacks[0]
        samples = np.full(480, 0.25, dtype=np.float32)
        on_audio(samples)
        assert np.array_equal(frames[-1], samples)

        pipe.playback = _BlockingPlayback(True)
        on_audio(samples)
        if device_id == "system:default":
            # Default system loopback attaches digital loopback AEC and remains full-duplex.
            assert getattr(pipe.capture, "playback_canceller", None) is not None
            assert np.array_equal(frames[-1], samples)
        else:
            # Physical microphone on RECEIVE has no AEC reference and still mutes during playback.
            assert not np.any(frames[-1])

        pipe.playback.blocking = False
        on_audio(samples)
        assert np.array_equal(frames[-1], samples)
    finally:
        pipe._worker.cancel()
        await asyncio.gather(pipe._worker, return_exceptions=True)


@pytest.mark.asyncio
async def test_gemini_receive_does_not_send_mic_feedback_to_recognizer():
    pipe = glp.GeminiLivePipeline(PipelineDirection.RECEIVE, "zh", "fr", device_id="mic:12")
    pipe.capture = ac.MicrophoneCapture(device_id="12")
    pipe.playback = _BlockingPlayback(True)
    pipe._loop = asyncio.get_running_loop()
    pipe._audio_send_queue = asyncio.Queue()
    samples = np.full(1600, 0.25, dtype=np.float32)

    pipe._on_capture_chunk(samples)
    echoed = await asyncio.wait_for(pipe._audio_send_queue.get(), timeout=1)
    assert not np.any(np.frombuffer(echoed, dtype="<i2"))

    pipe.playback.blocking = False
    pipe._on_capture_chunk(samples)
    heard = await asyncio.wait_for(pipe._audio_send_queue.get(), timeout=1)
    assert np.all(np.frombuffer(heard, dtype="<i2") > 0)


@pytest.mark.asyncio
async def test_receive_heard_source_speech_suppresses_whatsapp_speaker_bleed_into_send(monkeypatch):
    pipeline_root.translation_manager.echo_guard.clear()
    try:
        events = []
        mt_calls = []
        monkeypatch.setattr(pipeline_root.history_manager, "add", lambda **_kw: 1)
        monkeypatch.setattr(pipeline_root.history_manager, "update_translation", lambda *_a: True)
        monkeypatch.setattr(pipeline_root.stats_manager, "record_translation", lambda *_a: None)
        monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, payload: events.append((ev, payload)))
        monkeypatch.setattr(glp, "emit_translation_event", lambda direction, _sid, src, tr, is_final, *_a, **_kw: events.append((direction, src, tr, is_final)))

        # Even with receive_tts_enabled=False (playback=None), RECEIVE records incoming remote audio.
        recv_live = glp.GeminiLivePipeline(PipelineDirection.RECEIVE, "fr", "zh", receive_tts_enabled=False)
        recv_live._timeline_start = 0.0
        recv_live._handle_transcript({
            "turn_id": "wa-1",
            "original_text": "Si si, je mets le téléphone en charge maintenant. Voilà, je pourrais en fait, je revenais vu que je viens d'arriver.",
            "translated_text": "是的，如果我把手机充上电现在。",
        }, True)
        recv_live._handle_transcript({
            "turn_id": "wa-2",
            "original_text": "Avant le début de la réunion.",
            "translated_text": "",
        }, True)

        send_live = glp.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", output_device="vb-cable")
        send_live._timeline_start = 0.0
        send_live._handle_transcript({
            "turn_id": "mic-bleed-1",
            "original_text": "Si si, si je mets le téléphone en charge maintenant, voilà, je pourrais en fait je revenais à ce que je viens d'arriver.",
            "translated_text": "",
        }, True)
        send_live._handle_transcript({
            "turn_id": "mic-bleed-2",
            "original_text": "Avant le début de la réunion.",
            "translated_text": "",
        }, True)
        assert not any(ev[0] == "send" for ev in events)

        async def fake_transcribe(audio_arr, *_a):
            return ("Avant le début de la réunion." if float(audio_arr[0]) < 0 else "请问会议几点开始？", "fr", {})

        async def fake_translate(text, *_a):
            mt_calls.append(text)
            return ("À quelle heure commence la réunion ?", "mock")

        monkeypatch.setattr(pipeline_root.asr_manager, "transcribe", fake_transcribe)
        monkeypatch.setattr(pipeline_root.mt_manager, "translate", fake_translate)

        classic_recv = AudioTranslationPipeline(PipelineDirection.RECEIVE, "fr", "zh")
        classic_recv._timeline_start = 0.0
        await classic_recv._process_segment_async(SimpleNamespace(
            audio_data=np.full(160, -0.2, dtype=np.float32),
            sample_rate=16000, start_time=0.0, end_time=0.5, ready_at=0.5, boundary_wait=0.0,
        ))
        classic_send = AudioTranslationPipeline(PipelineDirection.SEND, "zh", "fr", output_device="vb-cable")
        classic_send._timeline_start = 0.0
        events.clear()
        mt_calls.clear()
        await classic_send._process_segment_async(SimpleNamespace(
            audio_data=np.full(160, -0.2, dtype=np.float32),
            sample_rate=16000, start_time=0.0, end_time=0.5, ready_at=0.5, boundary_wait=0.0,
        ))
        assert mt_calls == []
        await classic_send._process_segment_async(SimpleNamespace(
            audio_data=np.full(160, 0.2, dtype=np.float32),
            sample_rate=16000, start_time=0.0, end_time=0.5, ready_at=0.5, boundary_wait=0.0,
        ))
        assert mt_calls == ["请问会议几点开始？"]
    finally:
        pipeline_root.translation_manager.echo_guard.clear()


def test_receive_mic_and_wrong_language_do_not_suppress_send_speech():
    pipeline_root.translation_manager.echo_guard.clear()
    try:
        # 1. A physical microphone assigned to RECEIVE must not poison SEND.
        mic_cap = ac.MicrophoneCapture(device_id="1")
        record_receive_turn_texts("我现在说的是中文", "", None, capture=mic_cap, source_lang="zh")
        assert not should_suppress_gemini_send_turn("t1", "我现在说的是中文", "", None, set())

        # 2. CJK bleed picked up while RECEIVE expects French must not suppress SEND Chinese speech.
        sys_cap = ac.SystemAudioCapture(device_name="system:default")
        record_receive_turn_texts("真的还是不行啊", "C'est vraiment pas possible", None, capture=sys_cap, source_lang="fr")
        assert not should_suppress_gemini_send_turn("t2", "真的还是不行啊", "", None, set())

        # 3. Legitimate French RECEIVE speech still suppresses SEND speaker bleed.
        record_receive_turn_texts("Tu sais quoi il y a Boulanger", "", None, capture=sys_cap, source_lang="fr")
        assert should_suppress_gemini_send_turn("t3", "Tu sais quoi il y a Boulanger", "", None, set())
    finally:
        pipeline_root.translation_manager.echo_guard.clear()


@pytest.mark.parametrize("speaker_names", [[], ["Test Speaker"]])
def test_list_devices_succeeds_from_fastapi_worker_thread_and_filters_loopback_helper(monkeypatch, speaker_names):
    assert "applicationloopback.exe" in ac.SystemAudioCapture._NOISE_PROCESS_NAMES
    monkeypatch.setattr(ac, "MAC_AUDIO", False)
    monkeypatch.setattr(ac.sc, "all_speakers", lambda: [
        SimpleNamespace(name=name) for name in speaker_names
    ])
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    resp = client.get("/api/devices")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["system_loopback"] == [
        {"id": f"system:{name}", "name": name} for name in speaker_names
    ]


def test_cjk_send_drops_untranslated_foreign_bleed_without_blocking_chinese_or_typed(monkeypatch):
    events = []
    saved = []
    monkeypatch.setattr(glp, "emit_translation_event", lambda *args, **_kw: events.append(args))
    monkeypatch.setattr(glp.history_manager, "add", lambda **row: saved.append(row))
    monkeypatch.setattr(glp.stats_manager, "record_translation", lambda *_args: None)

    pipe = glp.GeminiLivePipeline(PipelineDirection.SEND, "zh", "fr", output_device="vb-cable")
    # 1. Untranslated French bleed leaked from WhatsApp speaker/mic must be dropped silently.
    pipe._handle_transcript({
        "turn_id": "bleed-1",
        "original_text": "Sur ces images, les chrétiens sont extatiques, pleins d'enthousiasme.",
        "translated_text": "",
    }, True)
    pipe._handle_transcript({"turn_id": "bleed-2", "interim_text": "En février ...", "translated_text": ""}, False)
    assert events == []
    assert saved == []

    # 2. Untranslated Chinese interim, mixed Chinese+brand, short OK, typed French, and translated turns must pass.
    pipe._handle_transcript({"turn_id": "cn-1", "interim_text": "我每天用Google Chrome", "translated_text": ""}, False)
    pipe._handle_transcript({"turn_id": "cn-2", "original_text": "OK", "translated_text": ""}, True)
    pipe._handle_transcript({
        "turn_id": "typed-1",
        "original_text": "Bonjour tout le monde.",
        "translated_text": "",
        "input_kind": "typed",
    }, True)
    pipe._handle_transcript({
        "turn_id": "cn-3",
        "original_text": "你好",
        "translated_text": "Bonjour.",
    }, True)
    assert [row[2] for row in events] == ["我每天用Google Chrome", "OK", "Bonjour tout le monde.", "你好"]
    assert len(saved) == 3


def test_should_suppress_receive_self_echo_drops_leaked_tts_without_blocking_remote_french(monkeypatch):
    pipeline_root.translation_manager.echo_guard.clear()
    try:
        events = []
        saved = []
        monkeypatch.setattr(glp, "emit_translation_event", lambda *args, **_kw: events.append(args))
        monkeypatch.setattr(glp.history_manager, "add", lambda **row: saved.append(row))
        monkeypatch.setattr(glp.stats_manager, "record_translation", lambda *_args: None)

        playback = SimpleNamespace(is_muted=lambda: False)
        pipe = glp.GeminiLivePipeline(PipelineDirection.RECEIVE, "fr", "zh", receive_tts_enabled=True)
        pipe.playback = playback
        pipe.capture = ac.SystemAudioCapture(device_name="system:default")
        pipe._handle_transcript({
            "turn_id": "fr-1",
            "original_text": "Les croyants arrivent à comprendre cela.",
            "translated_text": "信徒们能够理解这一点。",
        }, True)
        assert len(events) == 1
        assert should_suppress_receive_self_echo("信徒们能够理解这一点", "fr", "zh", playback)

        # Leaked Chinese residual echoing back into RECEIVE is suppressed cleanly.
        pipe._handle_transcript({
            "turn_id": "echo-1",
            "original_text": "信徒们能够理解这一点。",
            "translated_text": "Les croyants peuvent comprendre cela.",
        }, True)
        assert len(events) == 1
        assert len(saved) == 1
    finally:
        pipeline_root.translation_manager.echo_guard.clear()


def test_windows_job_object_terminates_child_when_handle_closes():
    import subprocess
    import sys
    from core.win_job import attach_process_to_kill_on_close_job, close_job_handle

    assert attach_process_to_kill_on_close_job(0) is None
    if os.name != "nt":
        return
    proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(10)"])
    job = None
    try:
        job = attach_process_to_kill_on_close_job(proc.pid)
        assert job is not None
        close_job_handle(job)
        job = None
        assert proc.wait(timeout=3.0) != 0 or proc.poll() is not None
    finally:
        close_job_handle(job)
        if proc.poll() is None:
            proc.kill()
            proc.wait(timeout=2.0)
