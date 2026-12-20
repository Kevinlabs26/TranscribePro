"""Cross-channel acoustic echo suppression and recent RECEIVE utterance deduplication."""

from collections import Counter
from difflib import SequenceMatcher
import re
import threading
import time
import unicodedata

from core.capture_routing import (  # noqa: F401
    create_receive_capture,
    create_send_capture,
    should_use_self_excluded_loopback,
    start_capture_with_fallback,
)

_CJK_RE = re.compile(r"[\u3400-\u9fff]")
_MULTISPACE_RE = re.compile(r"\s+")
_ENTRY_MIN_CHARS = 6
_MIN_CJK_CANDIDATE_CHARS = 5
_MIN_ALPHA_CANDIDATE_CHARS = 6
_MIN_TWO_WORD_CHARS = 12
_ECHO_MATCH_THRESHOLD = 0.75
_CJK_LANGUAGE_BASES = frozenset({"zh", "cmn", "yue", "ja", "ko"})


def _is_cjk_language(lang: str) -> bool:
    """Return True when the configured language base uses CJK characters."""
    base = str(lang or "").strip().lower().replace("_", "-").split("-")[0]
    return base in _CJK_LANGUAGE_BASES


def _fold_and_clean(raw_text: str) -> tuple[str, bool]:
    decomposed = unicodedata.normalize("NFKD", str(raw_text or "")).casefold()
    stripped = "".join(ch if ch.isalnum() else " " for ch in decomposed if not unicodedata.combining(ch))
    collapsed = _MULTISPACE_RE.sub(" ", stripped).strip()
    is_cjk = bool(_CJK_RE.search(collapsed))
    if is_cjk:
        collapsed = _MULTISPACE_RE.sub("", collapsed)
    return collapsed, is_cjk


def _normalize_entry(raw_text: str) -> tuple[str, list[str], bool]:
    cleaned, is_cjk = _fold_and_clean(raw_text)
    tokens = [] if is_cjk or not cleaned else cleaned.split(" ")
    return cleaned, tokens, is_cjk


def _meets_candidate_length(norm_text: str, tokens: list[str], is_cjk: bool) -> bool:
    if is_cjk:
        return len(norm_text) >= _MIN_CJK_CANDIDATE_CHARS
    if len(norm_text) < _MIN_ALPHA_CANDIDATE_CHARS:
        return False
    return len(tokens) >= 3 or (len(tokens) == 2 and len(norm_text) >= _MIN_TWO_WORD_CHARS)


def _matches_recorded_entry(
    cand_norm: str,
    cand_counter: Counter[str],
    cand_len: int,
    cand_is_cjk: bool,
    entry_norm: str,
    entry_tokens: list[str],
    entry_is_cjk: bool,
) -> bool:
    if cand_norm in entry_norm:
        return True
    if cand_is_cjk or entry_is_cjk:
        matcher = SequenceMatcher(None, cand_norm, entry_norm)
        matched_chars = sum(block.size for block in matcher.get_matching_blocks())
        return (matched_chars / max(1, len(cand_norm))) >= _ECHO_MATCH_THRESHOLD
    overlap = sum((cand_counter & Counter(entry_tokens)).values())
    return (overlap / max(1, cand_len)) >= _ECHO_MATCH_THRESHOLD


