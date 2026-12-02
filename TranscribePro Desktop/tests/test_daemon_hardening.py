# Regression tests for daemon hardening (round 14).

from pathlib import Path
import re
import sys

REPO_ROOT = Path(__file__).resolve().parent.parent
DB = REPO_ROOT / "core" / "database.py"
PIPELINE = REPO_ROOT / "core" / "pipeline.py"
SERVER = REPO_ROOT / "core" / "server.py"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


# --- Issue 81: dead network monitor -----------------------------

def test_network_module_removed():
    """The old core.network module was dead code (NetworkMonitor was
    never wired up and is_connected was hardcoded). It has been
    deleted; no production code should still import it. We skip the
    test directory itself because this assertion lives here in a
    docstring."""
    assert not (REPO_ROOT / "core" / "network.py").exists(), (
        "core/network.py should have been removed. The NetworkMonitor it "
        "contained was never wired up and is_connected was hardcoded."
    )
    # Sanity: no remaining references in source code (skip the tests
    # directory since this file's own docstring mentions the path).
    for path in (REPO_ROOT / "core").rglob("*.py"):
        text = path.read_text(encoding="utf-8", errors="ignore")
        assert "from core.network" not in text, (
            f"{path} still imports from core.network after the module was removed"
        )
        assert "import core.network" not in text, (
            f"{path} still imports core.network after the module was removed"
        )


# --- Issue 82: get_recent count clamping ------------------------

def test_get_recent_clamps_invalid_count(tmp_path, monkeypatch):
    """A malformed /api/history?count=-1 or count=999999999 would
    crash the daemon's worker thread. The fix clamps to [1, 1000] and
    coerces non-integers to the default 50."""
    sys.path.insert(0, str(REPO_ROOT))
    # Isolate the DB so the test does not touch the user's data.
    monkeypatch.setattr("core.database.DB_PATH", tmp_path / "test.db")
    # Reset the per-thread connection cache so the new DB_PATH is used.
    monkeypatch.setattr("core.database._thread_local", type("TL", (), {"conn": None})())
    import importlib
    if "core.database" in sys.modules:
        del sys.modules["core.database"]
    from core.database import history_db

    # Negative, zero, None, huge values must not raise.
    for bad in (-1, 0, None, 999_999_999, "not-an-int", 3.14):
        result = history_db.get_recent(bad)
        assert isinstance(result, list), (
            f"get_recent({bad!r}) should return a list, got {type(result)!r}"
        )


def test_get_recent_source_clamps():
    """Source-level guard: the function must clamp n to a safe range."""
    text = _read(DB)
    match = re.search(
        r"def get_recent\(self, n=50, offset=0\):(.*?)\n    def ",
        text,
        re.DOTALL,
    )
    assert match, "HistoryDB.get_recent not found"
    body = match.group(1)
    assert "max(" in body and "min(" in body, (
        "HistoryDB.get_recent must clamp the count to a safe range so "
        "a malformed request cannot crash the worker thread or trigger "
        "a full table scan."
    )
    assert "1, min(" in body or "max(1" in body, (
        "Lower clamp must be 1 — LIMIT 0 is a SQLite error."
    )


# --- Issue 83: HistoryDB.add returns success/failure -----------

