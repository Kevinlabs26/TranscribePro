"""End-to-end Gemini Live simultaneous speech translation pipeline."""

import asyncio
from contextlib import suppress
from datetime import datetime
from itertools import count
import time
from uuid import uuid4

from loguru import logger
import numpy as np

from config import settings
from core.audio_capture import (
    AudioPlayback,
    MicrophoneCapture,
    ProcessAudioCapture,
    SystemAudioCapture,
)
from core.gemini_live_capture import (
    build_gemini_glossary_prompt,
    cancel_background_task,
    create_gemini_capture,
    emit_capture_volume,
    emit_gemini_pipeline_error,
    emit_translation_event,
    push_latest_frame,
    split_pcm16_chunks,
)
from core.gemini_live_client import GeminiLiveClient, GeminiLiveError
from core.gemini_live_playback import GeminiLivePlaybackRelay
from core.gemini_live_protocol import (
    float32_to_pcm16_bytes,
    resolve_gemini_api_key,
)
from core.history import history_manager
from core.recorder import AudioRecorder
from core.scenes import get_scene, normalize_scene
from core.session_resume import resolve_resumed_session
from core.stats import stats_manager
from core.zh_normalize import normalize_chinese_text

_CHUNK_SAMPLES_16K = 1600  # 100 ms per realtimeInput audio frame.


