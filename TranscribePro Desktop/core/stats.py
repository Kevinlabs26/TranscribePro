import json
import threading
from datetime import date
from pathlib import Path
from loguru import logger
from config import DATA_DIR as _DEFAULT_DATA_DIR


def _data_dir() -> Path:
    """Resolve DATA_DIR at call time so tests can override the env var."""
    import os
    override = os.environ.get("TRANSCRIBEPRO_DATA_DIR")
    if override:
        return Path(override).resolve()
    return _DEFAULT_DATA_DIR


# Default shape — used both for fresh installs and to backfill missing keys
# when an older stats.json is read back from disk.
DEFAULT_STATS = {
    "total_usage_seconds": 0,
    "total_source_chars": 0,
    "total_translated_chars": 0,
    "total_asr_calls": 0,
    "total_mt_calls": 0,
    "total_tts_calls": 0,
    "first_use_date": None,  # set on first save; see _first_save()
    "daily_stats": {},
}


class StatsManager:
    def __init__(self, data_dir: Path | None = None):
        # Accept an explicit data_dir so tests can isolate state without
        # relying on environment variable lookup at import time.
        self.dir = data_dir or _data_dir()
        self.fp = self.dir / "stats.json"
        # Start from defaults; `load()` then merges the on-disk values on top
        # so old files without newer keys still get sensible zero values.
        self.d = dict(DEFAULT_STATS)
        self.dirty = False
        self._lock = threading.Lock()
        self.load()

    def load(self):
        if not self.fp.exists():
            self._ensure_first_use_date()
            return
        try:
            stored = json.loads(self.fp.read_bytes())
        except Exception:
            logger.warning(f"Failed to load stats file {self.fp}, starting fresh")
            self._ensure_first_use_date()
            return
        if not isinstance(stored, dict):
            logger.warning(f"Stats file {self.fp} is not a JSON object, starting fresh")
            self._ensure_first_use_date()
            return
        # Merge: defaults first, then stored values overlaid, so newer
        # code that adds new counters still sees the saved data.
        merged = dict(DEFAULT_STATS)
        merged.update(stored)
        # Defensive: ensure daily_stats is a dict so record_* never crashes.
        if not isinstance(merged.get("daily_stats"), dict):
            merged["daily_stats"] = {}
        self.d = merged
        self._ensure_first_use_date()

    def _ensure_first_use_date(self) -> None:
        """Set the first-use date if not already set, and mark dirty so the
        next save persists it."""
        if not self.d.get("first_use_date"):
            self.d["first_use_date"] = date.today().isoformat()
            self.dirty = True
    def save(self):
        # Atomic write (tmp + replace) — serialize concurrent thread flushes.
        with self._lock:
            try:
                self.fp.parent.mkdir(parents=True, exist_ok=True)
                tmp = self.fp.with_suffix(".json.tmp")
                tmp.write_text(json.dumps(self.d, ensure_ascii=False, indent=2), encoding="utf-8")
                tmp.replace(self.fp)
                self.dirty = False
            except Exception:
                logger.exception(f"Failed to save stats file {self.fp}")

    def flush(self):
        if self.dirty:
            self.save()

    def clear(self):
        with self._lock:
            self.fp.unlink(missing_ok=True)
            self.d = {**DEFAULT_STATS, "daily_stats": {}}
            self._ensure_first_use_date()

    def record_translation(self, src, tgt):
        self.record_transcription(src)
        self.record_mt(tgt)
    def record_mt(self, text):
        self.d["total_translated_chars"] += len(text)
        self.d["total_mt_calls"] += 1
        self.dirty = True
    def record_transcription(self, src):
        self.d["total_source_chars"] += len(src)
        self.d["total_asr_calls"] += 1
        daily = self.d.setdefault("daily_stats", {})
        day = date.today().isoformat()
        daily[day] = daily.get(day, 0) + 1
        self.dirty = True
    def record_tts(self):
        self.d["total_tts_calls"] += 1
        self.dirty = True
    def get_summary(self):
        h = self.d["total_usage_seconds"] // 3600
        m = (self.d["total_usage_seconds"] % 3600) // 60
        return {"usage_time":f"{h}h {m}m","total_chars":self.d["total_source_chars"]+self.d["total_translated_chars"],"source_chars":self.d["total_source_chars"],"translated_chars":self.d["total_translated_chars"],"asr_calls":self.d["total_asr_calls"],"mt_calls":self.d["total_mt_calls"],"tts_calls":self.d["total_tts_calls"],"first_use":self.d["first_use_date"],"days_used":len(self.d["daily_stats"]),"daily_stats":self.d["daily_stats"]}

stats_manager = StatsManager()
