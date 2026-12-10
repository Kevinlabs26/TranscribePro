"""Async WebSocket client for Google Gemini Live BidiGenerateContent."""

import asyncio
from collections import deque
from contextlib import suppress
import json

from loguru import logger
from websockets.exceptions import ConnectionClosed

from core.diagnostics import redact_text
from core.gemini_live_protocol import (build_audio_input_message, build_audio_stream_end_message, build_setup_message, build_text_input_message, make_comfort_silence_bytes)
from core.gemini_live_stability import LongTurnBreakTracker
from core.gemini_live_turn import (GeminiLiveError, GeminiLiveTurnAssembler, decode_live_frame, default_ws_connect, is_auth_failure, test_gemini_live_connection)

_MAX_RECONNECT_ATTEMPTS = 6


class GeminiLiveClient:
    """Stateful bidirectional WebSocket client for Gemini Live translation."""

    def __init__(self, *, api_key: str, model: str, source_lang: str, target_lang: str, glossary_prompt: str = "",
                 voice_name: str = "", strict_language: bool = True, low_vad: bool = False, on_transcript=None,
                 on_audio=None, on_interrupted=None, on_turn_closed=None, on_status=None, on_error=None, connect_fn=None):
        self._api_key, self._model = str(api_key or "").strip(), model
        self._source_lang, self._target_lang, self._glossary_prompt = source_lang, target_lang, glossary_prompt
        self._voice_name, self._strict_language, self._low_vad = str(voice_name or "").strip(), bool(strict_language), bool(low_vad)
        self._on_status, self._on_error, self._connect_fn = on_status, on_error, connect_fn or default_ws_connect
        self._turn_breaker = LongTurnBreakTracker()
        self._rotate_task: asyncio.Task | None = None
        self._turns = GeminiLiveTurnAssembler(
            on_transcript=on_transcript, on_audio=on_audio,
            on_interrupted=on_interrupted, on_turn_closed=on_turn_closed,
            on_loop_detected=self._schedule_loop_rotation,
        )

        self._socket = None
        self._receive_task: asyncio.Task | None = None
        self._reconnect_task: asyncio.Task | None = None
        self._flush_task: asyncio.Task | None = None
        self._send_lock = asyncio.Lock()
        self._setup_event = asyncio.Event()
        self._closing, self._resumption_handle, self._reconnect_attempts = False, None, 0
        self._pending_audio: deque[bytes] = deque(maxlen=20)

    def _schedule_loop_rotation(self) -> None:
        started_at, text_len, is_typed, ends_sentence = self._turns.active_turn_metrics
        if not self._turn_breaker.should_rotate_turn(turn_started_at=started_at, turn_text_len=text_len, is_typed=is_typed, loop_detected=True, ends_with_sentence=ends_sentence):
            return
        self._turn_breaker.mark_rotated()
        if self._rotate_task is None or self._rotate_task.done():
            with suppress(RuntimeError):
                self._rotate_task = asyncio.get_running_loop().create_task(self.rotate_active_turn())

    async def rotate_active_turn(self) -> None:
        """Close the active long turn on the same session so Gemini starts fresh context."""
        self._turns.flush_turn()
        await self.send_audio_stream_end()

    @property
    def is_ready(self) -> bool:
        return self._socket is not None and self._setup_event.is_set() and not self._closing

    async def start(self) -> None:
        """Open the initial Gemini Live WebSocket session and await setupComplete."""
        if not self._api_key:
            raise GeminiLiveError("auth", "Gemini API key is required.")
        self._closing = False
        self._reconnect_attempts = 0
        await self._open_session(is_resume=False)

    async def _open_session(self, *, is_resume: bool) -> None:
        self._emit_status("reconnecting" if is_resume else "connecting")
        self._setup_event.clear()
        try:
            socket = await self._connect_fn(self._api_key)
        except Exception as exc:
            detail = redact_text(str(exc) or type(exc).__name__)
            code = "auth" if is_auth_failure(detail) else "network"
            raise GeminiLiveError(code, f"Gemini Live connection failed: {detail}") from exc

        self._socket = socket
        setup_payload = build_setup_message(
            self._model,
            self._source_lang,
            self._target_lang,
            resumption_handle=self._resumption_handle if is_resume else None,
            glossary_prompt=self._glossary_prompt,
            voice_name=self._voice_name,
            strict_language=self._strict_language,
            low_vad=self._low_vad,
        )
        await socket.send(json.dumps(setup_payload))
        self._receive_task = asyncio.create_task(self._receive_loop(socket))
        try:
            await asyncio.wait_for(self._setup_event.wait(), timeout=15.0)
        except asyncio.TimeoutError as exc:
            await self._close_socket()
            raise GeminiLiveError("network", "Gemini Live handshake timed out.") from exc
        except Exception:
            await self._close_socket()
            raise

    async def _receive_loop(self, socket) -> None:
        try:
            async for raw_frame in socket:
                if self._closing:
                    break
                payload = decode_live_frame(raw_frame)
                if payload is not None:
                    self._handle_server_message(payload)
        except asyncio.CancelledError:
            raise
        except ConnectionClosed as exc:
            close_code = exc.rcvd.code if exc.rcvd is not None else None
            close_reason = exc.rcvd.reason if exc.rcvd is not None else ""
            await self._handle_disconnect(close_code, close_reason)
        except Exception as exc:
            await self._handle_disconnect(None, str(exc) or type(exc).__name__)
        else:
            if not self._closing:
                await self._handle_disconnect(None, "connection_closed")

    async def _handle_disconnect(self, close_code: int | None, reason: str) -> None:
        self._socket = None
        self._turns.flush_turn()
        detail = redact_text(reason)
        if self._closing:
            self._emit_status("disconnected")
            return
        if is_auth_failure(detail, close_code):
            self._closing = True
            self._setup_event.set()
            self._emit_error("auth", f"Gemini Live rejected API key ({close_code or 'auth'}): {detail}".strip())
            return
        if self._reconnect_attempts >= _MAX_RECONNECT_ATTEMPTS:
            self._closing = True
            self._setup_event.set()
            self._emit_error("network", f"Gemini Live disconnected: {detail or 'max retries reached'}")
            return
        self._reconnect_attempts += 1
        if not self._setup_event.is_set():
            self._setup_event.set()
        if self._reconnect_task is None or self._reconnect_task.done():
            self._reconnect_task = asyncio.create_task(self._reconnect_soon())

    async def _reconnect_soon(self) -> None:
        delay = min(0.5 * (2 ** (self._reconnect_attempts - 1)), 8.0)
        await asyncio.sleep(delay)
        if self._closing:
            return
        try:
            await self._open_session(is_resume=True)
        except GeminiLiveError as exc:
            if exc.code == "auth" or self._reconnect_attempts >= _MAX_RECONNECT_ATTEMPTS:
                self._closing = True
                self._emit_error(exc.code, str(exc))
            else:
                self._reconnect_attempts += 1
                self._reconnect_task = asyncio.create_task(self._reconnect_soon())

    def _handle_server_message(self, payload: dict) -> None:
        if "setupComplete" in payload:
            self._reconnect_attempts = 0
            self._setup_event.set()
            self._emit_status("ready")
            if self._flush_task is not None and not self._flush_task.done():
                self._flush_task.cancel()
            self._flush_task = asyncio.create_task(self._flush_pending_audio())
            return
        resumption = payload.get("sessionResumptionUpdate")
        if isinstance(resumption, dict) and resumption.get("resumable") and resumption.get("newHandle"):
            self._resumption_handle = str(resumption["newHandle"])
        if "goAway" in payload and not self._closing:
            if self._reconnect_task is None or self._reconnect_task.done():
                self._reconnect_task = asyncio.create_task(self._trigger_go_away_reconnect())
            return
        content = payload.get("serverContent")
        if isinstance(content, dict):
            self._turns.process_server_content(content)

    async def _trigger_go_away_reconnect(self) -> None:
        if self._closing:
            return
        await self._close_socket()
        self._reconnect_attempts = 1
        try:
            await self._open_session(is_resume=True)
        except GeminiLiveError as exc:
            self._emit_error(exc.code, str(exc))

    def _emit_status(self, status: str) -> None:
        if self._on_status: self._on_status(status)

    def _emit_error(self, code: str, message: str) -> None:
        if self._on_error: self._on_error(code, redact_text(message))

    async def _flush_pending_audio(self) -> None:
        if not self.is_ready or not self._pending_audio:
            return
        silence = make_comfort_silence_bytes()
        try:
            async with self._send_lock:
                if not self.is_ready:
                    return
                for _ in range(2):
                    await self._socket.send(json.dumps(build_audio_input_message(silence)))
                while self._pending_audio and self.is_ready:
                    await self._socket.send(json.dumps(build_audio_input_message(self._pending_audio.popleft())))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("Gemini Live pending audio flush interrupted: {}", redact_text(str(exc)))

    async def send_pcm16(self, pcm16_bytes: bytes) -> None:
        """Send 16 kHz mono PCM16LE bytes, rotating overly long monologue turns cleanly."""
        if self._closing or not pcm16_bytes:
            return
        self._turn_breaker.observe_audio_chunk(pcm16_bytes)
        if not self.is_ready:
            self._pending_audio.append(pcm16_bytes)
            return
        started_at, text_len, is_typed, ends_sentence = self._turns.active_turn_metrics
        rotate_now = self._turn_breaker.should_rotate_turn(
            turn_started_at=started_at, turn_text_len=text_len, is_typed=is_typed,
            loop_detected=False, ends_with_sentence=ends_sentence,
        )
        try:
            async with self._send_lock:
                if not self.is_ready:
                    self._pending_audio.append(pcm16_bytes)
                    return
                if rotate_now:
                    self._turn_breaker.mark_rotated()
                    self._turns.flush_turn()
                    await self._socket.send(json.dumps(build_audio_stream_end_message()))
                await self._socket.send(json.dumps(build_audio_input_message(pcm16_bytes)))
        except Exception:
            self._pending_audio.append(pcm16_bytes)

    async def send_audio_stream_end(self) -> None:
        """Notify Gemini Live that the active microphone/system capture ended."""
        if not self.is_ready:
            return
        with suppress(Exception):
            async with self._send_lock:
                if self.is_ready:
                    await self._socket.send(json.dumps(build_audio_stream_end_message()))

    async def send_text(self, text: str) -> None:
        """Send a typed utterance over Gemini Live to translate and speak immediately."""
        clean_text = str(text or "").strip()
        if self._closing or not clean_text:
            return
        if not self.is_ready:
            with suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self._setup_event.wait(), timeout=3.0)
        if not self.is_ready:
            raise GeminiLiveError("network", "Gemini Live session is not ready to send text.")
        try:
            async with self._send_lock:
                if not self.is_ready:
                    raise GeminiLiveError("network", "Gemini Live session is not ready to send text.")
                self._turns.queue_typed_input(clean_text)
                await self._socket.send(json.dumps(build_text_input_message(clean_text)))
        except GeminiLiveError:
            raise
        except Exception as exc:
            raise GeminiLiveError("network", f"Failed to send text over Gemini Live: {exc}") from exc

    async def _cancel_task(self, attr_name: str) -> None:
        task = getattr(self, attr_name, None)
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            setattr(self, attr_name, None)

    async def _close_socket(self) -> None:
        await self._cancel_task("_receive_task")
        if self._socket is not None:
            with suppress(Exception):
                await self._socket.close()
            self._socket = None

    async def close(self) -> None:
        """Shut down timers, flush active transcripts, and close the WebSocket."""
        self._closing = True
        self._pending_audio.clear()
        await self._cancel_task("_flush_task")
        await self._cancel_task("_reconnect_task")
        await self._cancel_task("_rotate_task")
        self._turns.flush_turn()
        await self._close_socket()
        self._emit_status("disconnected")


__all__ = ["GeminiLiveClient", "GeminiLiveError", "test_gemini_live_connection"]
