"""Isolated SQLite storage layer for Phrasebook categories and phrases."""

import os
from pathlib import Path
import re
import sqlite3
import threading
from typing import Any, Dict, List, Optional

from config import DATA_DIR
from core.phrases.batch_ops import batch_delete_phrase_rows, batch_update_phrase_rows

_CTRL_RE = re.compile(r"[\x00-\x1f\x7f]+")
MAX_PHRASE_TEXT_CHARS = 2000


def _clean_text(value: Any, max_len: int) -> str:
    return _CTRL_RE.sub(" ", str(value or "")).strip()[:max_len]


def _default_db_path() -> Path:
    override = os.environ.get("TRANSCRIBEPRO_DATA_DIR")
    base = Path(override).resolve() if override else DATA_DIR
    return base / "data" / "phrases.db"


class PhraseStore:
    """Thread-safe SQLite store for user-defined phrase categories and scripts."""

    def __init__(self, db_path: Optional[Path] = None):
        self._explicit_path = Path(db_path) if db_path else None
        self._local = threading.local()
        self._lock = threading.Lock()
        self._conns: List[sqlite3.Connection] = []

    def _resolve_path(self) -> Path:
        return self._explicit_path or _default_db_path()

    def _get_conn(self) -> sqlite3.Connection:
        path = self._resolve_path()
        cached_path = getattr(self._local, "db_path", None)
        conn = getattr(self._local, "conn", None)
        if conn is not None and cached_path == path:
            return conn
        path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(path), timeout=5.0, check_same_thread=False)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=5000")
        conn.row_factory = sqlite3.Row
        self._init_schema(conn)
        self._local.conn = conn
        self._local.db_path = path
        with self._lock:
            self._conns.append(conn)
        return conn

    @staticmethod
    def _init_schema(conn: sqlite3.Connection) -> None:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS phrase_categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE TABLE IF NOT EXISTS phrases (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER REFERENCES phrase_categories(id) ON DELETE SET NULL,
                step_group TEXT NOT NULL DEFAULT '',
                source_text TEXT NOT NULL DEFAULT '',
                target_text TEXT NOT NULL DEFAULT '',
                target_lang TEXT NOT NULL DEFAULT 'fr',
                favorite INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL DEFAULT 0,
                use_count INTEGER NOT NULL DEFAULT 0,
                custom_audio_path TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE INDEX IF NOT EXISTS idx_phrases_category ON phrases(category_id);
        """)
        conn.commit()

    def close_all(self) -> None:
        with self._lock:
            conns = list(self._conns)
            self._conns.clear()
        for conn in conns:
            try:
                conn.close()
            except Exception:
                pass
        self._local.conn = None
        self._local.db_path = None

    def list_categories(self) -> List[Dict[str, Any]]:
        rows = self._get_conn().execute("""
            SELECT c.id, c.name, c.sort_order, COUNT(p.id) AS phrase_count
            FROM phrase_categories c
            LEFT JOIN phrases p ON p.category_id = c.id
            GROUP BY c.id
            ORDER BY c.sort_order ASC, c.id ASC
        """).fetchall()
        return [dict(row) for row in rows]

    def create_category(self, name: str) -> Dict[str, Any]:
        clean = _clean_text(name, 60)
        if not clean:
            raise ValueError("Category name cannot be empty.")
        conn = self._get_conn()
        existing = conn.execute("SELECT id, name, sort_order FROM phrase_categories WHERE name = ?", (clean,)).fetchone()
        if existing:
            return {**dict(existing), "phrase_count": 0}
        max_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM phrase_categories").fetchone()[0]
        cur = conn.execute("INSERT INTO phrase_categories (name, sort_order) VALUES (?, ?)", (clean, max_order + 1))
        conn.commit()
        return {"id": cur.lastrowid, "name": clean, "sort_order": max_order + 1, "phrase_count": 0}

    def rename_category(self, category_id: int, name: str) -> Optional[Dict[str, Any]]:
        clean = _clean_text(name, 60)
        if not clean:
            raise ValueError("Category name cannot be empty.")
        conn = self._get_conn()
        try:
            cur = conn.execute("UPDATE phrase_categories SET name = ? WHERE id = ?", (clean, category_id))
            conn.commit()
        except sqlite3.IntegrityError as exc:
            conn.rollback()
            raise ValueError("Category name already exists.") from exc
        if cur.rowcount == 0:
            return None
        row = conn.execute("""
            SELECT c.id, c.name, c.sort_order, COUNT(p.id) AS phrase_count
            FROM phrase_categories c LEFT JOIN phrases p ON p.category_id = c.id
            WHERE c.id = ? GROUP BY c.id
        """, (category_id,)).fetchone()
        return dict(row) if row else None

    @staticmethod
    def _normalize_id_list(ids: List[int]) -> List[int]:
        seen = set()
        result: List[int] = []
        for raw in ids or []:
            if isinstance(raw, int) and not isinstance(raw, bool) and raw > 0 and raw not in seen:
                seen.add(raw)
                result.append(raw)
        return result

    def reorder_categories(self, ordered_ids: List[int]) -> int:
        valid = self._normalize_id_list(ordered_ids)
        if not valid:
            return 0
        conn = self._get_conn()
        for idx, cid in enumerate(valid, start=1):
            conn.execute("UPDATE phrase_categories SET sort_order = ? WHERE id = ?", (idx, cid))
        conn.commit()
        return len(valid)

    def delete_category(self, category_id: int) -> bool:
        conn = self._get_conn()
        cur = conn.execute("DELETE FROM phrase_categories WHERE id = ?", (category_id,))
        conn.commit()
        return cur.rowcount > 0

    def list_phrases(
        self,
        *,
        category_id: Optional[int] = None,
        target_lang: str = "",
        favorite_only: bool = False,
        query: str = "",
    ) -> List[Dict[str, Any]]:
        clauses: List[str] = []
        params: List[Any] = []
        if category_id is not None:
            clauses.append("p.category_id = ?")
            params.append(category_id)
        if target_lang:
            clauses.append("LOWER(p.target_lang) = ?")
            params.append(target_lang.strip().lower())
        if favorite_only:
            clauses.append("p.favorite = 1")
        if query:
            like = f"%{query.strip()}%"
            clauses.append("(p.source_text LIKE ? OR p.target_text LIKE ? OR p.step_group LIKE ?)")
            params.extend([like, like, like])
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"""
            SELECT p.*, COALESCE(c.name, '') AS category_name
            FROM phrases p
            LEFT JOIN phrase_categories c ON c.id = p.category_id
            {where}
            ORDER BY p.sort_order ASC, p.id ASC
        """
        return [self._row_dict(r) for r in self._get_conn().execute(sql, params).fetchall()]

    @staticmethod
    def _row_dict(row: sqlite3.Row) -> Dict[str, Any]:
        item = dict(row)
        item["favorite"] = bool(item.get("favorite"))
        return item

    def get_phrase(self, phrase_id: int) -> Optional[Dict[str, Any]]:
        row = self._get_conn().execute("""
            SELECT p.*, COALESCE(c.name, '') AS category_name
            FROM phrases p LEFT JOIN phrase_categories c ON c.id = p.category_id
            WHERE p.id = ?
        """, (phrase_id,)).fetchone()
        return self._row_dict(row) if row else None

    def create_phrase(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        source = _clean_text(payload.get("source_text"), MAX_PHRASE_TEXT_CHARS)
        target = _clean_text(payload.get("target_text"), MAX_PHRASE_TEXT_CHARS)
        if not source and not target:
            raise ValueError("Source or target text is required.")
        cat_id = payload.get("category_id")
        cat_id = int(cat_id) if cat_id not in (None, "", 0) else None
        step = _clean_text(payload.get("step_group"), 80)
        lang = _clean_text(payload.get("target_lang") or "fr", 20) or "fr"
        fav = 1 if payload.get("favorite") else 0
        conn = self._get_conn()
        max_order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM phrases").fetchone()[0]
        try:
            cur = conn.execute(
                """INSERT INTO phrases (category_id, step_group, source_text, target_text, target_lang, favorite, sort_order)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (cat_id, step, source, target, lang, fav, max_order + 1),
            )
            conn.commit()
        except sqlite3.IntegrityError as exc:
            conn.rollback()
            raise ValueError("Invalid or duplicate phrase category.") from exc
        return self.get_phrase(int(cur.lastrowid)) or {}

    def update_phrase(self, phrase_id: int, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        current = self.get_phrase(phrase_id)
        if current is None:
            return None
        cat_raw = payload.get("category_id", current["category_id"])
        cat_id = int(cat_raw) if cat_raw not in (None, "", 0) else None
        source = _clean_text(payload.get("source_text", current["source_text"]), MAX_PHRASE_TEXT_CHARS)
        target = _clean_text(payload.get("target_text", current["target_text"]), MAX_PHRASE_TEXT_CHARS)
        if not source and not target:
            raise ValueError("Source or target text is required.")
        step = _clean_text(payload.get("step_group", current["step_group"]), 80)
        lang = _clean_text(payload.get("target_lang", current["target_lang"]) or "fr", 20) or "fr"
        fav = 1 if payload.get("favorite", current["favorite"]) else 0
        conn = self._get_conn()
        try:
            conn.execute(
                """UPDATE phrases SET category_id=?, step_group=?, source_text=?, target_text=?,
                   target_lang=?, favorite=?, updated_at=datetime('now','localtime') WHERE id=?""",
                (cat_id, step, source, target, lang, fav, phrase_id),
            )
            conn.commit()
        except sqlite3.IntegrityError as exc:
            conn.rollback()
            raise ValueError("Invalid or duplicate phrase category.") from exc
        return self.get_phrase(phrase_id)

    def delete_phrase(self, phrase_id: int) -> bool:
        conn = self._get_conn()
        cur = conn.execute("DELETE FROM phrases WHERE id = ?", (phrase_id,))
        conn.commit()
        return cur.rowcount > 0

    def batch_delete_phrases(self, ids: List[int]) -> int:
        return batch_delete_phrase_rows(self._get_conn(), ids)

    def batch_update_phrases(
        self,
        ids: List[int],
        *,
        update_category: bool = False,
        category_id: Optional[int] = None,
        favorite: Optional[bool] = None,
    ) -> int:
        conn = self._get_conn()
        try:
            return batch_update_phrase_rows(
                conn,
                ids,
                update_category=update_category,
                category_id=category_id,
                favorite=favorite,
            )
        except sqlite3.IntegrityError as exc:
            conn.rollback()
            raise ValueError("Invalid or duplicate phrase category.") from exc

    def reorder_phrases(self, ordered_ids: List[int]) -> int:
        valid = self._normalize_id_list(ordered_ids)
        if not valid:
            return 0
        conn = self._get_conn()
        for idx, pid in enumerate(valid, start=1):
            conn.execute("UPDATE phrases SET sort_order = ? WHERE id = ?", (idx, pid))
        conn.commit()
        return len(valid)

    def clear_all(self) -> None:
        conn = self._get_conn()
        conn.execute("DELETE FROM phrases")
        conn.execute("DELETE FROM phrase_categories")
        conn.commit()

    def increment_use_count(self, phrase_id: int) -> None:
        conn = self._get_conn()
        conn.execute("UPDATE phrases SET use_count = use_count + 1 WHERE id = ?", (phrase_id,))
        conn.commit()


phrase_store = PhraseStore()
