"""
Tests for the post-session automation recipe runner (core/automation.py).

Covers the guardrails that make unattended runs safe:
- master switch default OFF -> hard no-op
- exactly one LLM call per run; local steps keep working if it fails
- transcript char cap enforced before any provider call
- per-session dedup (double-stop must not double-run)
- artifacts written atomically into the configured export dir
"""
import asyncio
import json

import pytest

from core.automation import AutomationRunner
from core.history import Entry


BRIEF_JSON = json.dumps({
    "summary": "Team sync about launch.",
    "decisions": [{"text": "Ship Friday", "timestamp_ms": 0, "evidence": ""}],
    "action_items": [
        {"text": "Send invoice", "timestamp_ms": 0, "evidence": "",
         "owner": "Alex", "due_date": ""}
    ],
    "risks": [],
    "open_questions": [],
})


def _entries(n=5, session_id="20260809_120000"):
    out = []
    for i in range(n):
        out.append(Entry(
            timestamp=f"2026-08-09 12:0{i}:00",
            source_text=f"Please review the quarterly report item {i}",
            translated_text=f"请审阅季度报告第 {i} 项",
            source_lang="en", target_lang="zh",
            direction="receive", session_id=session_id,
            session_name="Meeting 20260809_120000",
            speaker_id=1 if i % 2 == 0 else 2,
            start_ms=i * 2000, end_ms=i * 2000 + 1500,
            scene="meeting",
        ))
    return out


def _enable_settings(monkeypatch, tmp_path, **overrides):
    from config import settings
    defaults = {
        "automation_enabled": True,
        "automation_summary_enabled": True,
        "automation_glossary_candidates": True,
        "automation_export_docx": True,
        "automation_export_srt": True,
        "automation_export_dir": str(tmp_path / "exports"),
        "automation_webhook_url": "",
        "automation_max_transcript_chars": 20000,
    }
    defaults.update(overrides)
    for k, v in defaults.items():
        monkeypatch.setattr(settings, k, v)
    return settings


def _fake_history(monkeypatch, entries):
    from core import history as history_mod
    monkeypatch.setattr(history_mod.history_manager, "get_by_session", lambda sid: entries)


@pytest.mark.asyncio
async def test_disabled_is_hard_noop(monkeypatch, tmp_path):
    _enable_settings(monkeypatch, tmp_path, automation_enabled=False)
    _fake_history(monkeypatch, _entries())
    runner = AutomationRunner()
    assert await runner.run_for_session("20260809_120000") is None


@pytest.mark.asyncio
async def test_webhook_failure_does_not_persist_credential_url(monkeypatch, tmp_path):
    from core import automation

    url = "https://hooks.example.test/fixture-token"
    _enable_settings(monkeypatch, tmp_path, automation_webhook_url=url,
                     automation_summary_enabled=False, automation_glossary_candidates=False,
                     automation_export_docx=False, automation_export_srt=False)
    _fake_history(monkeypatch, _entries())

    def reject_fixture(endpoint):
        raise ValueError(f"failed to use {endpoint}")

    monkeypatch.setattr(automation, "_validate_webhook_url", reject_fixture)
    report = await AutomationRunner().run_for_session("20260809_120000")
    webhook = next(step for step in report["steps"] if step["step"] == "webhook")
    assert webhook["ok"] is False
    assert webhook["error"] == "Webhook request failed (ValueError)"
    assert url not in (tmp_path / "exports/20260809_120000.automation.json").read_text(encoding="utf-8")


@pytest.mark.asyncio
async def test_happy_path_runs_all_steps(monkeypatch, tmp_path):
    settings = _enable_settings(monkeypatch, tmp_path)
    _fake_history(monkeypatch, _entries())

    calls = []
    from core.mt_engine import mt_manager

    async def fake_summarize(transcript, mode="meeting"):
        calls.append((transcript, mode))
        return BRIEF_JSON

    monkeypatch.setattr(mt_manager, "summarize", fake_summarize)

    runner = AutomationRunner()
    report = await runner.run_for_session("20260809_120000")
    assert report is not None

    # Exactly one LLM call, in meeting_brief mode.
    assert len(calls) == 1 and calls[0][1] == "meeting_brief"

    out = tmp_path / "exports"
    names = {p.name for p in out.iterdir()}
    assert "20260809_120000.brief.json" in names
    assert "20260809_120000.terms.json" in names
    assert "20260809_120000.automation.json" in names
    assert any(n.endswith(".srt") for n in names)
    assert any(n.endswith(".docx") for n in names)

    brief = json.loads((out / "20260809_120000.brief.json").read_text(encoding="utf-8"))
    assert brief["action_items"][0]["text"] == "Send invoice"

    steps = {s["step"]: s for s in report["steps"]}
    assert steps["meeting_brief"]["ok"] is True
    assert steps["term_candidates"]["ok"] is True
    assert steps["export"]["ok"] is True


