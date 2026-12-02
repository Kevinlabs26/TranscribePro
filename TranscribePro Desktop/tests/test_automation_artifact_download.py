"""Exercise real automation outputs and reject forged download manifests."""
import json
import os
from pathlib import Path

import pytest

from core.automation import AutomationRunner, resolve_session_artifact
from core.history import Entry, history_manager


@pytest.fixture
def artifact_env(monkeypatch, tmp_path):
    from config import settings
    from core import session_artifacts
    from core.database import history_db

    root = tmp_path / "exports"
    for key, value in {
        "automation_enabled": True,
        "automation_summary_enabled": False,
        "automation_glossary_candidates": False,
        "automation_export_docx": True,
        "automation_export_srt": True,
        "automation_export_dir": str(root),
        "automation_webhook_url": "",
    }.items():
        monkeypatch.setattr(settings, key, value)
    monkeypatch.setattr(session_artifacts, "_PATH", tmp_path / "session_artifacts.json")
    rows = [Entry(session_id="session-1", session_name="Meeting", timestamp="2026-10-04 12:00:00",
                  source_text=f"This is transcript line {i}", start_ms=i * 2000, end_ms=i * 2000 + 1500)
            for i in range(3)]
    monkeypatch.setattr(history_manager, "get_by_session", lambda sid: rows)
    monkeypatch.setattr(history_db, "iter_entries", lambda: iter([
        {"session_id": row.session_id, "session_name": row.session_name} for row in rows
    ]))
    return root, rows


@pytest.mark.asyncio
async def test_resolves_generated_artifacts_and_same_name_sessions(artifact_env, monkeypatch):
    root, rows = artifact_env
    from config import settings
    from core.mt_engine import mt_manager

    async def brief(*args):
        return json.dumps({"summary": "Synthetic meeting", "action_items": []})

    monkeypatch.setattr(mt_manager, "summarize", brief)
    monkeypatch.setattr(settings, "automation_summary_enabled", True)
    monkeypatch.setattr(settings, "automation_glossary_candidates", True)
    runner = AutomationRunner()
    report = await runner.run_for_session("session-1")
    assert report["session_id"] == "session-1"
    for kind in ("docx", "srt", "brief", "terms", "report"):
        path = resolve_session_artifact("session-1", kind)
        assert path.is_file() and path.parent == root.resolve()
        assert path.name.startswith("session-1.")
    first = resolve_session_artifact("session-1", "srt").read_bytes()
    for row in rows:
        row.session_id = "session-2"
        row.source_text = "Second session has the same display name"
    await runner.run_for_session("session-2")
    assert resolve_session_artifact("session-1", "srt").read_bytes() == first
    assert resolve_session_artifact("session-2", "srt").read_bytes() != first


@pytest.mark.parametrize("sid", ["../session-1", "a/b", "a\\b", "C:\\settings", "/settings", "CON", "NUL", "", "a\x00b", "x" * 101])
def test_rejects_unsafe_session_ids(artifact_env, sid):
    with pytest.raises(ValueError, match="session id"):
        resolve_session_artifact(sid, "report")


def test_rejects_unknown_kind_and_missing_artifacts(artifact_env):
    with pytest.raises(ValueError, match="kind"):
        resolve_session_artifact("session-1", "settings")
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "report")


def _report(root, **changes):
    root.mkdir(parents=True, exist_ok=True)
    data = {"session_id": "session-1", "safe_name": "Meeting", "steps": [
        {"step": "export", "ok": True, "files": [str(root / "session-1.Meeting.docx")]}
    ]}
    data.update(changes)
    (root / "session-1.automation.json").write_text(json.dumps(data), encoding="utf-8")
    return data


