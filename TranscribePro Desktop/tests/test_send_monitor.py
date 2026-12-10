"""Tests for SEND local headset monitoring and completion chime options."""

import asyncio
import io
import time

import numpy as np
import pytest
import soundfile as sf

from config import Settings, settings
from core import audio_capture, send_monitor


def _wav_bytes(samples=320, rate=16000):
    buf = io.BytesIO()
    sf.write(buf, np.full(samples, 0.4, dtype=np.float32), rate, format="WAV")
    return buf.getvalue()


def test_settings_send_monitor_mode_normalization_and_chime_shape():
    assert Settings().send_monitor_mode == "off"
    assert Settings(send_monitor_mode="CHIME").send_monitor_mode == "chime"
    assert Settings(send_monitor_mode="Monitor").send_monitor_mode == "monitor"
    assert Settings(send_monitor_mode="invalid").send_monitor_mode == "off"

    chime = send_monitor.build_completion_chime_pcm(24000)
    assert chime.ndim == 2 and chime.shape[1] == 1
    assert 2000 <= chime.shape[0] <= 2400
    assert float(np.max(np.abs(chime))) <= 0.25
    assert float(np.abs(chime[0, 0])) == pytest.approx(0.0, abs=1e-4)
    assert float(np.abs(chime[-1, 0])) <= 0.01


def test_resolve_local_monitor_device_rejects_virtual_cables(monkeypatch):
    devices = [
        {"name": "CABLE Input (VB-Audio Virtual Cable)", "max_output_channels": 2, "hostapi": 0},
        {"name": "Realtek Headphones", "max_output_channels": 2, "hostapi": 0},
    ]
    fake_sd = type(
        "FakeSd",
        (),
        {
            "query_devices": staticmethod(lambda dev=None, _kind=None: devices[0 if dev is None else int(dev)]),
            "query_hostapis": staticmethod(lambda _idx=0: {"name": "MME"}),
        },
    )()

    # Default output resolving to VB-CABLE must be rejected so we never double-play into the call.
    assert send_monitor.resolve_local_monitor_device(fake_sd, False, "system") is None

    resolved = send_monitor.resolve_local_monitor_device(fake_sd, False, "1")
    assert resolved == (1, None)


def _install_fake_audio(monkeypatch, recorded_streams):
    class FakeOutputStream:
        active = False

        def __init__(self, *, samplerate, channels, device, **_kw):
            self.samplerate = samplerate
            self.channels = channels
            self.device = device
            self.frames = []
            recorded_streams.append(self)

        def start(self):
            self.active = True

        def write(self, frames):
            self.frames.append(np.array(frames, copy=True))

        def stop(self):
            self.active = False

        def abort(self):
            self.active = False

        def close(self):
            pass

    devices = [
        {"name": "CABLE Input (VB-Audio Virtual Cable)", "max_output_channels": 2, "hostapi": 0},
        {"name": "USB Headset", "max_output_channels": 2, "hostapi": 0},
    ]
    monkeypatch.setattr(audio_capture, "MAC_AUDIO", False)
    monkeypatch.setattr(audio_capture.sd, "OutputStream", FakeOutputStream)
    monkeypatch.setattr(audio_capture.sd, "query_devices", lambda dev=None, _kind=None: devices if dev is None and _kind is None else devices[0 if dev is None else int(dev)])
    monkeypatch.setattr(audio_capture.sd, "query_hostapis", lambda idx=None: [{"name": "MME"}] if idx is None else {"name": "MME"})
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)
    monkeypatch.setattr(settings, "receive_tts_output_device", "1")


def _wait_until(predicate, timeout=1.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.01)
    return predicate()


