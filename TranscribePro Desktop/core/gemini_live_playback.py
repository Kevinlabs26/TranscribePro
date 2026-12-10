"""Per-turn 24 kHz PCM playback relay for Gemini Live SEND pipelines."""

import asyncio
from contextlib import suppress

from loguru import logger

from config import settings
from core.diagnostics import redact_text
from core.errors import VirtualCableUnavailable
from core.gemini_live_protocol import GEMINI_LIVE_OUTPUT_RATE, pcm16_bytes_to_float32
from core.stats import stats_manager

_MAX_TURN_QUEUE_FRAMES = 256


def _close_turn_queue(turn_queue: asyncio.Queue) -> None:
    """Guarantee EOF sentinel (None) delivery even when the frame queue is full."""
    while turn_queue.full():
        with suppress(asyncio.QueueEmpty):
            turn_queue.get_nowait()
    turn_queue.put_nowait(None)


class GeminiLivePlaybackRelay:
    """Streams per-turn 24 kHz translated speech to AudioPlayback with barge-in abort."""

    def __init__(self, playback, *, direction: str = "send"):
        self.playback = playback
        self.direction = direction
        self.speech_pending = 0
        self.speech_failed = 0
        self.virtual_cable_unavailable = False
        self.speech_cancelled = False
        self._active_turn = ""
        self._active_queue: asyncio.Queue | None = None
        self._playback_tasks: set[asyncio.Task] = set()
        self._muted_turns: set[str] = set()

    def enqueue_audio(self, pcm24k_bytes: bytes, turn_id: str, sentence_id: int) -> None:
        """Push one 24 kHz PCM16 frame for the active turn, starting playback if needed."""
        if not self.playback or self.speech_cancelled:
            return
        is_muted = getattr(self.playback, "is_muted", None)
        if is_muted() if callable(is_muted) else (settings.tts_mute or settings.tts_volume <= 0):
            if turn_id not in self._muted_turns:
                self._muted_turns.add(turn_id)
                logger.warning("Gemini Live speech output muted for {} sentence #{}", self.direction, sentence_id)
                self.emit_status("muted", sentence_id=sentence_id)
            return
        if self._active_turn != turn_id or self._active_queue is None:
            self.finish_turn(self._active_turn)
            if hasattr(self.playback, "reset_abort"):
                self.playback.reset_abort()
            self._active_turn = turn_id
            turn_queue: asyncio.Queue = asyncio.Queue(maxsize=_MAX_TURN_QUEUE_FRAMES)
            self._active_queue = turn_queue
            self.speech_pending += 1
            task = asyncio.create_task(self._play_turn(sentence_id, turn_queue))
            self._playback_tasks.add(task)
            task.add_done_callback(self._playback_tasks.discard)
        float_samples = pcm16_bytes_to_float32(pcm24k_bytes)
        if float_samples.size and self._active_queue is not None and not self._active_queue.full():
            self._active_queue.put_nowait(float_samples)

    def finish_turn(self, turn_id: str) -> None:
        """Close the PCM stream for a completed turn so AudioPlayback drains cleanly."""
        self._muted_turns.discard(turn_id)
        if turn_id and self._active_turn == turn_id and self._active_queue is not None:
            _close_turn_queue(self._active_queue)
            self._active_queue = None
            self._active_turn = ""

    def interrupt(self) -> None:
        """Abort current playback immediately on Gemini Live interruption."""
        if self._active_queue is not None:
            _close_turn_queue(self._active_queue)
            self._active_queue = None
            self._active_turn = ""
        if self.playback:
            self.playback.abort()

    async def cancel_all(self, *, announce: bool = False, lock_future: bool = True) -> None:
        """Cancel active playback tasks; keep future turns enabled when lock_future is False."""
        if lock_future:
            self.speech_cancelled = True
            self._muted_turns.clear()
        self.interrupt()
        pending_tasks = list(self._playback_tasks)
        self._playback_tasks.clear()
        for task in pending_tasks:
            task.cancel()
        for task in pending_tasks:
            with suppress(asyncio.CancelledError):
                await task
        if not lock_future and self.playback and hasattr(self.playback, "reset_abort"):
            self.playback.reset_abort()
        if announce:
            self.emit_status("cancelled")

    async def _play_turn(self, sentence_id: int, turn_queue: asyncio.Queue) -> None:
        status, message = "muted", None

        async def frame_stream():
            while True:
                block = await turn_queue.get()
                if block is None:
                    break
                yield block

        self.emit_status("synthesizing", sentence_id=sentence_id)
        self.playback.on_started = lambda sid=sentence_id: self.emit_status("playing", sentence_id=sid)
        try:
            if await self.playback.play_pcm_async(frame_stream(), GEMINI_LIVE_OUTPUT_RATE):
                stats_manager.record_tts()
                status = "played"
                self.virtual_cable_unavailable = False
        except asyncio.CancelledError:
            status = "cancelled"
            raise
        except Exception as exc:
            self.speech_failed += 1
            if isinstance(exc, VirtualCableUnavailable):
                self.virtual_cable_unavailable = True
            status, message = "failed", redact_text(str(exc))
            logger.warning("Gemini Live speech playback failed: {}", message)
        finally:
            self.playback.on_started = None
            self.speech_pending = max(0, self.speech_pending - 1)
            logger.info("Gemini Live playback finished for sentence #{} (status={})", sentence_id, status)
            self.emit_status(status, message, sentence_id=sentence_id)

    def emit_status(self, status: str, message=None, *, sentence_id=None) -> None:
        from core.pipeline import translation_manager

        translation_manager.emit("speech_output", {
            "direction": self.direction,
            "status": status,
            "pending": self.speech_pending,
            "failed": self.speech_failed,
            "virtual_cable_unavailable": self.virtual_cable_unavailable,
            "message": message,
            "sentence_id": sentence_id,
        })
