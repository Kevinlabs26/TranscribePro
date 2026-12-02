"""Historical pages and complete exports use isolated SQLite data."""
import importlib
import json
import sqlite3

import pytest


@pytest.fixture
def history(tmp_path, monkeypatch):
    database = importlib.import_module("core.database")
    history_module = importlib.import_module("core.history")
    conn = sqlite3.connect(tmp_path / "history.db")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.row_factory = sqlite3.Row
    monkeypatch.setattr(database, "get_conn", lambda: conn)
    monkeypatch.setattr(database, "ROOT_DIR", tmp_path)
    db = database.HistoryDB()
    monkeypatch.setattr(history_module, "history_db", db)
    conn.executemany(
        """INSERT INTO history
           (timestamp, source_text, translated_text, session_id, start_ms, end_ms)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (
            (f"2026-01-0{1 + i // 600} 12:00:00", f"source-{i:04d}",
             f"译文-{i:04d}", f"session-{i % 2}", i * 1000, i * 1000 + 900)
            for i in range(1205)
        ),
    )
    conn.commit()
    yield db, history_module.HistoryManager()
    conn.close()


def test_history_pages_cover_old_records_with_stable_timestamp_ties(history):
    db, manager = history
    first = db.get_recent(10000)
    assert len(first) == 1000
    assert [row["id"] for row in first] == list(range(1205, 205, -1))
    older = db.get_recent(1000, offset=1000)
    assert [row["id"] for row in older] == list(range(205, 0, -1))
    assert db.get_recent(1000, offset=1205) == []
    assert len(db.get_recent()) == 50
    assert manager.get_recent(1, offset=1000)[0].source_text == "source-0204"
    assert manager.get_recent(1, offset=1000)[0].id == 205
    rows = [row for offset in range(0, 1205, 250) for row in db.get_recent(250, offset)]
    assert [row["id"] for row in rows] == list(range(1205, 0, -1))
    for invalid in (-1, None, "1", 1.5, True, 2**63):
        with pytest.raises(ValueError, match="offset"):
            db.get_recent(offset=invalid)


def test_export_iterator_keeps_a_snapshot_when_recording_adds_new_history(history, tmp_path):
    db, _ = history
    entries = db.iter_entries()
    first = next(entries)
    with sqlite3.connect(tmp_path / "history.db") as writer:
        writer.execute(
            "INSERT INTO history(timestamp, source_text) VALUES (?, ?)",
            ("2026-01-04 12:00:00", "added-during-export"),
        )
    assert [row["id"] for row in [first, *entries]] == list(range(1, 1206))
    assert db.get_recent(1)[0]["source_text"] == "added-during-export"


@pytest.mark.parametrize("fmt", ["txt", "srt", "json", "docx"])
def test_complete_history_export_includes_more_than_1000_entries(history, tmp_path, fmt):
    _, manager = history
    path = tmp_path / f"all.{fmt}"
    assert getattr(manager, f"export_{fmt}")(path)
    if fmt == "json":
        rows = json.loads(path.read_text(encoding="utf-8"))
        assert len(rows) == 1205
        assert [row["source_text"] for row in rows] == [f"source-{i:04d}" for i in range(1205)]
    elif fmt == "docx":
        from docx import Document
        text = "\n".join(paragraph.text for paragraph in Document(path).paragraphs)
        assert text.count("Original: source-") == 1205
    else:
        text = path.read_text(encoding="utf-8")
        assert text.count("source-") == 1205
        if fmt == "srt":
            assert text.count(" --> ") == 1205
    if fmt != "json":
        assert "source-0000" in text and "source-1204" in text
        assert text.index("source-0000") < text.index("source-1204")


def test_session_export_and_empty_iterables_keep_existing_format_behavior(history, tmp_path):
    _, manager = history
    session_path = tmp_path / "session.json"
    assert manager.export_json(session_path, session_id="session-1")
    rows = json.loads(session_path.read_text(encoding="utf-8"))
    assert len(rows) == 602
    assert all(row["session_id"] == "session-1" for row in rows)
    assert rows[0]["source_text"] == "source-0001"
    assert rows[-1]["source_text"] == "source-1203"

    assert manager.export_txt(tmp_path / "empty.txt", session_id="missing")
    assert not manager.export_srt(tmp_path / "empty.srt", session_id="missing")
    assert manager.export_json(tmp_path / "empty.json", session_id="missing")
    assert json.loads((tmp_path / "empty.json").read_text(encoding="utf-8")) == []
    assert manager.export_docx(tmp_path / "empty.docx", session_id="missing")
    from docx import Document
    assert "No transcript entries." in "\n".join(
        paragraph.text for paragraph in Document(tmp_path / "empty.docx").paragraphs
    )
