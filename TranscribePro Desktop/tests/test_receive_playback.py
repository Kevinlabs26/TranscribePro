import asyncio
import io
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
import pytest
import soundfile as sf

from config import settings
from core import audio_capture, pipeline as pipeline_root, server
from core.errors import AudioDeviceError
from core.gemini_live_pipeline import GeminiLivePipeline
from core.pipeline import AudioTranslationPipeline, PipelineDirection


def _wav_bytes(samples=240, rate=16000):
    buf = io.BytesIO()
    sf.write(buf, np.full(samples, 0.2, dtype=np.float32), rate, format="WAV")
    return buf.getvalue()


def test_receive_playback_uses_independent_lock_and_stream_without_sd_play(monkeypatch):
    recv = audio_capture.AudioPlayback("system", role="receive")
    send = audio_capture.AudioPlayback("default", role="send")
    assert recv._output_lock is not send._output_lock

    written = []

    class FakeOutputStream:
        active = False

        def __init__(self, *, samplerate, channels, device, **_kw):
            self.samplerate = samplerate
            self.channels = channels
            self.device = device

        def start(self):
            self.active = True

        def write(self, frames):
            written.append((self.samplerate, self.channels, len(frames)))

        def stop(self):
            self.active = False

        def abort(self):
            self.active = False

        def close(self):
            pass

    monkeypatch.setattr(audio_capture, "MAC_AUDIO", False)
    monkeypatch.setattr(settings, "receive_tts_enabled", True)
    monkeypatch.setattr(settings, "receive_tts_volume", 100)
    monkeypatch.setattr(audio_capture.sd, "query_devices", lambda *args: {"hostapi": 0, "name": "Headphones", "max_output_channels": 2})
    monkeypatch.setattr(audio_capture.sd, "query_hostapis", lambda *args: {"name": "MME"})
    monkeypatch.setattr(audio_capture.sd, "OutputStream", FakeOutputStream)
    monkeypatch.setattr(audio_capture.sd, "play", lambda *a, **kw: pytest.fail("receive playback must not call global sd.play"))

    assert recv._play(_wav_bytes(320, 16000)) is True
    assert sum(rows for _rate, _ch, rows in written) == 320


def test_macos_list_receive_devices_excludes_blackhole_and_rejects_blackhole_selection(monkeypatch):
    devices = [
        {"name": "MacBook Speakers", "max_input_channels": 0, "max_output_channels": 2, "hostapi": 0},
        {"name": "BlackHole 16ch", "max_input_channels": 16, "max_output_channels": 16, "hostapi": 0},
        {"name": "BlackHole 2ch", "max_input_channels": 2, "max_output_channels": 2, "hostapi": 0},
    ]
    monkeypatch.setattr(audio_capture, "MAC_AUDIO", True)
    monkeypatch.setattr(audio_capture.sd, "query_devices", lambda dev=None, kind=None: devices[dev or 0] if (dev is not None or kind == "output") else devices)

    listed = audio_capture.AudioPlayback.list_receive_devices()
    assert [d.name for d in listed] == ["MacBook Speakers"]

    dev_idx, info = audio_capture.AudioPlayback("system", role="receive").check_device()
    assert dev_idx is None
    assert info["name"] == "MacBook Speakers"

    with pytest.raises(AudioDeviceError, match="headphones or speakers"):
        audio_capture.AudioPlayback("2", role="receive").check_device()


def test_windows_receive_playback_rejects_virtual_cable_as_default_output(monkeypatch):
    monkeypatch.setattr(audio_capture, "MAC_AUDIO", False)
    monkeypatch.setattr(audio_capture.sd, "query_devices", lambda *_args: {
        "name": "CABLE Input (VB-Audio Virtual Cable)",
    })

    with pytest.raises(AudioDeviceError, match="headphones or speakers"):
        audio_capture.AudioPlayback("system", role="receive").check_device()


