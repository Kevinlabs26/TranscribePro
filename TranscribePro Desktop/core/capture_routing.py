"""Receive and send capture routing helpers with loopback isolation and fallback."""

import os

from loguru import logger


def should_use_self_excluded_loopback(
    device_id,
    process_id,
    *,
    mac_audio: bool,
    process_cls,
    system_cls,
    real_process_cls,
    real_system_cls,
    receive_tts_enabled: bool = False,
) -> bool:
    """Keep default system audio on endpoint WASAPI loopback so VoIP communication streams are never silent."""
    # Windows VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK (excludetree) silently drops
    # AudioCategory_Communications streams used by WhatsApp Desktop and Microsoft Teams calls.
    # SystemAudioCapture captures all VoIP apps reliably, while should_duck_pipeline_capture()
    # and echo_guard prevent self-loopback when RECEIVE TTS playback is active.
    del (
        device_id,
        process_id,
        mac_audio,
        process_cls,
        system_cls,
        real_process_cls,
        real_system_cls,
        receive_tts_enabled,
    )
    return False


def create_receive_capture(
    device_id,
    process_id,
    sample_rate: int,
    *,
    mic_cls,
    process_cls,
    system_cls,
    mac_audio: bool,
    mac_receive_device: str,
    default_monitor_device: str,
    real_process_cls,
    real_system_cls,
    receive_tts_enabled: bool = False,
):
    """Build RECEIVE capture; default Windows audio uses endpoint loopback unless RECEIVE TTS needs excludetree."""
    if mac_audio and not (device_id or "").startswith("mic:"):
        return mic_cls(device_id=mac_receive_device, sample_rate=sample_rate, channels=2)
    if process_id:
        return process_cls(process_id, sample_rate=sample_rate)
    if (device_id or "").startswith("mic:"):
        return mic_cls(device_id=device_id.removeprefix("mic:") or None, sample_rate=sample_rate)
    if should_use_self_excluded_loopback(
        device_id,
        process_id,
        mac_audio=mac_audio,
        process_cls=process_cls,
        system_cls=system_cls,
        real_process_cls=real_process_cls,
        real_system_cls=real_system_cls,
        receive_tts_enabled=receive_tts_enabled,
    ):
        return process_cls(os.getpid(), sample_rate=sample_rate, mode="excludetree")
    capture = system_cls(device_name=device_id or default_monitor_device, sample_rate=sample_rate)
    if system_cls is real_system_cls:
        from core.loopback_aec import get_receive_playback_canceller

        capture.playback_canceller = get_receive_playback_canceller()
    return capture


def create_send_capture(device_id, sample_rate: int, *, mic_cls, process_cls, mac_audio: bool):
    """Open only the chosen SEND source. An unavailable app never falls back to the microphone."""
    from core.audio_capture import MAC_RECEIVE_DEVICE
    from core.errors import AudioDeviceError

    if device_id is not None and not isinstance(device_id, str):
        raise AudioDeviceError("Select an available microphone or playback app.")
    device_id = device_id or "mic:default"
    if device_id.startswith("app:"):
        import psutil

        pid_text = device_id.removeprefix("app:")
        if os.name != "nt" or mac_audio or not pid_text.isdecimal() or len(pid_text) > 10:
            raise AudioDeviceError("Select an available playback app.")
        pid = int(pid_text)
        if not 0 < pid < 2**32 or not psutil.pid_exists(pid):
            raise AudioDeviceError("The selected playback app is unavailable. Select it again.")
        if pid == os.getpid() or any(parent.pid == pid for parent in psutil.Process().parents()):
            raise AudioDeviceError("Select the source app instead of TranscribePro.")
        return process_cls(pid, sample_rate=sample_rate)
    if mac_audio and device_id == "system:default":
        return mic_cls(device_id=MAC_RECEIVE_DEVICE, sample_rate=sample_rate, channels=2)
    if device_id.startswith("system:"):
        raise AudioDeviceError("Select an available playback app.")
    capture = mic_cls(device_id=device_id.removeprefix("mic:") or None, sample_rate=sample_rate)
    capture.filter_system_playback = True
    return capture


def start_capture_with_fallback(capture, fallback_factory):
    """Start capture stream, falling back to full system loopback if excludetree fails."""
    try:
        capture.start()
        return capture
    except Exception as exc:
        if getattr(capture, "mode", None) != "excludetree":
            raise
        logger.warning("Self-excluded loopback failed to start ({}); falling back to system loopback.", exc)
        fallback = fallback_factory()
        for callback in getattr(capture, "_callbacks", ()):
            fallback.add_callback(callback)
        fallback.start()
        return fallback
