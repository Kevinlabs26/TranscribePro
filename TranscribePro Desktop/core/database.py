"""
TranscribePro - SQLite database layer
Replaces fragile JSON file storage with transactional SQLite.
"""
import sqlite3
import json
import threading
import time
from pathlib import Path
from dataclasses import dataclass, asdict
from datetime import datetime
from loguru import logger
from config import ROOT_DIR

DB_PATH = ROOT_DIR / "data" / "transcribepro.db"

# One SQLite connection per thread, lazily created and reused.
#
# SQLite connections are not safe to share across threads, but opening a
# brand-new connection for every query has a real cost: each open runs the
# three PRAGMAs below, takes a brief write lock on the WAL file, and makes
# us vulnerable to "database is locked" errors when the same thread issues
# many writes in quick succession (e.g. pipeline emitting translation events).
#
# FastAPI dispatches sync endpoints to a thread pool, so every worker thread
# will get its own connection. Threads that exit keep their connection alive
# inside the ThreadLocal until process shutdown closes it via _close_all().
_thread_local = threading.local()
_conn_lock = threading.Lock()
_all_conns: "list[sqlite3.Connection]" = []


def _open_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(
        str(DB_PATH),
        timeout=5.0,
        # check_same_thread=False is fine because we gate access via _thread_local;
        # every conn is only ever touched from the thread that opened it.
        check_same_thread=False,
        isolation_level=None,  # autocommit; we manage transactions explicitly
    )
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.row_factory = sqlite3.Row
    return conn


def get_conn() -> sqlite3.Connection:
    """Return the calling thread's SQLite connection, opening it on first use.

    The connection is reused for the lifetime of the thread, which both
    removes the per-query open cost and prevents concurrent writes from
    different FastAPI worker threads contending on a single connection.
    """
    conn = getattr(_thread_local, "conn", None)
    if conn is None:
        conn = _open_connection()
        _thread_local.conn = conn
        with _conn_lock:
            _all_conns.append(conn)
    return conn


def close_all() -> None:
    """Close every connection opened by `get_conn`. Call at process shutdown."""
    with _conn_lock:
        conns = list(_all_conns)
        _all_conns.clear()
    for c in conns:
        try:
            c.close()
        except Exception:
            pass
    # Also clear the per-thread cache so the next get_conn() on this thread
    # opens a fresh connection instead of returning a closed one.
    _thread_local.conn = None


def migrate():
    """Create tables and migrate from legacy JSON if needed."""
    conn = get_conn()
    try:
        _do_migrate(conn)
    except Exception as e:
        logger.error(f"migrate() failed: {e}")
        # Surface so the daemon startup fails loudly, not silently.
        raise
    # NOTE: do NOT close `conn` here — it's a thread-pool connection that
    # will be reused by every subsequent HistoryDB call on this thread.
    # Use core.database.close_all() at process shutdown to release it.


def _do_migrate(conn) -> None:
    """Run all schema and legacy-JSON migrations against `conn`."""
    conn.executescript("""
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL DEFAULT (datetime('now','localtime')),
                source_text TEXT NOT NULL DEFAULT '',
                translated_text TEXT NOT NULL DEFAULT '',
                source_lang TEXT NOT NULL DEFAULT '',
                target_lang TEXT NOT NULL DEFAULT '',
                direction TEXT NOT NULL DEFAULT '',
                session_id TEXT NOT NULL DEFAULT '',
                session_name TEXT NOT NULL DEFAULT '',
                speaker_id INTEGER NOT NULL DEFAULT 0,
                start_ms INTEGER NOT NULL DEFAULT 0,
                end_ms INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_history_session ON history(session_id);
            CREATE INDEX IF NOT EXISTS idx_history_ts   ON history(timestamp DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS glossary (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source TEXT NOT NULL,
                target TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS stats (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS google_tts_usage (
                month TEXT PRIMARY KEY,
                characters INTEGER NOT NULL
            );

        """)
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(history)").fetchall()}
    if "start_ms" not in columns:
        conn.execute("ALTER TABLE history ADD COLUMN start_ms INTEGER NOT NULL DEFAULT 0")
    if "end_ms" not in columns:
        conn.execute("ALTER TABLE history ADD COLUMN end_ms INTEGER NOT NULL DEFAULT 0")
    if "scene" not in columns:
        conn.execute("ALTER TABLE history ADD COLUMN scene TEXT NOT NULL DEFAULT 'meeting'")
    conn.commit()

    # Migrate legacy history.json if exists
    legacy = ROOT_DIR / "history.json"
    if legacy.exists():
        _migrate_legacy_history(conn, legacy)