class GeminiLivePipeline:
    """Real-time audio pipeline backed by Google Gemini Live BidiGenerateContent."""

    def __init__(self, direction, source_lang="en", target_lang="zh", device_id=None,
                 output_device=None, process_id=None, *, sentence_ids=None, resume_session_id=None):
        self.direction = direction
        self.source_lang = source_lang
        self.target_lang = target_lang
        self.device_id = device_id
        self.process_id = process_id
        self.transcribe_only = False
        self.text_only = False
        self.output_selection = output_device
        self._sentence_ids = sentence_ids if sentence_ids is not None else count(1)
        self._requested_resume_session_id = (str(resume_session_id).strip() or None) if resume_session_id else None
        self._resumed = False
        self._timeline_offset_ms = 0
        self.playback = AudioPlayback(output_device) if direction.value == "send" else None
        self._relay = GeminiLivePlaybackRelay(self.playback) if self.playback else None
        self.capture = None
        self.recorder = AudioRecorder()
        self.failed_translation_ids: set[int] = set()
        self._loop: asyncio.AbstractEventLoop | None = None
        self._start_time: float | None = None
        self._timeline_start = 0.0
        self._scene = normalize_scene(getattr(settings, "active_scene", "meeting"))
        self._set_session_identity()
        self._sentence_id = 0
        self._stopping = False
        self._last_volume_event_at = 0.0
        self._pcm_accumulator = np.zeros(0, dtype=np.float32)
        self._audio_send_queue: asyncio.Queue[bytes] | None = None
        self._typed_send_queue: asyncio.Queue[str] | None = None
        self._live_task: asyncio.Task | None = None
        self._typed_task: asyncio.Task | None = None
        self._typed_pending = 0
        self._live_client: GeminiLiveClient | None = None
        self._turn_sentence_ids: dict[str, int] = {}
        self._turn_start_ms: dict[str, int] = {}

    def _set_session_identity(self):
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        resumed = resolve_resumed_session(self._requested_resume_session_id) if self._requested_resume_session_id else None
        if resumed is not None:
            sid, sname, scene, offset_ms = resumed
            self._session_id = sid
            self._scene = normalize_scene(scene)
            self._session_name = sname or f"{get_scene(self._scene)['label']} {stamp}"
            self._timeline_offset_ms = offset_ms
            self._resumed = True
        else:
            self._session_id = f"{stamp}_{uuid4().hex}"
            self._session_name = f"{get_scene(self._scene)['label']} {stamp}"
            self._timeline_offset_ms = 0
            self._resumed = False

    @property
    def has_pending_output(self) -> bool:
        return bool((self._relay and self._relay.speech_pending > 0) or self._typed_pending > 0)

    def queue_typed_speech(self, text: str) -> None:
        """Queue typed speech to be translated and spoken inside the live session."""
        if self._stopping or self._typed_send_queue is None:
            raise RuntimeError("Gemini Live pipeline is not running")
        clean_text = str(text or "").strip()
        if not clean_text:
            return
        self._typed_send_queue.put_nowait(clean_text)
        self._typed_pending += 1

    def start(self):
        """Validate playback/key, start audio capture, and open Gemini Live session."""
        if self.playback:
            self.playback.check_device()
        api_key = resolve_gemini_api_key(settings)
        if not api_key:
            raise RuntimeError("Gemini Live mode requires a Google Gemini provider profile with an API key in Settings → API.")

        self._loop = asyncio.get_running_loop()
        self._start_time = time.time()
        self._timeline_start = time.monotonic()
        self._stopping = False
        self._scene = normalize_scene(getattr(settings, "active_scene", "meeting"))
        self._set_session_identity()
        self._audio_send_queue = asyncio.Queue(maxsize=40)
        self._typed_send_queue = asyncio.Queue(maxsize=16) if self.direction.value == "send" else None
        self._typed_pending = 0

        self.capture = create_gemini_capture(
            self.direction.value,
            self.device_id,
            self.process_id,
            mic_cls=MicrophoneCapture,
            process_cls=ProcessAudioCapture,
            system_cls=SystemAudioCapture,
        )
        if self.playback:
            self.playback.check_microphone_route(self.capture)

        self._live_client = GeminiLiveClient(
            api_key=api_key,
            model=settings.gemini_live_model,
            source_lang=self.source_lang,
            target_lang=self.target_lang,
            glossary_prompt=build_gemini_glossary_prompt(self.source_lang, self.target_lang),
            voice_name=settings.gemini_live_voice,
            on_transcript=self._handle_transcript,
            on_audio=self._handle_translated_audio,
            on_interrupted=self._handle_interrupted,
            on_turn_closed=self._handle_turn_closed,
            on_error=self._handle_live_error,
        )
        self.capture.add_callback(self._on_capture_chunk)
        self.capture.add_callback(self._report_volume)
        if settings.auto_record:
            self.recorder.start_session(recording_type=self.direction.value, session_id=self._session_id)
            self.capture.add_callback(self.recorder.add_audio_chunk)

        self.capture.start()
        self._live_task = self._loop.create_task(self._run_live_session())
        if self._typed_send_queue is not None:
            self._typed_task = self._loop.create_task(self._run_typed_sender())
        logger.info("Gemini Live pipeline {} started (model={}).", self.direction.value, settings.gemini_live_model)

    async def _run_live_session(self):
        try:
            await self._live_client.start()
            while not self._stopping:
                pcm_bytes = await self._audio_send_queue.get()
                try:
                    await self._live_client.send_pcm16(pcm_bytes)
                finally:
                    self._audio_send_queue.task_done()
        except asyncio.CancelledError:
            raise
        except GeminiLiveError as exc:
            emit_gemini_pipeline_error(self.direction.value, "api_key" if exc.code == "auth" else "network", str(exc))
        except Exception as exc:
            emit_gemini_pipeline_error(self.direction.value, "unknown", str(exc))

    async def _run_typed_sender(self):
        if self._typed_send_queue is None:
            return
        try:
            while not self._stopping:
                text = await self._typed_send_queue.get()
                try:
                    if self._live_client is not None:
                        await self._live_client.send_text(text)
                except GeminiLiveError as exc:
                    emit_gemini_pipeline_error(
                        self.direction.value, "api_key" if exc.code == "auth" else "network", str(exc),
                    )
                finally:
                    self._typed_pending = max(0, self._typed_pending - 1)
                    self._typed_send_queue.task_done()
        except asyncio.CancelledError:
            raise

    def _on_capture_chunk(self, samples: np.ndarray):
        if self._stopping or self._loop is None:
            return
        chunk = np.zeros_like(samples) if (self.playback and self.playback.blocks_microphone()) else samples
        self._pcm_accumulator, frames = split_pcm16_chunks(
            self._pcm_accumulator, chunk, _CHUNK_SAMPLES_16K, float32_to_pcm16_bytes,
        )
        for frame_bytes in frames:
            self._loop.call_soon_threadsafe(self._enqueue_audio, frame_bytes)

    def _enqueue_audio(self, pcm_bytes: bytes):
        if self._stopping or self._audio_send_queue is None:
            return
        push_latest_frame(self._audio_send_queue, pcm_bytes)

    def _report_volume(self, samples: np.ndarray):
        now = time.monotonic()
        if now - self._last_volume_event_at < 0.1 or self._loop is None or self._stopping:
            return
        self._last_volume_event_at = now
        emit_capture_volume(self._loop, self.direction.value, samples)

    def _ensure_sentence_id(self, turn_id: str) -> int:
        if turn_id not in self._turn_sentence_ids:
            self._sentence_id += 1
            self._turn_sentence_ids[turn_id] = next(self._sentence_ids)
            self._turn_start_ms[turn_id] = self._timeline_offset_ms + round(max(0.0, time.monotonic() - self._timeline_start) * 1000)
        return self._turn_sentence_ids[turn_id]

    def _handle_transcript(self, turn: dict, is_final: bool):
        turn_id = turn["turn_id"]
        sid = self._ensure_sentence_id(turn_id)
        source_text = turn.get("original_text") or turn.get("interim_text") or ""
        translated = normalize_chinese_text(turn.get("translated_text") or "", self.target_lang)
        start_ms = self._turn_start_ms.get(turn_id, self._timeline_offset_ms)
        end_ms = self._timeline_offset_ms + round(max(0.0, time.monotonic() - self._timeline_start) * 1000)
        speaker_id = 2 if self.direction.value == "send" else 1
        if is_final:
            self._turn_sentence_ids.pop(turn_id, None)
            self._turn_start_ms.pop(turn_id, None)
            if self._relay:
                self._relay.finish_turn(turn_id)
            history_manager.add(
                source_text=source_text, translated_text=translated,
                source_lang=self.source_lang, target_lang=self.target_lang,
                direction=self.direction.value, session_id=self._session_id,
                session_name=self._session_name, speaker_id=speaker_id,
                start_ms=start_ms, end_ms=end_ms, scene=self._scene,
            )
            stats_manager.record_translation(source_text, translated)
        emit_translation_event(
            self.direction.value, sid, source_text, translated, is_final, speaker_id, start_ms, end_ms,
        )

    def _handle_translated_audio(self, pcm24k_bytes: bytes, turn_id: str):
        if not self._relay or self._stopping:
            return
        self._relay.enqueue_audio(pcm24k_bytes, turn_id, self._ensure_sentence_id(turn_id))

    def _handle_interrupted(self):
        if self._relay:
            self._relay.interrupt()

    def _handle_turn_closed(self, turn_id: str):
        self._turn_sentence_ids.pop(turn_id, None)
        self._turn_start_ms.pop(turn_id, None)
        if self._relay:
            self._relay.finish_turn(turn_id)

    def _handle_live_error(self, code: str, message: str):
        emit_gemini_pipeline_error(self.direction.value, "api_key" if code == "auth" else "network", message)

    async def cancel_speech(self, *, announce=False):
        if self._relay:
            await self._relay.cancel_all(announce=announce)

    async def set_live_captions(self, _enabled: bool) -> None:
        return

    async def stop(self):
        from core.pipeline import translation_manager

        self._stopping = True
        translation_manager.emit("status", {"direction": self.direction.value, "status": "Stopping", "running": True})
        if self._start_time:
            stats_manager.d["total_usage_seconds"] += int(time.time() - self._start_time)
            stats_manager.save()
            self._start_time = None
        if self.capture:
            await asyncio.to_thread(self.capture.stop)
            self.capture = None
        if self.recorder.is_recording:
            self.recorder.stop_session()
        if self._live_client is not None:
            await self._live_client.send_audio_stream_end()
            await self._live_client.close()
            self._live_client = None
        await cancel_background_task(self._live_task)
        self._live_task = None
        await cancel_background_task(self._typed_task)
        self._typed_task = None
        self._typed_pending = 0
        await self.cancel_speech()
        translation_manager.emit("session_ended", {
            "direction": self.direction.value, "session_id": self._session_id,
            "session_name": self._session_name, "scene": self._scene,
            "sentence_count": self._sentence_id, "dropped_segments": 0,
        })
        logger.info("Gemini Live pipeline {} stopped.", self.direction.value)