class RecentReceiveSpeechGuard:
    """Tracks recently spoken RECEIVE translations to suppress delayed speaker/conference echo."""

    def __init__(self, ttl_seconds: float = 25.0, max_entries: int = 24):
        self.ttl_seconds = float(ttl_seconds)
        self.max_entries = max(1, int(max_entries))
        self._lock = threading.Lock()
        self._entries: list[tuple[float, str, list[str], bool]] = []

    def _prune_locked(self, now: float) -> None:
        cutoff = now - self.ttl_seconds
        self._entries = [item for item in self._entries if item[0] >= cutoff]
        if len(self._entries) > self.max_entries:
            self._entries = self._entries[-self.max_entries:]

    def record_receive_speech(self, text: str, now: float | None = None) -> None:
        """Record a translated phrase spoken on the RECEIVE channel."""
        norm_text, tokens, is_cjk = _normalize_entry(text)
        if len(norm_text) < _ENTRY_MIN_CHARS:
            return
        stamp = time.monotonic() if now is None else float(now)
        with self._lock:
            self._prune_locked(stamp)
            self._entries = [item for item in self._entries if item[1] != norm_text]
            self._entries.append((stamp, norm_text, tokens, is_cjk))
            if len(self._entries) > self.max_entries:
                self._entries = self._entries[-self.max_entries:]

    def is_likely_echo(self, candidate_text: str, now: float | None = None) -> bool:
        """Return True if candidate_text substantially matches a recent RECEIVE spoken phrase."""
        cand_norm, cand_tokens, cand_is_cjk = _normalize_entry(candidate_text)
        if not _meets_candidate_length(cand_norm, cand_tokens, cand_is_cjk):
            return False
        stamp = time.monotonic() if now is None else float(now)
        cand_counter = Counter(cand_tokens)
        cand_len = len(cand_tokens)
        with self._lock:
            self._prune_locked(stamp)
            for _ts, entry_norm, entry_tokens, entry_is_cjk in reversed(self._entries):
                if _matches_recorded_entry(
                    cand_norm, cand_counter, cand_len, cand_is_cjk,
                    entry_norm, entry_tokens, entry_is_cjk,
                ):
                    return True
        return False

    def clear(self) -> None:
        """Remove all stored RECEIVE speech records."""
        with self._lock:
            self._entries.clear()


def _resolve_manager(manager):
    if manager is not None:
        return manager
    from core.pipeline import translation_manager

    return translation_manager


def _resolve_phrase_player(phrase_player_mod):
    if phrase_player_mod is not None:
        return phrase_player_mod
    from core.phrases import phrase_player

    return phrase_player


def should_duck_send_microphone(send_playback, manager=None, phrase_player_mod=None) -> bool:
    """Return True whenever SEND mic capture should be silenced to prevent acoustic feedback."""
    if send_playback is not None and send_playback.blocks_microphone():
        return True
    player = _resolve_phrase_player(phrase_player_mod)
    if player.is_playing_to_call():
        return True
    resolved_manager = _resolve_manager(manager)
    return bool(resolved_manager.is_receive_playback_blocking_mic())


def record_receive_playback_text(text: str, playback, manager=None) -> None:
    """Record RECEIVE translation text when active playback is unmuted."""
    if not text or playback is None or playback.is_muted():
        return
    resolved_manager = _resolve_manager(manager)
    resolved_manager.echo_guard.record_receive_speech(text)


def record_receive_heard_text(
    text: str, manager=None, *, capture=None, source_lang: str = "",
) -> None:
    """Record incoming RECEIVE speech while preventing leaked local user speech from poisoning SEND."""
    if not text:
        return
    from core.audio_capture import MicrophoneCapture

    # Never suppress SEND speech based on a physical mic accidentally attached to RECEIVE.
    if isinstance(capture, MicrophoneCapture) and not getattr(capture, "uses_virtual_cable", False):
        return
    norm_lang = str(source_lang or "").strip().lower()
    if norm_lang and norm_lang != "auto" and not _is_cjk_language(norm_lang):
        _, is_cjk = _fold_and_clean(text)
        # Skip CJK bleed picked up when RECEIVE expects non-CJK speech (e.g., French -> Chinese).
        if is_cjk:
            return
    resolved_manager = _resolve_manager(manager)
    resolved_manager.echo_guard.record_receive_speech(text)


def record_receive_turn_texts(
    source_text: str,
    translated_text: str,
    playback,
    manager=None,
    *,
    capture=None,
    source_lang: str = "",
) -> None:
    """Record both heard RECEIVE source text and any unmuted RECEIVE translation audio."""
    record_receive_heard_text(source_text, manager=manager, capture=capture, source_lang=source_lang)
    record_receive_playback_text(translated_text, playback, manager=manager)