def google_tts_characters(month: str) -> int:
    row = get_conn().execute(
        "SELECT characters FROM google_tts_usage WHERE month = ?", (month,)
    ).fetchone()
    return row["characters"] if row else 0


def reserve_google_tts_characters(month: str, count: int, limit: int) -> bool:
    if not 0 < count <= limit:
        return False
    result = get_conn().execute("""
        INSERT INTO google_tts_usage (month, characters) VALUES (?, ?)
        ON CONFLICT(month) DO UPDATE SET characters = characters + excluded.characters
        WHERE characters + excluded.characters <= ?
    """, (month, count, limit))
    return result.rowcount == 1


def _migrate_legacy_history(conn, legacy_path: Path):
    """Import data from legacy history.json, then rename it as backup."""
    try:
        data = json.loads(legacy_path.read_bytes())
        if not isinstance(data, list) or not data:
            legacy_path.rename(legacy_path.with_suffix(".json.migrated"))
            return
        # Wrap the bulk insert in an explicit transaction. We use BEGIN/COMMIT
        # because the connection is in autocommit mode (isolation_level=None),
        # so a stray `conn.commit()` would do nothing for an in-flight INSERT.
        # One transaction = one atomic migration = no half-imported legacy file.
        conn.execute("BEGIN")
        count = 0
        try:
            for entry in data:
                if not isinstance(entry, dict):
                    continue
                conn.execute(
                    """INSERT INTO history (timestamp, source_text, translated_text,
                       source_lang, target_lang, direction, session_id, session_name, speaker_id, start_ms, end_ms)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        entry.get("timestamp", datetime.now().strftime("%Y-%m-%d %H:%M:%S")),
                        entry.get("source_text", ""),
                        entry.get("translated_text", ""),
                        entry.get("source_lang", ""),
                        entry.get("target_lang", ""),
                        entry.get("direction", ""),
                        entry.get("session_id", ""),
                        entry.get("session_name", ""),
                        entry.get("speaker_id", 0),
                        entry.get("start_ms", 0),
                        entry.get("end_ms", 0),
                    )
                )
                count += 1
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise
        legacy_path.rename(legacy_path.with_suffix(".json.migrated"))
        logger.info(f"Migrated {count} history entries from legacy JSON to SQLite.")
    except Exception as e:
        logger.error(f"Legacy migration failed: {e}")


class HistoryDB:
    """SQLite-backed history storage with transactional safety."""

    def __init__(self):
        migrate()
    def add(self, source_text="", translated_text="", source_lang="",
            target_lang="", direction="", session_id="", session_name="",
            speaker_id=0, start_ms=0, end_ms=0, scene="meeting"):
        # Return the inserted row ID so translations can update the saved source.
        conn = get_conn()
        try:
            cursor = conn.execute(
                """INSERT INTO history (timestamp, source_text, translated_text,
                   source_lang, target_lang, direction, session_id, session_name, speaker_id, start_ms, end_ms, scene)
                   VALUES (datetime('now','localtime'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (source_text, translated_text, source_lang, target_lang,
                 direction, session_id, session_name, speaker_id, start_ms, end_ms, scene or "meeting")
            )
            conn.commit()
            return cursor.lastrowid
        except Exception as e:
            logger.error(f"HistoryDB.add failed: {e}")
            try:
                conn.rollback()
            except Exception:
                pass
            return False

    def update_translation(self, entry_id, text):
        conn = get_conn()
        try:
            cursor = conn.execute("UPDATE history SET translated_text = ? WHERE id = ?", (text, entry_id))
            conn.commit()
            return cursor.rowcount == 1
        except Exception as exc:
            logger.error(f"HistoryDB.update_translation failed: {exc}")
            try:
                conn.rollback()
            except Exception:
                pass
            return False

    def get_recent(self, n=50, offset=0):
        # Clamp to a safe range. SQLite rejects n <= 0 with a "LIMIT must
        # be a non-negative integer" error and a runaway n (= 999_999_999)
        # would force a full table scan on a years-old install. Without
        # this guard a malformed /api/history?count=-1 request crashes
        # the daemon's worker thread.
        try:
            n = int(n)
        except (TypeError, ValueError):
            n = 50
        n = max(1, min(n, 1000))
        if type(offset) is not int or not 0 <= offset <= 2**63 - 1:
            raise ValueError("offset must be a non-negative SQLite integer")
        conn = get_conn()
        rows = conn.execute(
            "SELECT * FROM history ORDER BY timestamp DESC, id DESC LIMIT ? OFFSET ?",
            (n, offset),
        ).fetchall()
        return [dict(r) for r in rows]

    def iter_entries(self, session_id=""):
        """Stream all matching entries in chronological order for export."""
        conn = get_conn()
        where = " WHERE session_id = ?" if session_id else ""
        cursor = conn.execute(
            "SELECT * FROM history" + where + " ORDER BY timestamp ASC, id ASC",
            (session_id,) if session_id else (),
        )
        try:
            while rows := cursor.fetchmany(500):
                for row in rows:
                    yield dict(row)
        finally:
            cursor.close()

    def clear(self):
        conn = get_conn()
        conn.execute("DELETE FROM history")
        conn.commit()

    def rename_session(self, session_id, new_name):
        conn = get_conn()
        conn.execute(
            "UPDATE history SET session_name = ? WHERE session_id = ?",
            (new_name, session_id)
        )
        conn.commit()

    def speaker_counts(self, session_id: str):
        conn = get_conn()
        rows = conn.execute(
            """SELECT speaker_id, COUNT(*) AS count
               FROM history
               WHERE session_id = ? AND speaker_id > 0
               GROUP BY speaker_id
               ORDER BY speaker_id""",
            (session_id,),
        ).fetchall()
        return [dict(r) for r in rows]

    def remapper_speaker(self, session_id: str, from_id: int, to_id: int) -> int:
        """Remap speaker_id within a session. Returns rows updated."""
        if int(from_id) == int(to_id):
            return 0
        conn = get_conn()
        try:
            cur = conn.execute(
                "UPDATE history SET speaker_id = ? WHERE session_id = ? AND speaker_id = ?",
                (int(to_id), session_id, int(from_id)),
            )
            conn.commit()
            return int(cur.rowcount or 0)
        except Exception as e:
            logger.error(f"HistoryDB.remapper_speaker failed: {e}")
            try:
                conn.rollback()
            except Exception:
                pass
            return 0

    def get_sessions(self):
        conn = get_conn()
        rows = conn.execute(
            """SELECT session_id, session_name, COUNT(*) as count,
                      MAX(timestamp) as last_ts
               FROM history GROUP BY session_id
               ORDER BY last_ts DESC LIMIT 50"""
        ).fetchall()
        return [dict(r) for r in rows]

    def get_session_entry(self, session_id, entry_id):
        row = get_conn().execute(
            "SELECT * FROM history WHERE id = ? AND session_id = ?", (entry_id, session_id)
        ).fetchone()
        return dict(row) if row is not None else None

    def get_by_session(self, session_id):
        conn = get_conn()
        rows = conn.execute(
            "SELECT * FROM history WHERE session_id = ? ORDER BY timestamp ASC, id ASC",
            (session_id,)
        ).fetchall()
        return [dict(r) for r in rows]

    def get_session_resume_meta(self, session_id):
        if not session_id:
            return None
        row = get_conn().execute(
            """SELECT session_id, session_name, scene,
                      COUNT(*) AS entry_count,
                      COALESCE(MAX(end_ms), 0) AS max_end_ms
               FROM history WHERE session_id = ?""",
            (session_id,),
        ).fetchone()
        if row is None or int(row["entry_count"] or 0) <= 0:
            return None
        return dict(row)


history_db = HistoryDB()
