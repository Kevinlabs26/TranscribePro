import asyncio
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

from core import audio_capture, pipeline
from core.errors import AudioDeviceError, VirtualCableUnavailable


@pytest.fixture
def mac_devices(monkeypatch):
    sd = audio_capture.sd
    devices = [
        {"name": "MacBook Microphone", "max_input_channels": 1, "max_output_channels": 0, "hostapi": 0},
        {"name": "MacBook Speakers", "max_input_channels": 0, "max_output_channels": 2, "hostapi": 0},
        {"name": "BlackHole 16ch", "max_input_channels": 16, "max_output_channels": 16, "hostapi": 0},
        {"name": "BlackHole 2ch", "max_input_channels": 2, "max_output_channels": 2, "hostapi": 0},
    ]
    monkeypatch.setattr(audio_capture, "MAC_AUDIO", True)
    monkeypatch.setattr(pipeline, "MAC_AUDIO", True)
    monkeypatch.setattr(sd, "query_devices", lambda device=None, kind=None: devices[device] if device is not None else devices)
    monkeypatch.setattr(sd, "query_hostapis", lambda index: {"name": "Core Audio"})
    monkeypatch.setattr(sd, "CoreAudioSettings", object)
    return devices


def test_macos_playback_cannot_fall_back_to_speakers(mac_devices):
    assert [device.name for device in audio_capture.SystemAudioCapture.list_devices()] == ["BlackHole 16ch"]
    assert [device.name for device in audio_capture.AudioPlayback.list_devices()] == ["BlackHole 2ch"]
    # Even an old saved speaker ID cannot override the dedicated Mac output.
    output = audio_capture.AudioPlayback("1")
    assert output.check_device() == (3, mac_devices[3])
    assert output.uses_virtual_cable
    output.check_microphone_route(audio_capture.MicrophoneCapture("0"))
    with pytest.raises(AudioDeviceError, match="physical microphone"):
        output.check_microphone_route(audio_capture.MicrophoneCapture("3"))
    mac_devices.pop()
    with pytest.raises(VirtualCableUnavailable):
        output.check_device()
    assert audio_capture.AudioPlayback.list_devices() == []


@pytest.mark.asyncio
async def test_macos_stream_sends_first_block_to_blackhole_while_synthesis_is_open(monkeypatch, mac_devices):
    writes = []
    started = asyncio.Event()

    class OutputStream:
        active = False

        def __init__(self, *, device, **kwargs):
            assert device == 3

        def start(self):
            self.active = True

        def write(self, frames):
            writes.append(len(frames))

        def stop(self):
            self.active = False

        def close(self):
            pass

    monkeypatch.setattr(pipeline.settings, "tts_mute", False)
    monkeypatch.setattr(pipeline.settings, "tts_volume", 100)
    monkeypatch.setattr(audio_capture.sd, "OutputStream", OutputStream)
    player = audio_capture.AudioPlayback("vb-cable")
    player.on_started = started.set

    async def frames():
        yield np.zeros(480, dtype=np.float32)
        await asyncio.wait_for(started.wait(), 2)
        assert writes == [480]
        yield np.ones(640, dtype=np.float32)

    assert await player.play_pcm_async(frames(), 24000)
    assert writes == [480, 640]


def test_macos_local_voice_uses_matching_language_and_synthesizes_to_file(monkeypatch):
    import soundfile as sf
    from core import tts_engine

    def say(args, **kwargs):
        if args == ["/usr/bin/say", "-v", "?"]:
            return SimpleNamespace(stdout=b"Samantha en_US # Hello\nThomas fr_FR # Bonjour\n")
        assert args[:4] == ["/usr/bin/say", "-v", "Thomas", "-o"]
        assert kwargs["input"] == "Bonjour".encode("utf-8")
        sf.write(Path(args[4]), np.full(120, .25, dtype=np.float32), 24000)

    monkeypatch.setattr(tts_engine.subprocess, "run", say)
    audio, mime = tts_engine.TTSManager._synthesize_macos_voice("Bonjour", "fr")
    assert mime == "audio/wav" and audio.startswith(b"RIFF")


