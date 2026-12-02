import asyncio
import io
from types import SimpleNamespace

import numpy as np
import pytest
import soundfile as sf

from core.audio_capture import AudioPlayback


def wav(channels=1):
    samples = np.full((1600, channels), 0.2, dtype=np.float32)
    buffer = io.BytesIO()
    sf.write(buffer, samples, 16000, format="WAV", subtype="FLOAT")
    return buffer.getvalue()


def test_auto_output_prefers_wasapi_cable_without_blocking_mic(monkeypatch):
    import sounddevice as sd
    from core.errors import AudioDeviceError

    cable = "CABLE Input (VB-Audio Virtual Cable)"
    devices = [
        {"name": "Speakers", "hostapi": 0, "max_output_channels": 2},
        {"name": cable, "hostapi": 0, "max_output_channels": 2},
        {"name": cable, "hostapi": 1, "max_output_channels": 2},
    ]
    monkeypatch.setattr(sd, "query_hostapis", lambda: [{"name": "MME"}, {"name": "Windows WASAPI"}])
    monkeypatch.setattr(sd, "query_devices", lambda *args: devices if not args else devices[0])

    auto = AudioPlayback("default")
    assert auto.check_device() == (2, devices[2])
    assert auto.device_id == "vb-cable"
    auto._echo_until = float("inf")
    assert not auto.blocks_microphone()

    speakers = AudioPlayback("system")
    assert speakers.check_device() == (None, devices[0])
    speakers._echo_until = float("inf")
    assert speakers.blocks_microphone()

    devices[:] = devices[:1]
    with pytest.raises(AudioDeviceError, match="VB-CABLE"):
        auto.check_device()


@pytest.mark.asyncio
@pytest.mark.parametrize("streaming", [False, True])
async def test_virtual_only_does_not_open_speakers_after_disconnect(monkeypatch, streaming):
    import sounddevice as sd
    from config import settings
    from core.errors import VirtualCableUnavailable

    speakers = {"name": "Speakers", "hostapi": 0, "max_output_channels": 2}
    cable = {"name": "CABLE Input (VB-Audio Virtual Cable)", "hostapi": 0, "max_output_channels": 2}
    devices = [speakers]
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(sd, "query_devices", lambda *args: pytest.fail("Default speaker queried") if args else devices)
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "MME"} if args else [{"name": "MME"}])
    output = AudioPlayback("vb-cable")
    with pytest.raises(VirtualCableUnavailable):
        output.check_device()
    devices.append(cable)
    assert output.check_device() == (1, cable)
    attempted_outputs = []

    def disconnect(*args, device, **kwargs):
        attempted_outputs.append(device)
        raise sd.PortAudioError("Device removed while opening stream")

    monkeypatch.setattr(sd, "play", disconnect)
    monkeypatch.setattr(sd, "OutputStream", disconnect)

    async def frames():
        yield np.ones(2880, dtype=np.float32)

    with pytest.raises(VirtualCableUnavailable):
        if streaming:
            await output.play_pcm_async(frames(), 24000)
        else:
            await output.play_async(wav())
    assert attempted_outputs == [1]
    devices.pop()
    with pytest.raises(VirtualCableUnavailable):
        output.check_device()
    devices.append(cable)
    assert output.check_device() == (1, cable)


@pytest.mark.parametrize("channels", [1, 2])
def test_playback_enables_wasapi_conversion_and_applies_volume(monkeypatch, channels):
    import sounddevice as sd
    from config import settings
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 50)
    monkeypatch.setattr(sd, "query_devices", lambda *args: {"hostapi": 2})
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "Windows WASAPI"})
    conversion = object()
    monkeypatch.setattr(sd, "WasapiSettings", lambda **kwargs: conversion if kwargs == {"auto_convert": True} else None)
    played = []
    monkeypatch.setattr(sd, "play", lambda data, rate, **kwargs: played.append((data, rate, kwargs)))
    monkeypatch.setattr(sd, "get_stream", lambda: SimpleNamespace(active=False))
    monkeypatch.setattr(sd, "wait", lambda: None)
    AudioPlayback("18")._play(wav(channels))
    samples, rate, options = played[0]
    assert rate == 16000 and len(samples) == 1600
    assert samples.dtype == np.float32 and np.allclose(samples, 0.1)
    assert options["device"] == 18 and options["extra_settings"] is conversion
    if channels == 2:
        assert samples.shape == (1600, 2)


