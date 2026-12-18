"""
Persistent per-session artifacts (meeting brief, AI summary, reviewed actions).
Stored under DATA_DIR/session_artifacts.json so History chips/filters survive restart.
"""
from __future__ import annotations

import copy
import json
import threading
from pathlib import Path
from typing import Any, Dict, Optional

from loguru import logger

from config import DATA_DIR

_LOCK = threading.Lock()
_PATH = Path(DATA_DIR) / "session_artifacts.json"
_CACHE_KEY: Optional[tuple[str, int, int]] = None
_CACHE_DATA: Optional[Dict[str, Any]] = None


def _empty() -> Dict[str, Any]:
    return {"sessions": {}}


def _stat_key(path: Path) -> Optional[tuple[str, int, int]]:
    try:
        st = path.stat()
        return (str(path), st.st_mtime_ns, st.st_size)
    except OSError:
        return None


def _load() -> Dict[str, Any]:
    global _CACHE_KEY, _CACHE_DATA
    try:
        key = _stat_key(_PATH)
        if key is None:
            _CACHE_KEY = None
            _CACHE_DATA = None
            return _empty()
        if key == _CACHE_KEY and _CACHE_DATA is not None:
            return copy.deepcopy(_CACHE_DATA)
        raw = json.loads(_PATH.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            _CACHE_KEY = None
            _CACHE_DATA = None
            return _empty()
        sessions = raw.get("sessions")
        if not isinstance(sessions, dict):
            raw["sessions"] = {}
        _CACHE_KEY = key
        _CACHE_DATA = copy.deepcopy(raw)
        return raw
    except Exception as exc:
        logger.warning(f"session_artifacts load failed: {exc}")
        _CACHE_KEY = None
        _CACHE_DATA = None
        return _empty()


def _save(data: Dict[str, Any]) -> None:
    global _CACHE_KEY, _CACHE_DATA
    try:
        _PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = _PATH.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(_PATH)
        _CACHE_KEY = _stat_key(_PATH)
        _CACHE_DATA = copy.deepcopy(data)
    except Exception as exc:
        _CACHE_KEY = None
        _CACHE_DATA = None
        logger.error(f"session_artifacts save failed: {exc}")


def list_artifacts() -> Dict[str, Any]:
    with _LOCK:
        data = _load()
        return data.get("sessions") or {}


def get_session(session_id: str) -> Dict[str, Any]:
    sid = (session_id or "").strip()
    if not sid:
        return {}
    with _LOCK:
        return dict((_load().get("sessions") or {}).get(sid) or {})


def set_brief(session_id: str, brief: Dict[str, Any]) -> Dict[str, Any]:
    sid = (session_id or "").strip()
    if not sid:
        raise ValueError("session_id required")
    with _LOCK:
        data = _load()
        sessions = data.setdefault("sessions", {})
        row = dict(sessions.get(sid) or {})
        row["brief"] = brief
        sessions[sid] = row
        _save(data)
        return row


def set_summary(session_id: str, summary: str, mode: str = "") -> Dict[str, Any]:
    sid = (session_id or "").strip()
    if not sid:
        raise ValueError("session_id required")
    with _LOCK:
        data = _load()
        sessions = data.setdefault("sessions", {})
        row = dict(sessions.get(sid) or {})
        row["summary"] = summary
        if mode:
            row["summary_mode"] = mode
        sessions[sid] = row
        _save(data)
        return row


def set_reviewed_actions(session_id: str, indices: list) -> Dict[str, Any]:
    sid = (session_id or "").strip()
    if not sid:
        raise ValueError("session_id required")
    # `bool` is a subclass of `int` in Python, so the previous check
    # ``isinstance(i, (int, float, str))`` silently accepted True/False
    # and stored them as 1/0. Filter that out explicitly.
    clean = sorted({
        int(i) for i in indices
        if not isinstance(i, bool)
        and isinstance(i, (int, float, str))
        and str(i).lstrip("-").isdigit()
    })
    with _LOCK:
        data = _load()
        sessions = data.setdefault("sessions", {})
        row = dict(sessions.get(sid) or {})
        row["reviewed_actions"] = clean
        sessions[sid] = row
        _save(data)
        return row


def delete_session(session_id: str) -> bool:
    sid = (session_id or "").strip()
    if not sid:
        return False
    with _LOCK:
        data = _load()
        sessions = data.get("sessions") or {}
        if sid not in sessions:
            return False
        del sessions[sid]
        data["sessions"] = sessions
        _save(data)
        return True


def clear_all() -> int:
    """Wipe all session briefs / summaries / reviewed actions. Returns previous session count."""
    global _CACHE_KEY, _CACHE_DATA
    with _LOCK:
        data = _load()
        sessions = data.get("sessions") or {}
        n = len(sessions) if isinstance(sessions, dict) else 0
        _PATH.unlink(missing_ok=True)
        _CACHE_KEY = None
        _CACHE_DATA = None
        return n
