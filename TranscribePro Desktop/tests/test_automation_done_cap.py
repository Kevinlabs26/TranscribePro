"""Regression test: AutomationRunner._done set is bounded."""
from __future__ import annotations

import sys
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
         "exception": staticmethod(lambda *a, **k: None),
         "debug": staticmethod(lambda *a, **k: None)},
    )()
    return fake_log


@pytest.fixture
def automation(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    sys.modules.setdefault("loguru", _stub_loguru())
    import core.automation as auto_mod
    return auto_mod


def test_done_starts_empty(automation):
    runner = automation.AutomationRunner()
    assert len(runner._done) == 0


def test_mark_done_keeps_recent_session(automation):
    runner = automation.AutomationRunner()
    runner._mark_done("session-1")
    assert "session-1" in runner._done
    assert len(runner._done) == 1


def test_done_caps_at_max(automation):
    runner = automation.AutomationRunner()
    # Insert more than the cap
    for i in range(automation.AutomationRunner._DONE_MAX + 100):
        runner._mark_done(f"session-{i}")
    assert len(runner._done) <= automation.AutomationRunner._DONE_MAX


def test_done_evicts_oldest_first(automation):
    """FIFO eviction: oldest session IDs leave the set first."""
    runner = automation.AutomationRunner()
    for i in range(automation.AutomationRunner._DONE_MAX):
        runner._mark_done(f"session-{i}")
    # Trigger one more insert -> eviction kicks in
    runner._mark_done("session-new")
    # The newest is present
    assert "session-new" in runner._done
    # The very oldest are gone
    assert "session-0" not in runner._done
    assert "session-1" not in runner._done
    # Some recent ones remain
    last = f"session-{automation.AutomationRunner._DONE_MAX - 1}"
    assert last in runner._done


def test_mark_done_idempotent(automation):
    runner = automation.AutomationRunner()
    runner._mark_done("dup")
    runner._mark_done("dup")
    runner._mark_done("dup")
    assert len(runner._done) == 1