@pytest.mark.parametrize("muted,volume", [(True, 100), (False, 0)])
def test_muted_output_never_opens_audio_device(monkeypatch, muted, volume):
    import sounddevice as sd
    from config import settings
    monkeypatch.setattr(settings, "tts_mute", muted)
    monkeypatch.setattr(settings, "tts_volume", volume)
    monkeypatch.setattr(sd, "play", lambda *args, **kwargs: pytest.fail("Muted audio was played"))
    AudioPlayback("18")._play(wav())


def test_other_audio_backends_keep_original_settings(monkeypatch):
    import sounddevice as sd
    from config import settings
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(sd, "query_devices", lambda *args: {"hostapi": 0})
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "MME"})
    played = []
    monkeypatch.setattr(sd, "play", lambda data, rate, **kwargs: played.append(rate))
    monkeypatch.setattr(sd, "get_stream", lambda: SimpleNamespace(active=False))
    monkeypatch.setattr(sd, "wait", lambda: None)
    AudioPlayback("6")._play(wav())
    assert played == [16000]


def test_cancelled_playback_stops_active_stream(monkeypatch):
    import sounddevice as sd
    from config import settings

    playback = AudioPlayback("6")
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(sd, "query_devices", lambda *args: {"hostapi": 0})
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "MME"})
    monkeypatch.setattr(sd, "play", lambda *args, **kwargs: playback.abort())
    stopped = []
    stream = SimpleNamespace(
        active=True, abort=lambda: stopped.append("abort"), close=lambda: stopped.append("close"),
    )
    monkeypatch.setattr(sd, "get_stream", lambda: stream)
    monkeypatch.setattr(sd, "wait", lambda: pytest.fail("Cancelled playback should not wait"))

    assert playback._play(wav()) is False
    assert stopped == ["abort", "close"]


def test_windows_playback_releases_com_after_device_error(monkeypatch):
    import os
    if os.name != "nt":
        pytest.skip("Windows playback worker")
    import pythoncom
    import sounddevice as sd
    from config import settings
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    calls = []
    monkeypatch.setattr(pythoncom, "CoInitialize", lambda: calls.append("init"))
    monkeypatch.setattr(pythoncom, "CoUninitialize", lambda: calls.append("uninit"))
    monkeypatch.setattr(sd, "query_devices", lambda *args: {"hostapi": 0})
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "MME"})
    def fail(*args, **kwargs):
        raise sd.PortAudioError("device disconnected")
    monkeypatch.setattr(sd, "play", fail)
    with pytest.raises(sd.PortAudioError):
        AudioPlayback("6")._play(wav())
    assert calls == ["init", "uninit"]


@pytest.mark.asyncio
@pytest.mark.parametrize("interrupt", [False, True])
async def test_pcm_playback_starts_before_synthesis_finishes(monkeypatch, interrupt):
    import sounddevice as sd
    from config import settings
    from core.tts_engine import TTSUnavailable

    loop = asyncio.get_running_loop()
    first_write = asyncio.Event()
    calls = []
    output = AudioPlayback("6")

    async def frames():
        yield np.ones(2880, dtype=np.float32)
        await first_write.wait()
        if interrupt:
            raise TTSUnavailable("network disconnected")
        yield np.ones(2880, dtype=np.float32)

    class Output:
        active = False

        def start(self):
            self.active = True

        def write(self, samples):
            assert output.blocks_microphone()
            assert samples.shape == (2880, 1)
            assert np.all(samples == 0.5)
            calls.append("write")
            loop.call_soon_threadsafe(first_write.set)

        def stop(self):
            self.active = False
            calls.append("stop")

        def abort(self):
            self.active = False
            calls.append("abort")

        def close(self):
            calls.append("close")

    def open_output(**opts):
        assert opts["device"] == 6 and opts["samplerate"] == 24000
        return Output()

    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 50)
    monkeypatch.setattr(sd, "query_devices", lambda *args: {"hostapi": 0})
    monkeypatch.setattr(sd, "query_hostapis", lambda *args: {"name": "MME"})
    monkeypatch.setattr(sd, "OutputStream", open_output)
    playback = output.play_pcm_async(frames(), 24000)
    if interrupt:
        with pytest.raises(RuntimeError, match="Speech streaming interrupted") as failure:
            await asyncio.wait_for(playback, 3)
        assert not isinstance(failure.value, TTSUnavailable)
        assert calls == ["write", "abort", "close"]
    else:
        assert await asyncio.wait_for(playback, 3)
        assert calls == ["write", "write", "stop", "close"]
    assert output.blocks_microphone()
    await asyncio.sleep(output.ECHO_TAIL_SECONDS)
    assert not output.blocks_microphone()
