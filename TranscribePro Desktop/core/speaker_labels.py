"""Per-session speaker display names (Speaker 1 → 客户)."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict

from loguru import logger

from config import DATA_DIR

LABELS_FILE = DATA_DIR / "speaker_labels.json"


class SpeakerLabelStore:
    def __init__(self, path: Path | None = None):
        self.path = path or LABELS_FILE
        self._data: Dict[str, Dict[str, str]] = {}
        self._load()

    def _load(self):
        try:
            if self.path.exists():
                raw = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    self._data = {
                        str(sid): {str(k): str(v) for k, v in labels.items() if str(v).strip()}
                        for sid, labels in raw.items()
                        if isinstance(labels, dict)
                    }
        except Exception as exc:
            logger.warning(f"speaker labels load failed: {exc}")
            self._data = {}

    def save(self):
        # Atomic write (tmp + replace) so a crash never corrupts the store.
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(self._data, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.path)
        except Exception as exc:
            logger.warning(f"speaker labels save failed: {exc}")

    def get_session(self, session_id: str) -> Dict[str, str]:
        return dict(self._data.get(str(session_id), {}))

    # Speaker IDs are small integers (diarization typically yields
    # 2-6 speakers per session). We cap the accepted range so a
    # malicious API caller cannot bloat the labels JSON with keys
    # like "9999999999999999999". The bound is well above the
    # realistic upper bound (32) so it never affects real users.
    _SPEAKER_ID_MIN = 0
    _SPEAKER_ID_MAX = 1000

    def _normalize_speaker_id(self, speaker_id) -> int:
        """Coerce and clamp a speaker id. Raises ValueError on bad input."""
        try:
            value = int(speaker_id)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"speaker_id must be an integer, got {speaker_id!r}") from exc
        if value < self._SPEAKER_ID_MIN or value > self._SPEAKER_ID_MAX:
            raise ValueError(
                f"speaker_id must be in [{self._SPEAKER_ID_MIN}, {self._SPEAKER_ID_MAX}], "
                f"got {value}"
            )
        return value

    def set_label(self, session_id: str, speaker_id: int, name: str) -> Dict[str, str]:
        sid = str(session_id)
        labels = dict(self._data.get(sid, {}))
        try:
            key = str(self._normalize_speaker_id(speaker_id))
        except ValueError as exc:
            logger.warning(f"speaker_label.set_label rejected: {exc}")
            return labels
        clean = (name or "").strip()
        if clean:
            labels[key] = clean
        else:
            labels.pop(key, None)
        if labels:
            self._data[sid] = labels
        else:
            self._data.pop(sid, None)
        self.save()
        return labels

    def merge_labels(self, session_id: str, from_id: int, to_id: int) -> Dict[str, str]:
        """Drop from_id label; keep to_id (prefer existing to name)."""
        sid = str(session_id)
        labels = dict(self._data.get(sid, {}))
        try:
            from_key = str(self._normalize_speaker_id(from_id))
            to_key = str(self._normalize_speaker_id(to_id))
        except ValueError as exc:
            logger.warning(f"speaker_label.merge_labels rejected: {exc}")
            return labels
        if from_key == to_key:
            return labels
        labels.pop(from_key, None)
        if labels:
            self._data[sid] = labels
        else:
            self._data.pop(sid, None)
        self.save()
        return labels

    def display_name(self, session_id: str, speaker_id: int, fallback: str = "") -> str:
        labels = self._data.get(str(session_id), {})
        try:
            key = str(self._normalize_speaker_id(speaker_id))
        except ValueError:
            return fallback
        name = labels.get(key, "").strip()
        return name or fallback


speaker_label_store = SpeakerLabelStore()
