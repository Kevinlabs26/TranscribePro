"""Serialized Phrasebook audio synthesis, disk caching, and conflict-free playback."""

import asyncio
import hashlib
import os
from pathlib import Path
from typing import Optional

from loguru import logger

from config import DATA_DIR, settings
from core.audio_capture import AudioPlayback
from core.diagnostics import redact_text
from core.gemini_live_protocol import resolve_gemini_api_key
from core.phrases.gemini_live_adapter import synthesize_phrase_via_gemini_live
from core.tts_engine import tts_manager

_MAX_CACHE_FILES = 500


def _cache_dir() -> Path:
    override = os.environ.get("TRANSCRIBEPRO_DATA_DIR")
    base = Path(override).resolve() if override else DATA_DIR
    return base / "data" / "phrase_cache"


def _resolve_engine_and_voice(target_lang: str) -> tuple[str, str]:
    if settings.offline_mode:
        return "local", "sapi"
    if settings.live_speech_mode == "gemini_live":
        return "gemini_live", (settings.gemini_live_voice or "default")
    engine = settings.tts_engine
    lang_prefix = (target_lang or "").lower().replace("_", "-").split("-")[0]
    if engine == "google" and lang_prefix != "fr":
        engine = "edge"
    if engine == "google":
        return "google", settings.tts_google_voice
    if engine == "openai":
        return "openai", f"{settings.tts_openai_model}:{settings.tts_openai_voice}"
    if engine == "edge":
        return "edge", settings.tts_voice_edge
    return engine, "default"


