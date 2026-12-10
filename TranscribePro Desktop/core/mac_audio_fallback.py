"""macOS CoreAudio fallback helpers for handling PortAudio -9986 rate/channel mismatches."""

from typing import Callable, Optional, Tuple

import numpy as np


def resample_mono_float32(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    """Linearly resample a mono float32 chunk when opened at the native device rate."""
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if arr.size == 0 or src_rate <= 0 or dst_rate <= 0 or src_rate == dst_rate:
        return arr
    out_len = max(1, int(round(arr.size * (dst_rate / src_rate))))
    src_positions = np.linspace(0.0, arr.size - 1, num=arr.size, dtype=np.float64)
    dst_positions = np.linspace(0.0, arr.size - 1, num=out_len, dtype=np.float64)
    return np.interp(dst_positions, src_positions, arr).astype(np.float32)


def mix_input_to_mono(indata: np.ndarray, mix_channels: int = 2) -> np.ndarray:
    """Downmix input frames without diluting stereo audio across 16 BlackHole channels."""
    if indata.ndim == 1:
        return np.asarray(indata, dtype=np.float32).copy()
    usable_ch = max(1, min(mix_channels, indata.shape[1]))
    if usable_ch == 1:
        return np.asarray(indata[:, 0], dtype=np.float32).copy()
    return np.mean(indata[:, :usable_ch], axis=1, dtype=np.float32)


def _safe_device_info(sd_mod, dev_idx: Optional[int], kind: str) -> dict:
    try:
        info = sd_mod.query_devices(dev_idx, kind)
        return info if isinstance(info, dict) else {}
    except Exception:
        return {}


def open_mac_input_stream(
    sd_mod,
    dev_idx: Optional[int],
    target_rate: int,
    requested_channels: int,
    on_mono_chunk: Callable[[np.ndarray], None],
):
    """Open a CoreAudio InputStream, falling back to native sample rate/channels on PortAudio error."""
    active_rate = target_rate
    active_mix_ch = max(1, requested_channels)

    def _callback(indata, _frames, _time, _status):
        mono = mix_input_to_mono(indata, mix_channels=active_mix_ch)
        if active_rate != target_rate:
            mono = resample_mono_float32(mono, active_rate, target_rate)
        on_mono_chunk(mono)

    try:
        stream = sd_mod.InputStream(
            device=dev_idx,
            channels=requested_channels,
            samplerate=target_rate,
            blocksize=480,
            dtype=np.float32,
            callback=_callback,
            extra_settings=sd_mod.CoreAudioSettings(),
        )
        return stream
    except sd_mod.PortAudioError as primary_exc:
        dev_info = _safe_device_info(sd_mod, dev_idx, "input")
        native_rate = int(round(float(dev_info.get("default_samplerate") or 48000)))
        max_ch = max(1, int(dev_info.get("max_input_channels") or requested_channels))
        candidates = []
        for cand in (
            (min(requested_channels, max_ch), native_rate, 0),
            (max_ch, native_rate, 0),
            (min(requested_channels, max_ch), target_rate, 0),
        ):
            if cand not in candidates:
                candidates.append(cand)
        for cand_ch, cand_rate, cand_block in candidates:
            active_rate = cand_rate
            active_mix_ch = min(2, cand_ch) if requested_channels > 1 else 1
            try:
                return sd_mod.InputStream(
                    device=dev_idx,
                    channels=cand_ch,
                    samplerate=cand_rate,
                    blocksize=cand_block,
                    dtype=np.float32,
                    callback=_callback,
                    extra_settings=sd_mod.CoreAudioSettings(),
                )
            except sd_mod.PortAudioError:
                continue
        raise RuntimeError(
            f"{primary_exc}. Check macOS System Settings → Privacy & Security → Microphone and ensure BlackHole is installed."
        ) from primary_exc


def open_mac_output_stream(
    sd_mod,
    device: Optional[int],
    info: Optional[dict],
    target_rate: int,
    extra,
) -> Tuple[object, int, int]:
    """Open a CoreAudio OutputStream, falling back to native sample rate and stereo channels."""
    try:
        stream = sd_mod.OutputStream(
            samplerate=target_rate,
            channels=1,
            dtype="float32",
            device=device,
            extra_settings=extra,
        )
        return stream, target_rate, 1
    except sd_mod.PortAudioError:
        dev_info = info if isinstance(info, dict) else _safe_device_info(sd_mod, device, "output")
        native_rate = int(round(float(dev_info.get("default_samplerate") or 48000)))
        out_ch = min(2, max(1, int(dev_info.get("max_output_channels") or 2)))
        stream = sd_mod.OutputStream(
            samplerate=native_rate,
            channels=out_ch,
            blocksize=0,
            dtype="float32",
            device=device,
            extra_settings=extra,
        )
        return stream, native_rate, out_ch


def play_mac_audio_buffer(
    sd_mod,
    samples: np.ndarray,
    sample_rate: int,
    device: Optional[int],
    extra,
    aborted_event,
    notify_started: Optional[Callable[[], None]] = None,
) -> bool:
    """Play an in-memory buffer via CoreAudio OutputStream with native-rate fallback."""
    mono = mix_input_to_mono(samples, mix_channels=2) if samples.ndim > 1 else np.asarray(samples, dtype=np.float32).reshape(-1)
    if mono.size == 0:
        return True
    stream, out_rate, out_ch = open_mac_output_stream(sd_mod, device, None, sample_rate, extra)
    if out_rate != sample_rate:
        mono = resample_mono_float32(mono, sample_rate, out_rate)
    frame_block = np.repeat(mono.reshape(-1, 1), out_ch, axis=1) if out_ch > 1 else mono.reshape(-1, 1)
    chunk_frames = max(1, out_rate // 20)
    try:
        stream.start()
        for offset in range(0, len(frame_block), chunk_frames):
            if aborted_event.is_set():
                return False
            stream.write(frame_block[offset:offset + chunk_frames])
            if notify_started:
                notify_started()
                notify_started = None
        if aborted_event.is_set():
            return False
        stream.stop()
        return True
    finally:
        try:
            if stream.active:
                stream.abort()
        finally:
            stream.close()

