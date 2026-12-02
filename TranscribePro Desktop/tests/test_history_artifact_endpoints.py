"""Exercise production history and automation downloads through the real API."""
import asyncio
import importlib
import json
import sqlite3
from pathlib import Path
from urllib.parse import unquote

import pytest


@pytest.fixture
def api(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    database = importlib.import_module("core.database")
    history = importlib.import_module("core.history")
    server = importlib.import_module("core.server")
    conn = sqlite3.connect(tmp_path / "history.db", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    monkeypatch.setattr(database, "get_conn", lambda: conn)
    monkeypatch.setattr(database, "ROOT_DIR", tmp_path)
    db = database.HistoryDB()
    monkeypatch.setattr(database, "history_db", db)
    monkeypatch.setattr(history, "history_db", db)
    monkeypatch.setattr(history, "history_manager", history.HistoryManager())
    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-artifact-token")
    client = TestClient(server.app)  # No lifespan: do not start audio or account refresh.
    headers = {"X-TranscribePro-Token": "test-artifact-token"}
    yield client, conn, db, headers
    client.close()
    conn.close()


def test_real_history_api_pages_and_global_export_include_old_records(api):
    client, conn, _, headers = api
    conn.executemany(
        "INSERT INTO history(timestamp, source_text, session_id) VALUES (?, ?, ?)",
        (("2026-01-01 12:00:00", f"source-{i:04d}", "session-1") for i in range(1205)),
    )
    conn.commit()

    first = client.get("/api/history", params={"count": 10000}, headers=headers)
    older = client.get("/api/history", params={"count": 1000, "offset": 1000}, headers=headers)
    assert first.status_code == older.status_code == 200
    assert len(first.json()) == 1000 and len(older.json()) == 205
    assert [row["id"] for row in first.json() + older.json()] == list(range(1205, 0, -1))
    assert older.json()[-1]["source_text"] == "source-0000"
    assert client.get("/api/history?offset=1205", headers=headers).json() == []
    for offset in ("-1", "1.5", "invalid", str(2**63)):
        assert client.get("/api/history", params={"offset": offset}, headers=headers).status_code == 422

    exported = client.get("/api/history/export?fmt=json", headers=headers)
    assert exported.status_code == 200
    assert [row["id"] for row in exported.json()] == list(range(1, 1206))
    assert "attachment" in exported.headers["content-disposition"]
    assert client.get("/api/history").status_code == 401
    assert client.get("/api/history", headers={"X-TranscribePro-Token": "wrong"}).status_code == 401


def test_real_generated_automation_files_download_with_safe_headers(api, tmp_path, monkeypatch):
    from config import settings
    from core.automation import AutomationRunner
    from core.mt_engine import mt_manager

    client, _, db, headers = api
    for name, value in {
        "automation_enabled": True,
        "automation_summary_enabled": False,
        "automation_glossary_candidates": False,
        "automation_export_docx": True,
        "automation_export_srt": True,
        "automation_export_dir": str(tmp_path / "exports"),
        "automation_webhook_url": "",
    }.items():
        monkeypatch.setattr(settings, name, value)

    async def reject_provider_calls(*args, **kwargs):
        pytest.fail("Local exports must not invoke a provider")

    monkeypatch.setattr(mt_manager, "summarize", reject_provider_calls)
    sid = "session-download"
    for i in range(3):
        assert db.add(
            source_text=f"Hello {i}", translated_text=f"你好 {i}",
            session_id=sid, session_name="Review ../ meeting",
            start_ms=i * 2000, end_ms=i * 2000 + 1500,
        )
    report = asyncio.run(AutomationRunner().run_for_session(sid))
    assert report is not None
    assert len(report["steps"]) == 1
    step = report["steps"][0]
    assert step["step"] == "export" and step["ok"] is True
    files = {Path(path).suffix[1:]: Path(path) for path in step["files"]}
    files["report"] = tmp_path / "exports" / f"{sid}.automation.json"
    assert set(files) == {"docx", "srt", "report"}
    assert "你好 0" in files["srt"].read_text(encoding="utf-8")

    for kind, path in files.items():
        url = f"/api/history/session/{sid}/artifact/{kind}"
        response = client.get(url, headers=headers)
        assert response.status_code == 200
        assert response.content == path.read_bytes()
        disposition = response.headers["content-disposition"]
        assert disposition.startswith("attachment; filename=")
        assert unquote(disposition.split("filename*=UTF-8''", 1)[1]) == path.name
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["content-type"].startswith({
            "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "srt": "text/plain",
            "report": "application/json",
        }[kind])
        assert client.get(url).status_code == 401
        assert client.get(url, headers={"X-TranscribePro-Token": "wrong"}).status_code == 401
    assert client.get(f"/api/history/session/{sid}/artifact/report", headers=headers).json() == report
    assert client.get(f"/api/history/session/{sid}/artifact/zip", headers=headers).status_code == 400
    assert client.get("/api/history/session/bad.name/artifact/report", headers=headers).status_code == 400
    missing = client.get("/api/history/session/missing/artifact/report", headers=headers)
    assert missing.status_code == 404 and str(tmp_path) not in missing.text
    files["srt"].unlink()
    assert client.get(f"/api/history/session/{sid}/artifact/srt", headers=headers).status_code == 404

    mismatched = {**report, "session_id": "other-session"}
    files["report"].write_text(json.dumps(mismatched), encoding="utf-8")
    assert client.get(f"/api/history/session/{sid}/artifact/docx", headers=headers).status_code == 404