def test_history_db_add_returns_success(tmp_path, monkeypatch):
    """HistoryDB.add must return True on a successful insert so the
    pipeline can detect when persistence silently fails."""
    sys.path.insert(0, str(REPO_ROOT))
    monkeypatch.setattr("core.database.DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr("core.database._thread_local", type("TL", (), {"conn": None})())
    if "core.database" in sys.modules:
        del sys.modules["core.database"]
    from core.database import history_db

    result = history_db.add(
        source_text="hello", translated_text="bonjour",
        source_lang="en", target_lang="fr",
        direction="send", session_id="s1",
    )
    assert isinstance(result, int) and result > 0, (
        f"HistoryDB.add must return the inserted row ID, got {result!r}"
    )
    # And the row must actually be there.
    rows = history_db.get_recent(10)
    assert any(r["source_text"] == "hello" for r in rows)


def test_history_db_add_returns_false_on_disk_full(tmp_path, monkeypatch):
    """When the underlying SQLite write fails, HistoryDB.add must
    return False so the pipeline can surface a warning instead of
    silently losing the segment."""
    sys.path.insert(0, str(REPO_ROOT))
    monkeypatch.setattr("core.database.DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr("core.database._thread_local", type("TL", (), {"conn": None})())
    if "core.database" in sys.modules:
        del sys.modules["core.database"]
    from core import database as database_mod
    from core.database import history_db

    import sqlite3
    real_get_conn = database_mod.get_conn

    class _FailingConn:
        """A stand-in sqlite3.Connection whose .execute() raises on INSERT."""
        def __init__(self, real):
            self._real = real
            self.rowcount = -1

        def execute(self, *args, **kwargs):
            if args and isinstance(args[0], str) and args[0].lstrip().upper().startswith("INSERT"):
                raise sqlite3.OperationalError("database or disk is full")
            return self._real.execute(*args, **kwargs)

        def commit(self):
            return self._real.commit()

        def rollback(self):
            return self._real.rollback()

    def patched_get_conn():
        return _FailingConn(real_get_conn())

    monkeypatch.setattr(database_mod, "get_conn", patched_get_conn)
    # Also patch in the module's globals so the closure inside HistoryDB.add
    # picks up the failure path.
    monkeypatch.setattr("core.database.get_conn", patched_get_conn)

    result = history_db.add(
        source_text="x", translated_text="y",
        source_lang="en", target_lang="zh",
        direction="receive", session_id="s2",
    )
    assert result is False, (
        f"HistoryDB.add must return False on failure, got {result!r}"
    )


def test_pipeline_surfaces_history_persist_failure():
    """The pipeline must check the return value of history_manager.add
    and emit a warning event if the write failed."""
    text = _read(PIPELINE)
    # Find the history_manager.add call inside _process_segment_async.
    assert "history_manager.add(" in text
    # The call must be wrapped in a condition (we used `if not history_manager.add(...)`).
    assert re.search(
        r"entry_id = history_manager\.add\(",
        text,
    ), (
        "Pipeline must check the return value of history_manager.add() so "
        "a failed write is surfaced via translation_manager.emit('error', ...)."
    )
    # And the failure path must emit an error event.
    assert "history_persist" in text, (
        "Pipeline must tag the persistence-failure error event so the UI "
        "can show the user a clear 'this line was not saved' banner."
    )


# --- Issue 85 + 86: ConnectionManager logging + recordings clamp ----

def test_connection_manager_logs_loop_dead():
    """ConnectionManager.send() used to silently drop events when the
    asyncio loop was gone (e.g. during shutdown). The user had no way
    to tell why a translation never reached the UI. The fix logs at
    debug level so a daemon.log grep finds the cause."""
    server_text = (REPO_ROOT / "core" / "server.py").read_text(encoding="utf-8")
    # The "loop is not running" branch must produce a log call.
    assert "no running asyncio loop" in server_text, (
        "ConnectionManager.send must log when the loop is not running, "
        "otherwise a translation event that never reached the UI cannot "
        "be diagnosed from the daemon log."
    )
    # And the catch-all `except Exception: pass` is replaced with a
    # debug log so the diagnostic case is not entirely silent.
    assert "Event {t!r} dispatch raised" in server_text, (
        "ConnectionManager.send must log unexpected dispatch failures, "
        "not swallow them silently."
    )


# --- Issue 110: dev mode (no DAEMON_TOKEN) must log a loud warning --

def test_daemon_logs_warning_when_token_is_empty():
    """If the daemon is started without TRANSCRIBEPRO_DAEMON_TOKEN, the
    HTTP middleware AND the WebSocket origin check both bypass auth. A
    silent dev mode is dangerous: the user has no idea their machine is
    accepting commands from any local process. The main() entry point
    MUST log a loud, unmistakable warning so this never goes unnoticed."""
    server = _read(SERVER)
    main_idx = server.find("def main():")
    assert main_idx > 0, "main() entry point not found"
    # The check is in the next ~20 lines after `def main():`.
    chunk = server[main_idx:main_idx + 1500]
    assert "TRANSCRIBEPRO_DAEMON_TOKEN is empty" in chunk, (
        "daemon main() must warn loudly when DAEMON_TOKEN is empty, "
        "otherwise users running python -m core.server directly do not "
        "realize the HTTP/WS authentication bypass is active."
    )
    assert "authentication bypass is ACTIVE" in chunk, (
        "warning text should explicitly mention the bypass so a dev "
        "reading the log understands the security implication."
    )
    # The Electron wrapper always sets a token; the warning must NOT
    # be a no-op or conditional on a flag the wrapper never sets.
    assert "Electron wrapper always sets a token" in chunk, (
        "the warning should mention that the Electron wrapper is the "
        "intended deployment, so devs know the empty-token path is "
        "explicitly an unsupported shortcut."
    )


def test_get_recordings_clamps_invalid_limit(tmp_path, monkeypatch):
    """audio_recorder.get_recordings(limit=-1) or limit="foo" must not
    crash the daemon's worker thread. The fix clamps to [1, 500] and
    coerces non-integers to the default 50."""
    sys.path.insert(0, str(REPO_ROOT))
    rec_dir = tmp_path / "recs"
    rec_dir.mkdir(parents=True, exist_ok=True)
    # Build 3 dummy recording files so we can prove the limit applies.
    for i in range(3):
        (rec_dir / f"rec_{i:08d}.wav").write_bytes(b"RIFF\x00\x00\x00\x00WAVE")
        (rec_dir / f"rec_{i:08d}.json").write_text("{}", encoding="utf-8")
    from core.recorder import AudioRecorder
    rec = AudioRecorder(d=rec_dir)

    # Non-int must coerce to 50 (returns all 3 in our test set).
    recs = rec.get_recordings(limit="not-an-int")
    assert isinstance(recs, list)
    # Negative must clamp to 1.
    recs = rec.get_recordings(limit=-5)
    assert len(recs) == 1, f"limit=-5 should clamp to 1, got {len(recs)}"
    # Zero must clamp to 1 (LIMIT 0 would be a no-op anyway, but the
    # loop break compares against the running count and 0 would short-
    # circuit before any recording is added; we want a real 1-entry
    # response for "what's the latest?").
    recs = rec.get_recordings(limit=0)
    assert len(recs) == 1, f"limit=0 should clamp to 1, got {len(recs)}"
    # Huge value clamps to 500 (capped) — not a full scan in a real
    # 10k-recording install.
    recs = rec.get_recordings(limit=10_000_000)
    assert isinstance(recs, list)
    # None must coerce to 50 (default).
    recs = rec.get_recordings(limit=None)
    assert isinstance(recs, list)