@pytest.mark.parametrize("kind, filename, step", [
    ("docx", "session-2.Meeting.docx", "export"),
    ("docx", "settings.json", "export"),
    ("docx", "../session-1.Meeting.docx", "export"),
    ("brief", "session-2.brief.json", "meeting_brief"),
    ("terms", "settings.json", "term_candidates"),
])
def test_does_not_follow_forged_report_paths(artifact_env, kind, filename, step):
    root, _ = artifact_env
    _report(root, steps=[{"step": step, "ok": True, "files": [str(root / filename)], "file": str(root / filename)}])
    target = root / filename
    target.write_text("private content", encoding="utf-8")
    # Even the expected path's existence cannot legitimize a forged reference.
    suffix = {"brief": "brief.json", "terms": "terms.json"}.get(kind, f"Meeting.{kind}")
    (root / f"session-1.{suffix}").write_text("expected file", encoding="utf-8")
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", kind)


def test_report_session_must_match_request_and_missing_file_is_not_success(artifact_env):
    root, _ = artifact_env
    _report(root, session_id="session-2")
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "report")
    _report(root)
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "docx")


@pytest.mark.parametrize("linked_name", ["session-1.automation.json", "session-1.Meeting.docx"])
def test_rejects_symbolic_artifact_files(artifact_env, linked_name, monkeypatch):
    root, _ = artifact_env
    _report(root)
    target = root / linked_name
    outside = root.parent / "private.json"
    outside.write_text(target.read_text(encoding="utf-8") if target.exists() else "private", encoding="utf-8")
    target.unlink(missing_ok=True)
    try:
        target.symlink_to(outside)
    except OSError:
        # Windows accounts without SeCreateSymbolicLinkPrivilege still test
        # the rejection branch; use a real symlink when the OS permits it.
        original = Path.is_symlink
        monkeypatch.setattr(Path, "is_symlink", lambda path: path == target or original(path))
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "report" if linked_name.endswith("json") else "docx")


def test_rejects_linked_export_root(artifact_env, monkeypatch):
    root, _ = artifact_env
    _report(root)
    original = Path.is_symlink
    monkeypatch.setattr(Path, "is_symlink", lambda path: path == root or original(path))
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "report")


def test_rejects_hard_linked_artifact(artifact_env):
    root, _ = artifact_env
    _report(root)
    private = root.parent / "private.txt"
    private.write_text("private configuration", encoding="utf-8")
    os.link(private, root / "session-1.Meeting.docx")
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "docx")


def test_legacy_exports_require_unique_history_and_report_ownership(artifact_env, monkeypatch):
    root, _ = artifact_env
    from core.database import history_db

    legacy = root / "Meeting.docx"
    _report(root, steps=[{"step": "export", "ok": True, "files": [str(legacy)]}])
    legacy.write_text("legacy document", encoding="utf-8")
    assert resolve_session_artifact("session-1", "docx") == legacy
    monkeypatch.setattr(history_db, "iter_entries", lambda: iter([
        {"session_id": "session-1", "session_name": "Meeting"},
        {"session_id": "session-2", "session_name": "Meeting"},
    ]))
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "docx")
    monkeypatch.setattr(history_db, "iter_entries", lambda: iter([
        {"session_id": "session-1", "session_name": "Meeting"}
    ]))
    (root / "session-2.automation.json").write_text(json.dumps({"session_id": "session-2", "steps": [
        {"step": "export", "ok": True, "files": [str(legacy)]}
    ]}), encoding="utf-8")
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "docx")


@pytest.mark.asyncio
async def test_failed_export_is_reported_and_successful_sibling_downloads(artifact_env, monkeypatch):
    root, _ = artifact_env
    from core import history_export

    monkeypatch.setattr(history_export, "export_docx", lambda entries, path: False)
    report = await AutomationRunner().run_for_session("session-1")
    export = next(step for step in report["steps"] if step["step"] == "export")
    assert export["ok"] is False and "DOCX" in export["error"]
    assert export["files"] == [str(root.resolve() / "session-1.Meeting.srt")]
    with pytest.raises(FileNotFoundError):
        resolve_session_artifact("session-1", "docx")
    assert resolve_session_artifact("session-1", "srt").is_file()


@pytest.mark.asyncio
async def test_invalid_session_cannot_write_exports(artifact_env):
    root, _ = artifact_env
    with pytest.raises(ValueError):
        await AutomationRunner().run_for_session("../session-1")
    assert not root.exists()