@pytest.mark.asyncio
async def test_play_pcm_routes_monitor_chime_or_off_only_when_using_virtual_cable(monkeypatch):
    recorded = []
    _install_fake_audio(monkeypatch, recorded)

    async def one_chunk():
        yield np.full(240, 0.5, dtype=np.float32)

    # Mode "monitor": side stream plays on headset (device 1) at attenuated volume alongside VB-CABLE (device 0).
    recorded.clear()
    monkeypatch.setattr(settings, "send_monitor_mode", "monitor")
    pb_mon = audio_capture.AudioPlayback("vb-cable", role="send")
    assert await pb_mon.play_pcm_async(one_chunk(), 24000) is True
    assert _wait_until(lambda: len(recorded) == 2 and sum(len(f) for f in recorded[1].frames) == 240)
    assert recorded[0].device == 0
    assert recorded[1].device == 1
    assert float(np.max(np.abs(recorded[1].frames[0]))) == pytest.approx(0.5 * send_monitor.MONITOR_GAIN_FACTOR, rel=1e-2)

    # Mode "chime": plays main VB-CABLE stream + 90 ms end chime on device 1 cleanly.
    recorded.clear()
    monkeypatch.setattr(settings, "send_monitor_mode", "chime")
    assert await pb_mon.play_pcm_async(one_chunk(), 24000) is True
    assert _wait_until(lambda: len(recorded) == 2 and sum(len(f) for f in recorded[1].frames) > 1000)
    assert recorded[1].device == 1

    # Mode "off" or aborted turn: never opens secondary headset stream.
    recorded.clear()
    monkeypatch.setattr(settings, "send_monitor_mode", "off")
    assert await pb_mon.play_pcm_async(one_chunk(), 24000) is True
    time.sleep(0.04)
    assert len(recorded) == 1

    # When SEND plays to physical speaker (uses_virtual_cable=False), do not double-monitor.
    recorded.clear()
    monkeypatch.setattr(settings, "send_monitor_mode", "monitor")
    pb_spk = audio_capture.AudioPlayback("1", role="send")
    assert await pb_spk.play_pcm_async(one_chunk(), 24000) is True
    time.sleep(0.04)
    assert len(recorded) == 1


def test_classic_buffered_play_honors_monitor_and_chime_modes(monkeypatch):
    recorded = []
    played_main_devices = []
    _install_fake_audio(monkeypatch, recorded)

    class _DoneStream:
        active = False

        def abort(self):
            pass

        def close(self):
            pass

    monkeypatch.setattr(audio_capture.sd, "play", lambda *a, **kw: played_main_devices.append(kw.get("device")))
    monkeypatch.setattr(audio_capture.sd, "get_stream", lambda: _DoneStream())
    monkeypatch.setattr(audio_capture.sd, "wait", lambda: None)

    pb = audio_capture.AudioPlayback("vb-cable", role="send")
    monkeypatch.setattr(settings, "send_monitor_mode", "monitor")
    assert pb._play(_wav_bytes(320, 16000)) is True
    assert played_main_devices == [0]
    assert _wait_until(lambda: len(recorded) == 1 and getattr(recorded[0], "device", None) == 1 and sum(len(f) for f in recorded[0].frames) == 320)

    recorded.clear()
    played_main_devices.clear()
    monkeypatch.setattr(settings, "send_monitor_mode", "chime")
    assert pb._play(_wav_bytes(320, 16000)) is True
    assert played_main_devices == [0]
    assert _wait_until(lambda: len(recorded) == 1 and getattr(recorded[0], "device", None) == 1 and sum(len(f) for f in recorded[0].frames) > 1000)


@pytest.mark.asyncio
async def test_virtual_cable_send_monitor_keeps_mic_full_duplex_to_avoid_mid_sentence_cutoff(monkeypatch):
    recorded = []
    _install_fake_audio(monkeypatch, recorded)

    pb = audio_capture.AudioPlayback("vb-cable", role="send")

    async def one_chunk():
        yield np.full(240, 0.5, dtype=np.float32)

    for mode in ("off", "chime", "monitor"):
        monkeypatch.setattr(settings, "send_monitor_mode", mode)
        assert await pb.play_pcm_async(one_chunk(), 24000) is True
        assert pb.blocks_microphone() is False