class PhrasePlayer:
    """Arbitrates Phrasebook playback against live SEND speech so both never collide."""

    def __init__(self):
        self._lock = asyncio.Lock()
        self._generation = 0
        self._synthesis: asyncio.Task | None = None
        self._active_playback: Optional[AudioPlayback] = None
        self._playing_to_call = False
        self._stop_requested = False
        self._call_seq = 900_000_000

    def is_playing_to_call(self) -> bool:
        return self._playing_to_call

    @staticmethod
    def _cache_path(engine: str, voice: str, target_lang: str, text: str) -> Path:
        digest = hashlib.sha256(f"{engine}|{voice}|{target_lang}|{text}".encode("utf-8")).hexdigest()[:24]
        return _cache_dir() / f"{digest}.audio"

    @staticmethod
    def _prune_cache(cache_dir: Path) -> None:
        files = sorted(cache_dir.glob("*.audio"), key=lambda p: p.stat().st_mtime)
        for stale in files[: max(0, len(files) - _MAX_CACHE_FILES)]:
            stale.unlink(missing_ok=True)

    def store_cached_audio(self, engine: str, voice: str, target_lang: str, text: str, audio: bytes) -> None:
        if not audio or not str(text or "").strip():
            return
        cache_file = self._cache_path(engine, voice, target_lang, text)
        try:
            cache_dir = cache_file.parent
            cache_dir.mkdir(parents=True, exist_ok=True)
            tmp = cache_file.with_suffix(".tmp")
            tmp.write_bytes(audio)
            tmp.replace(cache_file)
            self._prune_cache(cache_dir)
        except OSError as exc:
            logger.debug("Phrase cache write skipped: {}", exc)

    def clear_audio_cache(self) -> int:
        cache_dir = _cache_dir()
        if not cache_dir.is_dir():
            return 0
        removed = 0
        for pattern in ("*.audio", "*.tmp"):
            for entry in cache_dir.glob(pattern):
                if entry.is_file() and not entry.is_symlink():
                    try:
                        entry.unlink()
                        removed += 1
                    except OSError:
                        pass
        return removed

    @staticmethod
    def _read_cached_audio(cache_file: Path) -> Optional[bytes]:
        if not cache_file.is_file():
            return None
        try:
            cached = cache_file.read_bytes()
            return cached or None
        except OSError:
            return None

    async def _synthesize_cached(self, text: str, target_lang: str, *, force_refresh: bool = False) -> tuple[bytes, bool]:
        engine, voice = _resolve_engine_and_voice(target_lang)
        cache_file = self._cache_path(engine, voice, target_lang, text)
        if not force_refresh:
            cached = await asyncio.to_thread(self._read_cached_audio, cache_file)
            if cached:
                return cached, True
        if engine == "gemini_live":
            api_key = resolve_gemini_api_key(settings)
            if not api_key:
                raise ValueError("Gemini API key is required for Gemini Live.")
            audio = await synthesize_phrase_via_gemini_live(
                api_key, text, target_lang, voice_name=settings.gemini_live_voice
            )
        else:
            audio, _mime = await tts_manager.synthesize(text, language=target_lang, engine=engine)
        await asyncio.to_thread(self.store_cached_audio, engine, voice, target_lang, text, audio)
        return audio, False

    def has_cached_audio(self, phrase: dict) -> bool:
        """Return True when the spoken text already has a non-empty cached audio file."""
        text = str(phrase.get("target_text") or phrase.get("source_text") or "").strip()
        if not text:
            return False
        target_lang = str(phrase.get("target_lang") or "fr").strip() or "fr"
        engine, voice = _resolve_engine_and_voice(target_lang)
        cache_file = self._cache_path(engine, voice, target_lang, text)
        try:
            return cache_file.is_file() and cache_file.stat().st_size > 0
        except OSError:
            return False

    async def prewarm_phrase(self, phrase: dict, *, force_refresh: bool = False) -> dict:
        """Synthesize and persist phrase audio without playing it aloud."""
        text = str(phrase.get("target_text") or phrase.get("source_text") or "").strip()
        if not text:
            raise ValueError("Phrase text is empty.")
        target_lang = str(phrase.get("target_lang") or "fr").strip() or "fr"
        _audio, was_cached = await self._synthesize_cached(text, target_lang, force_refresh=force_refresh)
        return {"status": "ok", "cached": was_cached, "audio_cached": True}

    @staticmethod
    def _emit_send_subtitle(phrase: dict) -> None:
        from core.pipeline import translation_manager

        translation_manager.emit("translation", {
            "direction": "send",
            "sentence_id": phrase.get("_seq_id", 1),
            "source_text": phrase.get("source_text") or phrase.get("target_text") or "",
            "text": phrase.get("target_text") or phrase.get("source_text") or "",
            "is_final": True,
            "speaker_id": 2,
            "input_kind": "typed",
        })

    @staticmethod
    def _emit_send_speech_status(sentence_id: int, status: str, message: Optional[str] = None) -> None:
        from core.pipeline import translation_manager

        translation_manager.emit("speech_output", {
            "direction": "send",
            "status": status,
            "pending": 1 if status == "playing" else 0,
            "failed": 1 if status == "failed" else 0,
            "virtual_cable_unavailable": False,
            "message": message,
            "sentence_id": sentence_id,
        })

    async def stop(self) -> None:
        self._generation += 1
        if self._synthesis is not None and not self._synthesis.cancelling():
            self._synthesis.cancel()
        self._stop_requested = True
        playback = self._active_playback
        if playback is not None:
            playback.abort()
        self._playing_to_call = False

    async def _play_to_call(
        self,
        phrase: dict,
        audio: bytes,
        output_device: Optional[str],
        interrupt: bool,
    ) -> None:
        from core.pipeline import translation_manager

        send_pipe = translation_manager.send_pipeline
        if interrupt and send_pipe is not None:
            if hasattr(send_pipe, "interrupt_speech"):
                await send_pipe.interrupt_speech()
            else:
                await send_pipe.cancel_speech()
        if self._stop_requested:
            return
        dev = output_device or settings.last_send_output_device or "default"
        playback = AudioPlayback(dev, isolated_stream=True)
        playback.check_device()
        self._active_playback = playback
        self._stop_requested = False
        self._call_seq += 1
        seq_id = self._call_seq
        self._emit_send_subtitle({**phrase, "_seq_id": seq_id})
        playback.on_started = lambda sid=seq_id: self._emit_send_speech_status(sid, "playing")
        self._playing_to_call = True
        status, err_msg = "muted", None
        try:
            played_ok = await playback.play_async(audio)
            aborted = getattr(playback, "_aborted", None)
            if self._stop_requested or (aborted is not None and aborted.is_set()):
                status = "cancelled"
            elif played_ok:
                status = "played"
        except asyncio.CancelledError:
            status = "cancelled"
            raise
        except Exception as exc:
            status, err_msg = "failed", redact_text(str(exc))
            raise
        finally:
            playback.on_started = None
            self._playing_to_call = False
            if self._active_playback is playback:
                self._active_playback = None
            self._emit_send_speech_status(seq_id, status, err_msg)

    async def play_phrase(
        self,
        phrase: dict,
        *,
        mode: str = "send",
        output_device: Optional[str] = None,
        interrupt: bool = True,
        force_refresh: bool = False,
    ) -> dict:
        text = (phrase.get("target_text") or "").strip() or (phrase.get("source_text") or "").strip()
        if not text:
            raise ValueError("Phrase text cannot be empty.")
        lang = (phrase.get("target_lang") or "en").strip()
        if interrupt:
            await self.stop()
        generation = self._generation
        cancelled = {"status": "cancelled", "cached": False, "mode": mode}
        async with self._lock:
            if generation != self._generation:
                return cancelled
            self._stop_requested = False
            self._synthesis = asyncio.create_task(
                self._synthesize_cached(text, lang, force_refresh=force_refresh)
            )
            try:
                audio, cached = await self._synthesis
            except asyncio.CancelledError:
                if asyncio.current_task().cancelling() or generation == self._generation:
                    raise
                return cancelled
            finally:
                self._synthesis = None
            if generation != self._generation:
                return cancelled
            if mode == "preview":
                dev = output_device or settings.receive_tts_output_device or "system"
                playback = AudioPlayback(dev, role="preview")
                playback.check_device()
                self._active_playback = playback
                try:
                    await playback.play_async(audio)
                finally:
                    if self._active_playback is playback:
                        self._active_playback = None
                return {"status": "ok", "cached": cached, "mode": mode}

            await self._play_to_call(phrase, audio, output_device, interrupt)
            if generation != self._generation:
                return cancelled
            return {"status": "ok", "cached": cached, "mode": mode}


phrase_player = PhrasePlayer()
