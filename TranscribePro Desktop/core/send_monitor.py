"""Non-blocking local headset monitoring and end-of-utterance chime for SEND speech."""

from collections import Counter
from contextlib import suppress
import queue
import re
import threading
from typing import Optional

import numpy as np

from config import settings
from core.echo_guard import _fold_and_clean
from core.receive_playback import (
    is_virtual_cable_output_name,
    play_output_stream_buffer,
    resolve_receive_output_device,
)

SEND_MONITOR_MODES = ("off", "chime", "monitor")
MONITOR_GAIN_FACTOR = 0.28
CHIME_SAMPLE_RATE = 24000
_CHIME_LOCK = threading.Lock()
_SPLIT_BOUNDARY_RE = re.compile(
    r"(?P<punct>(?<=[.?!。？！,，;；])\s*)|(?P<cjk_latin>(?<=[\u3400-\u9fff])\s*(?=[A-Za-zÀ-ÿ]))"
)
_CJK_CHAR_RE = re.compile(r"[\u3400-\u9fff]")
_EMBEDDED_LATIN_SPAN_RE = re.compile(
    r"[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9'’\- ,;:.?!]{0,400}[A-Za-zÀ-ÿ0-9.?!,;]"
)


def build_completion_chime_pcm(sample_rate: int = CHIME_SAMPLE_RATE) -> np.ndarray:
    """Generate a soft ~90 ms two-harmonic chime signaling that SEND playback finished."""
    frame_count = max(1, int(sample_rate * 0.09))
    time_axis = np.arange(frame_count, dtype=np.float32) / float(sample_rate)
    tone = 0.72 * np.sin(2.0 * np.pi * 880.0 * time_axis) + 0.28 * np.sin(2.0 * np.pi * 1320.0 * time_axis)
    fade_in = np.minimum(1.0, time_axis / 0.008)
    fade_out = np.exp(-time_axis / 0.028)
    edge_tail = np.linspace(1.0, 0.0, max(1, frame_count // 6), dtype=np.float32)
    envelope = fade_in * fade_out
    envelope[-len(edge_tail):] *= edge_tail
    chime = (tone * envelope * 0.2).astype(np.float32)
    return chime.reshape(-1, 1)


def resolve_local_monitor_device(sd_mod, mac_audio: bool, preferred_device_id: Optional[str]):
    """Resolve physical headphone/speaker endpoint, returning None if invalid or a virtual cable."""
    try:
        device_idx, info = resolve_receive_output_device(sd_mod, preferred_device_id or "system", mac_audio)
        endpoint_name = str((info or {}).get("name", ""))
        if is_virtual_cable_output_name(endpoint_name, mac_audio):
            return None
        if mac_audio:
            extra = sd_mod.CoreAudioSettings() if hasattr(sd_mod, "CoreAudioSettings") else None
        else:
            host_info = sd_mod.query_hostapis((info or {}).get("hostapi", 0))
            host_name = host_info.get("name") if isinstance(host_info, dict) else ""
            extra = sd_mod.WasapiSettings(auto_convert=True) if host_name == "Windows WASAPI" else None
        return device_idx, extra
    except Exception:
        return None


class LocalMonitorSink:
    """Asynchronous side-channel monitor stream that never blocks primary call playback."""

    def __init__(self, sd_mod, sample_rate: int, channels: int, device_idx: Optional[int], extra):
        self._sd = sd_mod
        self._sample_rate = int(sample_rate)
        self._channels = max(1, int(channels))
        self._device_idx = device_idx
        self._extra = extra
        self._frames: queue.Queue = queue.Queue(maxsize=64)
        self._aborted = threading.Event()
        self._thread = threading.Thread(target=self._worker, daemon=True)
        self._thread.start()

    def push(self, frame_block: np.ndarray) -> None:
        """Mirror a copy of outgoing PCM frames to local headphones without blocking."""
        if self._aborted.is_set():
            return
        scaled = (np.asarray(frame_block, dtype=np.float32) * MONITOR_GAIN_FACTOR).copy()
        with suppress(queue.Full):
            self._frames.put_nowait(scaled)

    def close(self, abort: bool = False) -> None:
        """Stop or drain the side-channel monitor stream safely."""
        if abort:
            self._aborted.set()
            while True:
                try:
                    self._frames.get_nowait()
                except queue.Empty:
                    break
        with suppress(queue.Full):
            self._frames.put_nowait(None)

    def _worker(self) -> None:
        stream = None
        try:
            stream = self._sd.OutputStream(
                samplerate=self._sample_rate,
                channels=self._channels,
                dtype="float32",
                device=self._device_idx,
                extra_settings=self._extra,
            )
            stream.start()
            while not self._aborted.is_set():
                block = self._frames.get()
                if block is None or self._aborted.is_set():
                    break
                stream.write(block)
            if not self._aborted.is_set():
                stream.stop()
        except Exception:
            pass
        finally:
            if stream is not None:
                with suppress(Exception):
                    if getattr(stream, "active", False):
                        stream.abort()
                with suppress(Exception):
                    stream.close()


def _selected_device_id() -> str:
    return str(getattr(settings, "receive_tts_output_device", "system") or "system")


def maybe_open_send_monitor(sd_mod, sample_rate: int, channels: int, mac_audio: bool) -> Optional[LocalMonitorSink]:
    """Open a non-blocking local headset monitor when send_monitor_mode is 'monitor'."""
    if getattr(settings, "send_monitor_mode", "off") != "monitor":
        return None
    resolved = resolve_local_monitor_device(sd_mod, mac_audio, _selected_device_id())
    if resolved is None:
        return None
    device_idx, extra = resolved
    try:
        return LocalMonitorSink(sd_mod, sample_rate, channels, device_idx, extra)
    except Exception:
        return None


def play_send_monitor_buffer_async(
    sd_mod, samples: np.ndarray, sample_rate: int, mac_audio: bool, aborted_event,
) -> None:
    """Play a buffered SEND utterance to local headphones concurrently when monitor mode is on."""
    if getattr(settings, "send_monitor_mode", "off") != "monitor":
        return
    resolved = resolve_local_monitor_device(sd_mod, mac_audio, _selected_device_id())
    if resolved is None:
        return
    device_idx, extra = resolved
    scaled = (np.asarray(samples, dtype=np.float32) * MONITOR_GAIN_FACTOR).copy()

    def _run() -> None:
        with suppress(Exception):
            play_output_stream_buffer(sd_mod, scaled, sample_rate, device_idx, extra, aborted_event)

    threading.Thread(target=_run, daemon=True).start()


def _has_contiguous_echo_phrase(tokens: list[str], tgt_norm: str) -> bool:
    """Return True when any 3-word span matches a contiguous chunk of the translated turn."""
    for idx in range(len(tokens) - 2):
        phrase = " ".join(tokens[idx : idx + 3])
        if len(phrase) >= 10 and phrase in tgt_norm:
            return True
    return False


def _is_translated_echo_suffix(
    suffix_norm: str,
    tokens: list[str],
    tgt_norm: str,
    tgt_counter: Counter,
    *,
    direct_cjk_join: bool,
) -> bool:
    """Detect whether a trailing non-CJK suffix came from headset monitor bleed."""
    if direct_cjk_join:
        # Guard short 1-2 word brand names glued directly onto Chinese speech.
        if len(tokens) < 3 or len(suffix_norm) < 12:
            return False
    elif not ((len(suffix_norm) >= 8 and len(tokens) >= 2) or (len(suffix_norm) >= 6 and suffix_norm == tgt_norm)):
        return False
    overlap = sum((Counter(tokens) & tgt_counter).values()) / max(1, len(tokens))
    if suffix_norm in tgt_norm or overlap >= 0.78:
        return True
    return overlap >= 0.50 and _has_contiguous_echo_phrase(tokens, tgt_norm)


def _strip_embedded_echo_spans(source_text: str, tgt_norm: str, tgt_counter: Counter) -> str:
    """Remove interior translated-speech spans sandwiched between CJK clauses."""
    if not _CJK_CHAR_RE.search(source_text):
        return source_text
    cleaned = source_text
    for match in reversed(list(_EMBEDDED_LATIN_SPAN_RE.finditer(source_text))):
        if not _CJK_CHAR_RE.search(source_text[match.end():]):
            continue
        span_norm, span_cjk = _fold_and_clean(match.group(0))
        if span_cjk:
            continue
        tokens = span_norm.split(" ") if span_norm else []
        if _is_translated_echo_suffix(span_norm, tokens, tgt_norm, tgt_counter, direct_cjk_join=True):
            # Trim adjacent horizontal spacing bounded linearly around the matched span.
            cut_start = match.start()
            cut_end = match.end()
            while cut_start > 0 and cleaned[cut_start - 1] in " \t":
                cut_start -= 1
            while cut_end < len(cleaned) and cleaned[cut_end] in " \t":
                cut_end += 1
            cleaned = cleaned[:cut_start] + cleaned[cut_end:]
    return cleaned


def strip_self_monitor_echo_tail(source_text: str, translated_text: str) -> str:
    """Remove embedded or trailing translated-speech echo from SEND source transcripts."""
    src = str(source_text or "")
    tgt_norm, _ = _fold_and_clean(translated_text)
    if not src or len(tgt_norm) < 6:
        return src
    tgt_counter = Counter(tgt_norm.split(" "))
    src = _strip_embedded_echo_spans(src, tgt_norm, tgt_counter)

    for match in _SPLIT_BOUNDARY_RE.finditer(src):
        split_idx = match.start()
        suffix = src[match.end():].strip()
        suffix_norm, suffix_cjk = _fold_and_clean(suffix)
        if suffix_cjk:
            continue
        tokens = suffix_norm.split(" ") if suffix_norm else []
        direct_cjk_join = match.group("cjk_latin") is not None
        if _is_translated_echo_suffix(
            suffix_norm, tokens, tgt_norm, tgt_counter, direct_cjk_join=direct_cjk_join
        ):
            prefix = src[:split_idx].rstrip(" ,，;；")
            if prefix:
                return prefix
    return src


def clean_send_monitor_source_text(source_text: str, translated_text: str, input_kind) -> str:
    """Strip translated-speech bleed from non-typed SEND transcripts across all monitor modes."""
    if input_kind == "typed":
        return source_text
    return strip_self_monitor_echo_tail(source_text, translated_text)


def maybe_play_send_chime(sd_mod, mac_audio: bool) -> None:
    """Play a soft local headset chime after a SEND sentence finishes cleanly."""
    if getattr(settings, "send_monitor_mode", "off") != "chime":
        return
    resolved = resolve_local_monitor_device(sd_mod, mac_audio, _selected_device_id())
    if resolved is None:
        return
    device_idx, extra = resolved
    chime_pcm = build_completion_chime_pcm(CHIME_SAMPLE_RATE)

    def _run() -> None:
        if not _CHIME_LOCK.acquire(blocking=False):
            return
        try:
            with suppress(Exception):
                play_output_stream_buffer(
                    sd_mod, chime_pcm, CHIME_SAMPLE_RATE, device_idx, extra, threading.Event()
                )
        finally:
            _CHIME_LOCK.release()

    threading.Thread(target=_run, daemon=True).start()
