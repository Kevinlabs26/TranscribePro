"""Regression test: SQLite connection is reused per thread, not per call."""
from __future__ import annotations

import sqlite3
import sys
import threading
import types
from pathlib import Path

import pytest


def _stub_loguru():
    fake_log = types.ModuleType("loguru")
    fake_log.logger = type(
        "L",
        (),
        {"info": staticmethod(lambda *a, **k: None),
         "warning": staticmethod(lambda *a, **k: None),
         "error": staticmethod(lambda *a, **k: None),
         "debug": staticmethod(lambda *a, **k: None),
         "exception": staticmethod(lambda *a, **k: None),
         "opt": staticmethod(lambda *a, **k: None)},
    )()
    return fake_log


@pytest.fixture
def db(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    # Point DB_PATH at the temp dir so we don't touch the real database.
    sys.modules.setdefault("loguru", _stub_loguru())
    import core.database as db_mod
    monkeypatch.setattr(db_mod, "DB_PATH", tmp_path / "test.db", raising=False)
    # Reset any cached connection from a previous test.
    db_mod._thread_local = threading.local()
    db_mod._all_conns = []
    return db_mod


def test_get_conn_returns_same_object_within_thread(db):
    a = db.get_conn()
    b = db.get_conn()
    assert a is b, "get_conn() must return the cached connection within a thread"


def test_get_conn_returns_distinct_object_across_threads(db):
    main = db.get_conn()
    child_conn_ref: list = []
    def worker():
        child_conn_ref.append(db.get_conn())
    t = threading.Thread(target=worker)
    t.start()
    t.join()
    assert len(child_conn_ref) == 1
    assert child_conn_ref[0] is not main, "each thread must get its own connection"


def test_close_all_closes_every_connection(db):
    a = db.get_conn()
    b_in_thread: list = []
    def worker():
        b_in_thread.append(db.get_conn())
    t = threading.Thread(target=worker)
    t.start()
    t.join()
    b = b_in_thread[0]
    # Both should be alive before close_all.
    assert a is not None and b is not None
    db.close_all()
    # After close_all, the next get_conn() opens a fresh one.
    fresh = db.get_conn()
    assert fresh is not a and fresh is not b


def test_get_conn_creates_parent_dir(db, tmp_path):
    # DB_PATH is already set to tmp_path / test.db by the fixture; we only
    # need to confirm the parent is created. Wipe the parent and try again.
    import shutil
    parent = db.DB_PATH.parent
    if parent.exists():
        shutil.rmtree(parent)
    assert not parent.exists()
    db.get_conn()
    assert parent.exists()


def test_get_conn_uses_wal_mode(db):
    conn = db.get_conn()
    mode = conn.execute("PRAGMA journal_mode").fetchone()[0]
    assert mode.lower() == "wal", f"expected WAL, got {mode}"
