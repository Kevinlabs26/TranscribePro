"""Helpers for resuming an existing session without splitting history or SRT timelines."""

from __future__ import annotations

from core.history import history_manager

SESSION_RESUME_GAP_MS = 1000
_MAX_SESSION_ID_LENGTH = 128


def resolve_resumed_session(resume_session_id: str | None) -> tuple[str, str, str, int] | None:
    """Resolve an existing session id into (session_id, session_name, scene, timeline_offset_ms)."""
    if not isinstance(resume_session_id, str):
        return None
    clean_id = resume_session_id.strip()
    if not clean_id or len(clean_id) > _MAX_SESSION_ID_LENGTH:
        return None
    meta = history_manager.get_session_resume_meta(clean_id)
    if not meta:
        return None
    session_name = str(meta.get("session_name") or "").strip()
    scene = str(meta.get("scene") or "meeting").strip() or "meeting"
    max_end_ms = max(0, int(meta.get("max_end_ms") or 0))
    return clean_id, session_name, scene, max_end_ms + SESSION_RESUME_GAP_MS