@pytest.mark.asyncio
async def test_gemini_live_receive_streams_audio_and_never_blocks_mic(monkeypatch):
    from core import gemini_live_pipeline as glp

    events = []
    played_blocks = []

    class FakeCapture:
        def __init__(self, **_kw):
            self._cbs = []

        def add_callback(self, cb):
            self._cbs.append(cb)

        def start(self):
            pass

        def stop(self):
            pass

    class FakeReceivePlayback:
        def __init__(self, device_id, *, role="send"):
            assert role == "receive"
            self.device_id = device_id
            self.on_started = None

        def check_device(self):
            pass

        def blocks_microphone(self):
            return True

        def is_muted(self):
            return False

        def reset_abort(self):
            pass

        def abort(self):
            pass

        async def play_pcm_async(self, frames, _rate):
            if self.on_started:
                self.on_started()
            async for block in frames:
                played_blocks.append(block)
            return True

    sent_pcm = []

    class FakeLiveClient:
        def __init__(self, **_kw):
            pass

        async def start(self):
            pass

        async def send_pcm16(self, pcm_bytes):
            sent_pcm.append(pcm_bytes)

        async def send_audio_stream_end(self):
            pass

        async def close(self):
            pass

    monkeypatch.setattr(settings, "auto_record", False)
    monkeypatch.setattr(settings, "receive_tts_enabled", True)
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [{"id": "g1", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "test-key"}])
    monkeypatch.setattr(glp, "MAC_AUDIO", False, raising=False)
    monkeypatch.setattr(glp, "AudioPlayback", FakeReceivePlayback)
    monkeypatch.setattr(glp, "SystemAudioCapture", FakeCapture)
    monkeypatch.setattr(glp, "GeminiLiveClient", FakeLiveClient)
    monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, data: events.append((ev, data)))

    pipe = GeminiLivePipeline(
        PipelineDirection.RECEIVE, "en", "zh", "system:default", output_device="system", receive_tts_enabled=True
    )
    pipe.start()
    await asyncio.sleep(0.02)

    pipe._on_capture_chunk(np.full(1600, 0.25, dtype=np.float32))
    await asyncio.sleep(0.03)
    assert len(sent_pcm) == 1
    assert np.max(np.abs(np.frombuffer(sent_pcm[0], dtype="<i2"))) > 1000

    voiced = (np.ones(480, dtype="<i2") * 900).tobytes()
    pipe._handle_translated_audio(voiced, "turn-r1")
    pipe._handle_turn_closed("turn-r1")
    await asyncio.sleep(0.05)

    assert len(played_blocks) == 1
    assert any(ev == "speech_output" and data["direction"] == "receive" and data["status"] == "played" for ev, data in events)
    await pipe.stop()


@pytest.mark.asyncio
async def test_api_receive_playback_toggles_mid_session(monkeypatch):
    class FakeRecvPipe:
        def __init__(self):
            self._stopping = False
            self.playback = None
            self._relay = None
            self.cancelled = 0

        async def cancel_speech(self):
            self.cancelled += 1

    fake_pipe = FakeRecvPipe()
    monkeypatch.setattr(pipeline_root.translation_manager, "receive_pipeline", fake_pipe)
    monkeypatch.setattr(audio_capture.AudioPlayback, "check_device", lambda self: (None, {"name": "Headset"}))
    monkeypatch.setattr(server, "save_settings", lambda: True)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    resp_on = client.post("/api/receive/playback", json={"enabled": True, "output_device": "system"})
    assert resp_on.status_code == 200
    assert resp_on.json() == {"status": "ok", "enabled": True, "output_device": "system"}
    assert fake_pipe.playback is not None and fake_pipe.playback.role == "receive"
    assert fake_pipe._relay is not None and fake_pipe._relay.direction == "receive"

    resp_off = client.post("/api/receive/playback", json={"enabled": False})
    assert resp_off.status_code == 200
    assert resp_off.json()["enabled"] is False
    assert fake_pipe.cancelled == 1
    monkeypatch.setattr(pipeline_root.translation_manager, "receive_pipeline", None)