def test_strip_self_monitor_echo_tail_removes_leaked_french_suffix_without_touching_chinese(monkeypatch):
    monkeypatch.setattr(settings, "send_monitor_mode", "monitor")

    assert send_monitor.clean_send_monitor_source_text(
        "那就好吧, Alors d'accord.",
        "Alors d'accord,",
        None,
    ) == "那就好吧"

    assert send_monitor.clean_send_monitor_source_text(
        "就是我现在说话的话，它不会再串了吧。 Maintenant, ça ne devrait plus se mélanger, n'est-ce pas ?",
        "C'est juste que quand je parle maintenant, ça ne devrait plus se mélanger, n'est-ce pas ?",
        None,
    ) == "就是我现在说话的话，它不会再串了吧。"

    assert send_monitor.clean_send_monitor_source_text(
        "他也会出现在这个字幕里面是什么原因? va aussi apparaître dans les sous-titres. Pourquoi ?",
        "J'ai découvert qu'à cet endroit, ça va aussi apparaître dans les sous-titres, pourquoi ?",
        None,
    ) == "他也会出现在这个字幕里面是什么原因?"

    # Exact user regressions: no-space CJK->Latin join and trailing ASR noise words after matched echo.
    assert send_monitor.clean_send_monitor_source_text(
        "取其弃其ce qui est bon et en rejetant ce qui est mauvais,",
        "En prenant ce qui est bon et en rejetant ce qui est mauvais",
        None,
    ) == "取其弃其"
    assert send_monitor.clean_send_monitor_source_text(
        "他们现在错乱了呢,我现在说的是中文呢。 Je parle chinois là. Ah OK,",
        "Ils sont confus en ce moment, je parle chinois là.",
        None,
    ) == "他们现在错乱了呢,我现在说的是中文呢。"

    # Clean user Chinese, short proper nouns glued to Chinese, or typed input must never be stripped.
    assert send_monitor.clean_send_monitor_source_text(
        "我每天用Google Chrome",
        "J'utilise Google Chrome tous les jours.",
        None,
    ) == "我每天用Google Chrome"
    assert send_monitor.clean_send_monitor_source_text(
        "我每天用 Google Chrome",
        "J'utilise Google Chrome tous les jours.",
        None,
    ) == "我每天用 Google Chrome"
    assert send_monitor.clean_send_monitor_source_text(
        "一周可以来七次的巴士都有。",
        "Il y a des bus sept fois par semaine.",
        None,
    ) == "一周可以来七次的巴士都有。"
    # Typed input remains untouched regardless of monitor mode.
    assert send_monitor.clean_send_monitor_source_text(
        "那就好吧, Alors d'accord.",
        "Alors d'accord,",
        "typed",
    ) == "那就好吧, Alors d'accord."

    # Embedded mid-sentence translated bleed is also stripped even when send_monitor_mode is 'off'.
    monkeypatch.setattr(settings, "send_monitor_mode", "off")
    assert send_monitor.clean_send_monitor_source_text(
        "我跟他说话他会跑到左边去吗?  Est-ce qu'il va aller à gauche ?那行了呗。啊，我知道了，之前好像是因为我开了那个麦克风，所以导致了这个问题。",
        "Quand je lui parle, est-ce qu'il va aller à gauche ? Alors c'est bon. Ah, je sais, avant, il me semble que c'était parce que j'avais activé le micro, ce qui a causé ce problème.",
        None,
    ) == "我跟他说话他会跑到左边去吗?那行了呗。啊，我知道了，之前好像是因为我开了那个麦克风，所以导致了这个问题。"
    assert send_monitor.clean_send_monitor_source_text(
        "我刚才用 Microsoft Teams 开会了",
        "Je viens de faire une réunion sur Microsoft Teams.",
        None,
    ) == "我刚才用 Microsoft Teams 开会了"
    assert send_monitor.clean_send_monitor_source_text(
        "那就好吧, Alors d'accord.",
        "Alors d'accord,",
        "typed",
    ) == "那就好吧, Alors d'accord."