@pytest.mark.asyncio
async def test_fail_soft_llm_error_keeps_local_steps(monkeypatch, tmp_path):
    settings = _enable_settings(monkeypatch, tmp_path)
    _fake_history(monkeypatch, _entries())

    from core.mt_engine import mt_manager

    async def boom(transcript, mode="meeting"):
        raise RuntimeError("no provider configured")

    monkeypatch.setattr(mt_manager, "summarize", boom)

    runner = AutomationRunner()
    report = await runner.run_for_session("20260809_120000")
    assert report is not None
    steps = {s["step"]: s for s in report["steps"]}
    assert steps["meeting_brief"]["ok"] is False
    assert "no provider" in steps["meeting_brief"]["error"]
    # Local steps still produced their artifacts.
    assert steps["term_candidates"]["ok"] is True
    assert steps["export"]["ok"] is True
    assert not (tmp_path / "exports" / "20260809_120000.brief.json").exists()


@pytest.mark.asyncio
async def test_dedup_same_session_runs_once(monkeypatch, tmp_path):
    _enable_settings(monkeypatch, tmp_path)
    _fake_history(monkeypatch, _entries())

    from core.mt_engine import mt_manager

    async def fake_summarize(transcript, mode="meeting"):
        return BRIEF_JSON

    monkeypatch.setattr(mt_manager, "summarize", fake_summarize)

    runner = AutomationRunner()
    first = await runner.run_for_session("20260809_120000")
    second = await runner.run_for_session("20260809_120000")
    assert first is not None and second is None


@pytest.mark.asyncio
async def test_transcript_respects_char_cap(monkeypatch, tmp_path):
    # Runner enforces a defensive floor of 1000 chars; use a value above it.
    cap = 1200
    _enable_settings(monkeypatch, tmp_path, automation_max_transcript_chars=cap)
    _fake_history(monkeypatch, _entries(60))  # long session

    seen = []
    from core.mt_engine import mt_manager

    async def fake_summarize(transcript, mode="meeting"):
        seen.append(transcript)
        return BRIEF_JSON

    monkeypatch.setattr(mt_manager, "summarize", fake_summarize)

    runner = AutomationRunner()
    await runner.run_for_session("20260809_120000")
    assert len(seen) == 1
    assert len(seen[0]) <= cap + 100  # cap plus one truncation marker line
    assert "truncated" in seen[0]


@pytest.mark.asyncio
async def test_schedule_noop_without_running_loop_or_disabled(monkeypatch, tmp_path):
    # Disabled: schedule must not mark the session as done.
    _enable_settings(monkeypatch, tmp_path, automation_enabled=False)
    runner = AutomationRunner()
    runner.schedule("20260809_120000")
    assert "20260809_120000" not in runner._done


@pytest.mark.asyncio
async def test_scheduled_path_produces_artifacts(monkeypatch, tmp_path):
    """Regression: schedule() pre-marks dedup; the background task must still run."""
    settings = _enable_settings(monkeypatch, tmp_path)
    _fake_history(monkeypatch, _entries())

    from core.mt_engine import mt_manager

    async def fake_summarize(transcript, mode="meeting"):
        return BRIEF_JSON

    monkeypatch.setattr(mt_manager, "summarize", fake_summarize)

    runner = AutomationRunner()
    runner.schedule("20260809_120000")  # WS-style fire-and-forget

    out = tmp_path / "exports"
    report_fp = out / "20260809_120000.automation.json"
    for _ in range(100):  # up to ~10s for the background task
        if report_fp.exists():
            break
        await asyncio.sleep(0.1)
    assert report_fp.exists(), "scheduled background run never produced a report"
    report = json.loads(report_fp.read_text(encoding="utf-8"))
    steps = {s["step"]: s for s in report["steps"]}
    assert steps["meeting_brief"]["ok"] is True
