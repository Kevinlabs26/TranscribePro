"""Capture, audio framing, and error helpers for Gemini Live pipelines."""

import asyncio
from contextlib import suppress

import numpy as np

from config import settings
from core.audio_capture import MAC_AUDIO, MAC_RECEIVE_DEVICE
from core.diagnostics import redact_text
from core.gemini_live_protocol import GEMINI_LIVE_INPUT_RATE
from core.glossary import glossary_manager


def build_gemini_glossary_prompt(source_lang: str, target_lang: str) -> str:
    """Format active glossary terms for the Gemini Live system instruction."""
    terms = glossary_manager._language_terms(source_lang, target_lang)
    return glossary_manager.format_prompt(terms)


def create_gemini_capture(
    direction_value: str,
    device_id,
    process_id,
    *,
    mic_cls,
    process_cls,
    system_cls,
):
    """Instantiate the 16 kHz capture stream matching receive/send routing."""
    if direction_value == "receive" and MAC_AUDIO and not (device_id or "").startswith("mic:"):
        return mic_cls(device_id=MAC_RECEIVE_DEVICE, sample_rate=GEMINI_LIVE_INPUT_RATE, channels=2)
    if direction_value == "receive" and process_id:
        return process_cls(process_id, sample_rate=GEMINI_LIVE_INPUT_RATE)
    if direction_value == "receive" and (device_id or "").startswith("mic:"):
        return mic_cls(device_id=device_id.removeprefix("mic:") or None, sample_rate=GEMINI_LIVE_INPUT_RATE)
    if direction_value == "receive":
        return system_cls(
            device_name=device_id or settings.audio_monitoring_device,
            sample_rate=GEMINI_LIVE_INPUT_RATE,
        )
    return mic_cls(
        device_id=(device_id or "").removeprefix("mic:") or None,
        sample_rate=GEMINI_LIVE_INPUT_RATE,
    )


def emit_gemini_pipeline_error(direction_value: str, code: str, message: str) -> None:
    """Emit a redacted Gemini Live error event to the frontend WebSocket."""
    from core.pipeline import translation_manager

    translation_manager.emit("error", {
        "direction": direction_value,
        "code": code,
        "message": redact_text(message),
    })


def push_latest_frame(queue: asyncio.Queue[bytes], pcm_bytes: bytes) -> None:
    """Enqueue an outgoing audio frame, dropping the oldest frame if full."""
    if queue.full():
        with suppress(asyncio.QueueEmpty):
            queue.get_nowait()
            queue.task_done()
    with suppress(asyncio.QueueFull):
        queue.put_nowait(pcm_bytes)


def compute_rms_level(samples: np.ndarray) -> float | None:
    """Return normalized RMS energy for capture volume meters."""
    with suppress(TypeError, ValueError, RuntimeError):
        return float(np.sqrt(np.mean(np.square(samples))))
    return None


def split_pcm16_chunks(
    accumulator: np.ndarray,
    samples: np.ndarray,
    chunk_size: int,
    encoder,
) -> tuple[np.ndarray, list[bytes]]:
    """Append samples and slice fixed-size PCM16LE frames."""
    flat = np.asarray(samples, dtype=np.float32).reshape(-1)
    updated = np.concatenate((accumulator, flat))
    frames: list[bytes] = []
    while updated.size >= chunk_size:
        frames.append(encoder(updated[:chunk_size]))
        updated = updated[chunk_size:]
    return updated, frames


async def cancel_background_task(task: asyncio.Task | None) -> None:
    """Cancel and await an optional asyncio task cleanly."""
    if task is None:
        return
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task


def emit_capture_volume(loop, direction_value: str, samples: np.ndarray) -> None:
    """Schedule a throttled RMS volume event on the asyncio event loop."""
    from core.pipeline import translation_manager

    level = compute_rms_level(samples)
    if level is None:
        return
    with suppress(RuntimeError):
        loop.call_soon_threadsafe(translation_manager.emit, "volume", {"direction": direction_value, "value": level})


def emit_translation_event(
    direction_value: str,
    sentence_id: int,
    source_text: str,
    translated_text: str,
    is_final: bool,
    speaker_id: int,
    start_ms: int,
    end_ms: int,
) -> None:
    """Emit a live subtitle translation event to connected frontend clients."""
    from core.pipeline import translation_manager

    translation_manager.emit("translation", {
        "direction": direction_value,
        "sentence_id": sentence_id,
        "source_text": source_text,
        "text": translated_text,
        "is_final": is_final,
        "speaker_id": speaker_id,
        "start_ms": start_ms,
        "end_ms": end_ms,
    })