def should_suppress_gemini_send_turn(
    turn_id: str,
    source_text: str,
    translated_text: str,
    input_kind,
    suppressed_turns: set[str],
    manager=None,
) -> bool:
    """Suppress SEND Gemini Live transcript turns caused by recent RECEIVE playback echo."""
    if input_kind == "typed":
        return False
    if turn_id in suppressed_turns:
        return True
    candidate = source_text or translated_text
    if not candidate:
        return False
    resolved_manager = _resolve_manager(manager)
    if resolved_manager.echo_guard.is_likely_echo(candidate):
        suppressed_turns.add(turn_id)
        return True
    return False


def is_foreign_bleed_on_cjk_send(
    source_text: str,
    translated_text: str,
    source_lang: str,
    target_lang: str,
    input_kind,
) -> bool:
    """Drop untranslated remote foreign speech picked up by SEND mic on CJK-to-non-CJK calls."""
    if input_kind == "typed" or str(translated_text or "").strip():
        return False
    if not _is_cjk_language(source_lang) or _is_cjk_language(target_lang):
        return False
    cleaned, is_cjk = _fold_and_clean(source_text)
    if not cleaned or is_cjk:
        return False
    tokens = cleaned.split(" ")
    return len(cleaned) >= _MIN_ALPHA_CANDIDATE_CHARS and (len(tokens) >= 2 or len(cleaned) >= 10)


def should_suppress_receive_self_echo(
    source_text: str,
    source_lang: str,
    target_lang: str,
    playback,
    manager=None,
) -> bool:
    """Drop residual RECEIVE TTS speech echoed back into a non-CJK-to-CJK loopback stream."""
    if not source_text or playback is None or playback.is_muted():
        return False
    norm_source = str(source_lang or "").strip().lower()
    if not norm_source or norm_source == "auto" or _is_cjk_language(norm_source) or not _is_cjk_language(target_lang):
        return False
    cleaned, is_cjk = _fold_and_clean(source_text)
    if not cleaned or not is_cjk:
        return False
    return bool(_resolve_manager(manager).echo_guard.is_likely_echo(source_text))


def should_duck_pipeline_capture(
    direction_value: str,
    capture,
    playback,
    manager=None,
    phrase_player_mod=None,
) -> bool:
    """Keep local playback out of SEND mics and unisolated RECEIVE inputs."""
    if direction_value == "send":
        from core.audio_capture import MicrophoneCapture, ProcessAudioCapture
        from core.send_privacy import send_privacy_guard

        if send_privacy_guard.should_block():
            return True  # paused for privacy: nothing new reaches the other party
        if isinstance(capture, ProcessAudioCapture) or (
            isinstance(capture, MicrophoneCapture) and capture.uses_virtual_cable
        ):
            return False
        return should_duck_send_microphone(playback, manager=manager, phrase_player_mod=phrase_player_mod)
    if direction_value == "receive":
        from core.audio_capture import MicrophoneCapture, SystemAudioCapture
        from core.send_privacy import send_privacy_guard

        if send_privacy_guard.should_block("receive"):
            return True  # paused for privacy: nothing new goes to the AI

        has_canceller = isinstance(capture, SystemAudioCapture) and getattr(capture, "playback_canceller", None) is not None
        if isinstance(capture, SystemAudioCapture) or (
            isinstance(capture, MicrophoneCapture) and not capture.uses_virtual_cable
        ):
            # When digital loopback AEC is active on SystemAudioCapture, stay full-duplex during RECEIVE TTS
            # so long VoIP utterances are never chopped in half.
            if not has_canceller:
                blocks_fn = getattr(playback, "blocks_microphone", None)
                if callable(blocks_fn) and blocks_fn():
                    return True
            send = getattr(_resolve_manager(manager), "send_pipeline", None)
            blocks_send_output = getattr(getattr(send, "playback", None), "blocks_receive_capture", None)
            return bool(callable(blocks_send_output) and blocks_send_output())
    return False
