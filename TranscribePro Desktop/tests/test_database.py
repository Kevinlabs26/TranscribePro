"""
Test SQLite database layer.
"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.database import history_db, get_conn


def test_db_tables_exist():
    """SQLite tables created after migrate()"""
    conn = get_conn()
    # NOTE: do NOT call conn.close() here — the connection is now thread-pooled
    # (see core.database.get_conn). Closing it would break every subsequent
    # test in this module because they reuse the same pooled connection.
    tables = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).fetchall()
    names = [r["name"] for r in tables]
    assert "history" in names, f"Expected history table, got {names}"
    assert "settings" in names
    assert "glossary" in names
    history_columns = [r["name"] for r in conn.execute("PRAGMA table_info(history)").fetchall()]
    assert "start_ms" in history_columns
    assert "end_ms" in history_columns


def test_history_add_and_retrieve():
    """Add an entry and retrieve it"""
    sid = "test-session-db-1"
    history_db.add(
        source_text="hello world",
        translated_text="你好世界",
        source_lang="en",
        target_lang="zh",
        direction="receive",
        session_id=sid,
        session_name="Test Session",
        speaker_id=1,
        start_ms=1250,
        end_ms=3750,
    )
    recent = history_db.get_recent(100)
    match = [e for e in recent if isinstance(e, dict) and e.get("session_id") == sid]
    assert len(match) >= 1, f"Expected entry with session_id={sid} in {len(recent)} recent entries"
    assert match[0]["source_text"] == "hello world"
    assert match[0]["start_ms"] == 1250
    assert match[0]["end_ms"] == 3750


def test_history_session_group():
    """get_sessions returns session groupings"""
    sessions = history_db.get_sessions()
    ids = [s["session_id"] for s in sessions]
    assert "test-session-db-1" in ids


def test_clear_is_idempotent():
    """Calling clear multiple times doesn't error"""
    history_db.add(source_text="temp")
    history_db.clear()
    history_db.clear()  # second call
    assert True


def test_history_manager_returns_persistence_result(monkeypatch):
    """The pipeline must receive SQLite's success/failure result."""
    import core.history as history_module

    monkeypatch.setattr(history_module.history_db, "add", lambda **_kwargs: True)
    assert history_module.history_manager.add(source_text="hello") is True