@pytest.mark.asyncio
async def test_macos_receive_opens_blackhole_input_at_pipeline_rate(monkeypatch, mac_devices):
    opened = []
    received = []

    class Stream:
        def __init__(self, *, device, channels, samplerate, callback, **kwargs):
            opened.append((device, channels, samplerate))
            self.callback = callback

        def start(self):
            # A call may contain useful audio only in its right channel.
            self.callback(np.array([[0, .4]], dtype=np.float32), 1, None, None)

        def stop(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(audio_capture.sd, "InputStream", Stream)
    monkeypatch.setattr(pipeline.VADProcessor, "process_audio", lambda self, samples: received.extend(samples))
    monkeypatch.setattr(pipeline.settings, "auto_record", False)
    monkeypatch.setattr(pipeline.settings, "asr_live_captions", False)
    monkeypatch.setattr(pipeline.settings, "speaker_diarization_enabled", False)
    listener = pipeline.AudioTranslationPipeline(pipeline.PipelineDirection.RECEIVE, device_id="system:default")
    try:
        listener.start()
        assert opened == [(2, 2, 16000)]
        assert received == pytest.approx([.2])
    finally:
        if listener.capture is not None:
            listener.capture.stop()
        if listener._worker is not None:
            listener._worker.cancel()
            await asyncio.gather(listener._worker, return_exceptions=True)


def test_macos_input_falls_back_to_native_rate_and_channels_on_9986(monkeypatch, mac_devices):
    mac_devices[2]["default_samplerate"] = 48000.0
    attempts = []
    received = []

    class FakePortAudioError(Exception):
        pass

    class FallbackInputStream:
        def __init__(self, *, device, channels, samplerate, blocksize, callback, **_kwargs):
            attempts.append((device, channels, samplerate, blocksize))
            if (channels, samplerate, blocksize) != (16, 48000, 0):
                raise FakePortAudioError("Error opening InputStream: Internal PortAudio error [PaErrorCode -9986]")
            self.callback = callback

        def start(self):
            frame = np.zeros((480, 16), dtype=np.float32)
            frame[:, 0] = 0.2
            frame[:, 1] = 0.6
            self.callback(frame, 480, None, None)

        def stop(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(audio_capture.sd, "PortAudioError", FakePortAudioError)
    monkeypatch.setattr(audio_capture.sd, "InputStream", FallbackInputStream)

    cap = audio_capture.MicrophoneCapture(device_id="BlackHole 16ch", sample_rate=16000, channels=2)
    cap.add_callback(received.append)
    cap.start()
    cap.stop()

    assert attempts == [(2, 2, 16000, 480), (2, 2, 48000, 0), (2, 16, 48000, 0)]
    assert len(received) == 1
    assert len(received[0]) == 160
    assert np.mean(received[0]) == pytest.approx(0.4)


@pytest.mark.asyncio
async def test_macos_output_falls_back_to_native_rate_and_stereo_on_9986(monkeypatch, mac_devices):
    mac_devices[3]["default_samplerate"] = 48000.0
    attempts = []
    written = []

    class FakePortAudioError(Exception):
        pass

    class FallbackOutputStream:
        active = False

        def __init__(self, *, device, channels, samplerate, **_kwargs):
            attempts.append((device, channels, samplerate))
            if (channels, samplerate) == (1, 24000):
                raise FakePortAudioError("Internal PortAudio error [PaErrorCode -9986]")

        def start(self):
            self.active = True

        def write(self, frames):
            written.append(frames.shape)

        def stop(self):
            self.active = False

        def close(self):
            pass

    monkeypatch.setattr(pipeline.settings, "tts_mute", False)
    monkeypatch.setattr(pipeline.settings, "tts_volume", 100)
    monkeypatch.setattr(audio_capture.sd, "PortAudioError", FakePortAudioError)
    monkeypatch.setattr(audio_capture.sd, "OutputStream", FallbackOutputStream)

    async def frames():
        yield np.ones(240, dtype=np.float32)

    player = audio_capture.AudioPlayback("vb-cable")
    assert await player.play_pcm_async(frames(), 24000)
    assert attempts == [(3, 1, 24000), (3, 2, 48000)]
    assert written == [(480, 2)]


@pytest.mark.asyncio
async def test_macos_play_async_falls_back_to_native_rate_and_stereo_on_9986(monkeypatch, mac_devices):
    import io
    import soundfile as sf

    mac_devices[3]["default_samplerate"] = 48000.0
    attempts = []
    written = []
    started = []

    class FakePortAudioError(Exception):
        pass

    class FallbackOutputStream:
        active = False

        def __init__(self, *, device, channels, samplerate, **_kwargs):
            attempts.append((device, channels, samplerate))
            if (channels, samplerate) == (1, 24000):
                raise FakePortAudioError("Internal PortAudio error [PaErrorCode -9986]")

        def start(self):
            self.active = True

        def write(self, frames):
            written.append(frames.shape)

        def stop(self):
            self.active = False

        def close(self):
            pass

    wav_buf = io.BytesIO()
    sf.write(wav_buf, np.ones(240, dtype=np.float32), 24000, format="WAV")

    monkeypatch.setattr(pipeline.settings, "tts_mute", False)
    monkeypatch.setattr(pipeline.settings, "tts_volume", 100)
    monkeypatch.setattr(audio_capture.sd, "PortAudioError", FakePortAudioError)
    monkeypatch.setattr(audio_capture.sd, "OutputStream", FallbackOutputStream)

    player = audio_capture.AudioPlayback("vb-cable")
    player.on_started = lambda: started.append(True)
    assert await player.play_async(wav_buf.getvalue())
    assert attempts == [(3, 1, 24000), (3, 2, 48000)]
    assert sum(rows for rows, _cols in written) == 480
    assert all(cols == 2 for _rows, cols in written)
    assert started == [True]

