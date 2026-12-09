"""
TranscribePro - History management (SQLite-backed)
"""
from dataclasses import dataclass, asdict
from loguru import logger
from core.database import history_db


@dataclass
class Entry:
    timestamp: str = ""
    source_text: str = ""
    translated_text: str = ""
    source_lang: str = ""
    target_lang: str = ""
    direction: str = ""
    session_id: str = ""
    session_name: str = ""
    speaker_id: int = 0
    start_ms: int = 0
    end_ms: int = 0
    scene: str = "meeting"
    id: int = 0


class HistoryManager:
    """Delegates to SQLite HistoryDB. Keeps Entry dataclass for export compatibility."""

    def add(self, **kw):
        return history_db.add(**kw)

    def update_translation(self, entry_id, text):
        return history_db.update_translation(entry_id, text)

    def _entry_from_row(self, row):
        fields = Entry.__dataclass_fields__
        data = {}
        for key, field in fields.items():
            if isinstance(row, dict):
                data[key] = row[key] if key in row else field.default
            else:
                try:
                    data[key] = row[key]
                except (KeyError, IndexError, TypeError):
                    data[key] = field.default
        return Entry(**data)

    def get_recent(self, n=50, offset=0):
        raw = history_db.get_recent(n, offset=offset)
        return [self._entry_from_row(r) for r in raw]

    def clear(self):
        history_db.clear()

    def rename_session(self, sid, name):
        history_db.rename_session(sid, name)

    def get_sessions(self):
        return history_db.get_sessions()

    def get_by_session(self, session_id):
        raw = history_db.get_by_session(session_id)
        return [self._entry_from_row(r) for r in raw]

    def get_session_entry(self, session_id, entry_id):
        row = history_db.get_session_entry(session_id, entry_id)
        return self._entry_from_row(row) if row is not None else None

    def get_session_resume_meta(self, session_id):
        return history_db.get_session_resume_meta(session_id)

    def speaker_counts(self, session_id):
        return history_db.speaker_counts(session_id)

    def remapper_speaker(self, session_id, from_id, to_id):
        return history_db.remapper_speaker(session_id, from_id, to_id)

    def load(self):
        pass  # No-op: SQLite handles persistence

    def save(self):
        pass  # No-op: SQLite handles persistence

    def flush(self):
        return None

    def _export_entries(self, session_id=""):
        return (self._entry_from_row(row) for row in history_db.iter_entries(session_id))

    def export_txt(self, fp, session_id=""):
        from core.history_export import export_txt
        return export_txt(self._export_entries(session_id), fp)

    def export_srt(self, fp, session_id=""):
        from core.history_export import export_srt
        return export_srt(self._export_entries(session_id), fp)

    def export_json(self, fp, session_id=""):
        from core.history_export import export_json
        return export_json(self._export_entries(session_id), fp)

    def export_docx(self, fp, session_id=""):
        from core.history_export import export_docx
        return export_docx(self._export_entries(session_id), fp)


history_manager = HistoryManager()