@pytest.mark.asyncio
async def test_classic_receive_pipeline_speaks_translation_with_receive_direction(monkeypatch):
    events = []
    spoken = []

    class FakePlayback:
        def __init__(self, dev, *, role="send"):
            assert role == "receive"
            self.device_id = dev
            self.on_started = None

        def check_device(self):
            pass

        def is_muted(self):
            return False

        def reset_abort(self):
            pass

    async def fake_speak(text, lang, engine, playback):
        if playback.on_started:
            playback.on_started()
        spoken.append((text, lang, playback.device_id))
        return True

    from core import tts_engine

    monkeypatch.setattr(pipeline_root, "AudioPlayback", FakePlayback)
    monkeypatch.setattr(tts_engine.tts_manager, "speak", fake_speak)
    monkeypatch.setattr(pipeline_root.translation_manager, "emit", lambda ev, data: events.append((ev, data)))
    monkeypatch.setattr(pipeline_root.stats_manager, "record_tts", lambda: None)

    pipe = AudioTranslationPipeline(
        PipelineDirection.RECEIVE, "en", "zh", output_device="system", receive_tts_enabled=True
    )
    pipe._loop = asyncio.get_running_loop()
    pipe._start_speech_worker()
    pipe._speech_queue.put_nowait((11, "你好", 0.0))
    await asyncio.sleep(0.05)

    assert spoken == [("你好", "zh", "system")]
    assert any(ev == "speech_output" and data["direction"] == "receive" and data["status"] == "played" for ev, data in events)
    await pipe.cancel_speech()


def test_default_receive_tts_volume_is_70_while_send_tts_stays_100():
    from config import Settings

    defaults = Settings()
    assert defaults.receive_tts_volume == 70
    assert defaults.tts_volume == 100


@pytest.mark.asyncio
async def test_mic_reopens_while_live_turn_is_still_open(monkeypatch):
    """The mic returns once the read-aloud fades, not when the idle live turn finally closes."""
    turn_closed = asyncio.Event()

    async def frames():
        yield np.full(240, 0.5, dtype=np.float32)
        yield np.zeros(240, dtype=np.float32)
        await turn_closed.wait()

    class Output:
        active = False
        latency = 0.0

        def __init__(self, **_kw):
            pass

        def start(self):
            self.active = True

        def write(self, block):
            if block.any():
                assert playback.blocks_microphone()

        def stop(self):
            self.active = False

        def abort(self):
            self.active = False

        def close(self):
            pass

    monkeypatch.setattr(audio_capture, "MAC_AUDIO", False)
    monkeypatch.setattr(settings, "receive_tts_enabled", True)
    monkeypatch.setattr(settings, "receive_tts_volume", 100)
    monkeypatch.setattr(audio_capture.sd, "query_devices", lambda *args: {"hostapi": 0, "name": "Headphones", "max_output_channels": 2})
    monkeypatch.setattr(audio_capture.sd, "query_hostapis", lambda *args: {"name": "MME"})
    monkeypatch.setattr(audio_capture.sd, "OutputStream", Output)
    playback = audio_capture.AudioPlayback("system", role="receive")
    playing = asyncio.create_task(playback.play_pcm_async(frames(), 24000))
    await asyncio.sleep(0.2)
    assert playback.blocks_microphone()
    await asyncio.sleep(playback.ECHO_TAIL_SECONDS + 0.2)
    assert not playing.done()
    assert not playback.blocks_microphone()
    turn_closed.set()
    assert await asyncio.wait_for(playing, 3)
    assert not playback.blocks_microphone()


def test_headphones_option_keeps_mic_open_during_read_aloud(monkeypatch):
    from types import SimpleNamespace

    from core.pipeline import TranslationManager

    manager = SimpleNamespace(receive_pipeline=SimpleNamespace(playback=SimpleNamespace(blocks_microphone=lambda: True)))
    monkeypatch.setattr(settings, "receive_tts_headphones", False)
    assert TranslationManager.is_receive_playback_blocking_mic(manager)
    monkeypatch.setattr(settings, "receive_tts_headphones", True)
    assert not TranslationManager.is_receive_playback_blocking_mic(manager)
