"""Long-monologue breath segmentation and streaming repetition guard for Gemini Live."""

import re
import time
import unicodedata

import numpy as np

_TAIL_SCAN_CHARS = 480
_MAX_SCAN_TOKENS = 96
_TOKEN_RE = re.compile(r"[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]|[A-Za-zÀ-ÿ0-9]+(?:['’\-][A-Za-zÀ-ÿ0-9]+)*")
_CJK_TOKEN_RE = re.compile(r"[\u3400-\u9fff\uf900-\ufaff]")


def _fold_token(raw_token: str) -> str:
    decomposed = unicodedata.normalize("NFKD", raw_token).casefold()
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _meets_loop_unit_threshold(unit_tokens: list[str]) -> bool:
    """Require enough length so natural short emphasis like 'Amen, Amen' is never collapsed."""
    joined = "".join(unit_tokens)
    has_cjk = any(_CJK_TOKEN_RE.search(tok) for tok in unit_tokens)
    if has_cjk:
        return len(joined) >= 6
    return len(unit_tokens) >= 3 and len(" ".join(unit_tokens)) >= 15


def _unit_boundary_punct_score(
    src: str, scan_offset: int, matches: list[re.Match], unit_len: int, repeats: int, partial_len: int,
) -> int:
    """Count how many copies in this loop alignment end right before punctuation."""
    score = 0
    for copy_idx in range(repeats):
        end_tok_idx = len(matches) - partial_len - copy_idx * unit_len - 1
        end_pos = scan_offset + matches[end_tok_idx].end()
        if end_pos < len(src) and src[end_pos] in ".?!。？！,，;；":
            score += 1
    return score


def _match_trailing_loop(
    src: str, scan_offset: int, matches: list[re.Match], tokens: list[str],
) -> tuple[int, int, int] | None:
    """Return (unit_len, full_repeats, partial_tail_len) preferring clause-punctuation boundaries."""
    total = len(tokens)
    max_unit = total // 3
    best: tuple[int, int, int] | None = None
    best_rank = (-1, -1)
    for unit_len in range(2, min(42, max_unit) + 1):
        max_partial = min(unit_len - 1, total - 3 * unit_len)
        for partial_len in range(max_partial, -1, -1):
            base_end = total - partial_len
            unit = tokens[base_end - unit_len : base_end]
            if partial_len > 0 and tokens[base_end:] != unit[:partial_len]:
                continue
            if not _meets_loop_unit_threshold(unit):
                continue
            repeats = 1
            cursor = base_end - unit_len
            while cursor >= unit_len and tokens[cursor - unit_len : cursor] == unit:
                repeats += 1
                cursor -= unit_len
            if repeats >= 3:
                punct_score = _unit_boundary_punct_score(src, scan_offset, matches, unit_len, repeats, partial_len)
                rank = (punct_score, repeats * unit_len + partial_len)
                if rank > best_rank:
                    best = (unit_len, repeats, partial_len)
                    best_rank = rank
        if best is not None and best[0] == unit_len:
            return best
    return best


def collapse_streaming_repetition(text: str) -> tuple[str, bool]:
    """Collapse degenerate >=3x consecutive tail loops down to one copy."""
    src = str(text or "")
    if len(src) < 18:
        return src, False
    scan_offset = max(0, len(src) - _TAIL_SCAN_CHARS)
    tail = src[scan_offset:]
    matches = list(_TOKEN_RE.finditer(tail))
    if len(matches) < 6:
        return src, False
    if len(matches) > _MAX_SCAN_TOKENS:
        matches = matches[-_MAX_SCAN_TOKENS:]

    norm_tokens = [_fold_token(m.group(0)) for m in matches]
    found = _match_trailing_loop(src, scan_offset, matches, norm_tokens)
    if found is None:
        return src, False

    unit_len, repeats, partial_len = found
    first_copy_end_idx = len(matches) - partial_len - (repeats - 1) * unit_len - 1
    cut_pos = scan_offset + matches[first_copy_end_idx].end()
    # Keep immediate sentence punctuation right after the first clean occurrence.
    while cut_pos < len(src) and src[cut_pos] in ".?!。？！,，;；:":
        cut_pos += 1
    return src[:cut_pos], True


def ends_with_sentence_boundary(text: str) -> bool:
    """Return True when the text ends on terminal sentence punctuation rather than mid-clause."""
    trimmed = str(text or "").strip().rstrip("\"')]}>”’）」】》")
    return bool(trimmed) and trimmed[-1] in ".?!。？！…"


def compute_pcm16_rms(pcm16_bytes: bytes) -> float:
    """Return normalized [0.0, 1.0] RMS amplitude for PCM16LE audio."""
    aligned = len(pcm16_bytes) & ~1
    if aligned == 0:
        return 0.0
    samples = np.frombuffer(pcm16_bytes[:aligned], dtype="<i2").astype(np.float32) / 32768.0
    return float(np.sqrt(np.mean(np.square(samples))))


class LongTurnBreakTracker:
    """Tracks continuous audio quiet gaps to rotate monolithic turns cleanly at sentence boundaries."""

    def __init__(
        self,
        *,
        soft_seconds: float = 35.0,
        soft_min_chars: int = 120,
        breath_pause_seconds: float = 0.28,
        fallback_breath_seconds: float = 55.0,
        fallback_pause_seconds: float = 0.35,
        hard_seconds: float = 90.0,
        cooldown_seconds: float = 15.0,
        quiet_rms_threshold: float = 0.012,
    ):
        self.soft_seconds = float(soft_seconds)
        self.soft_min_chars = int(soft_min_chars)
        self.breath_pause_seconds = float(breath_pause_seconds)
        self.fallback_breath_seconds = float(fallback_breath_seconds)
        self.fallback_pause_seconds = float(fallback_pause_seconds)
        self.hard_seconds = float(hard_seconds)
        self.cooldown_seconds = float(cooldown_seconds)
        self.quiet_rms_threshold = float(quiet_rms_threshold)
        self._quiet_since: float | None = None
        self._quiet_duration = 0.0
        self._last_rotated_at = 0.0

    def observe_audio_chunk(self, pcm16_bytes: bytes, now: float | None = None) -> bool:
        """Update quiet streak from an outgoing audio chunk; return True when a breath gap is open."""
        stamp = time.monotonic() if now is None else float(now)
        rms = compute_pcm16_rms(pcm16_bytes)
        if rms < self.quiet_rms_threshold:
            if self._quiet_since is None:
                self._quiet_since = stamp
            self._quiet_duration = max(0.0, stamp - self._quiet_since)
        else:
            self._quiet_since = None
            self._quiet_duration = 0.0
        return self._quiet_duration >= self.breath_pause_seconds

    def should_rotate_turn(
        self,
        *,
        turn_started_at: float | None,
        turn_text_len: int,
        is_typed: bool,
        loop_detected: bool,
        ends_with_sentence: bool = False,
        now: float | None = None,
    ) -> bool:
        """Rotate on runaway loops first, then sentence+breath boundary, then long pause or hard ceiling."""
        if is_typed:
            return False
        stamp = time.monotonic() if now is None else float(now)
        if self._last_rotated_at and (stamp - self._last_rotated_at) < self.cooldown_seconds:
            return False
        if loop_detected:
            return True
        if turn_started_at is None or turn_text_len < self.soft_min_chars:
            return False
        elapsed = stamp - turn_started_at
        if elapsed >= self.hard_seconds:
            return True
        if elapsed >= self.fallback_breath_seconds and self._quiet_duration >= self.fallback_pause_seconds:
            return True
        return elapsed >= self.soft_seconds and ends_with_sentence and self._quiet_duration >= self.breath_pause_seconds

    def mark_rotated(self, now: float | None = None) -> None:
        """Reset breath pause tracking and start post-rotation cooldown."""
        stamp = time.monotonic() if now is None else float(now)
        self._last_rotated_at = stamp
        self._quiet_since = None
        self._quiet_duration = 0.0
