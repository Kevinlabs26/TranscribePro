"""Regression test: StatsManager.load() merges old data with new defaults."""
from __future__ import annotations

import json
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
def stats_mod(monkeypatch):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(Path("/tmp/_unused_by_test")))
    sys.modules.setdefault("loguru", _stub_loguru())
    import core.stats as stats_mod
    return stats_mod


def test_load_merges_old_with_new_defaults(stats_mod, tmp_path):
    # Write an old-style stats file that lacks the newer `total_tts_calls` key.
    (tmp_path / "stats.json").write_text(
        json.dumps({
            "total_usage_seconds": 3600,
            "total_source_chars": 100,
            "total_translated_chars": 50,
            "total_asr_calls": 3,
            "total_mt_calls": 3,
            # NOTE: no total_tts_calls, no first_use_date
            "daily_stats": {"2024-01-01": 2},
        }),
        encoding="utf-8",
    )
    sm = stats_mod.StatsManager(data_dir=tmp_path)
    # Old values are preserved
    assert sm.d["total_usage_seconds"] == 3600
    assert sm.d["total_source_chars"] == 100
    assert sm.d["total_translated_chars"] == 50
    assert sm.d["total_asr_calls"] == 3
    assert sm.d["total_mt_calls"] == 3
    # New defaults backfilled
    assert sm.d["total_tts_calls"] == 0
    # first_use_date is set lazily on load if missing
    assert sm.d["first_use_date"]
    # daily_stats preserved
    assert sm.d["daily_stats"]["2024-01-01"] == 2


def test_load_handles_corrupt_json(stats_mod, tmp_path):
    (tmp_path / "stats.json").write_text("not json{", encoding="utf-8")
    sm = stats_mod.StatsManager(data_dir=tmp_path)
    # Falls back to defaults
    assert sm.d["total_asr_calls"] == 0
    assert sm.d["first_use_date"]


def test_load_handles_non_dict(stats_mod, tmp_path):
    (tmp_path / "stats.json").write_text("[1, 2, 3]", encoding="utf-8")
    sm = stats_mod.StatsManager(data_dir=tmp_path)
    assert sm.d["total_asr_calls"] == 0
    assert sm.d["first_use_date"]


def test_record_after_old_data_does_not_crash(stats_mod, tmp_path):
    (tmp_path / "stats.json").write_text(
        json.dumps({"total_asr_calls": 1, "daily_stats": "not a dict"}),
        encoding="utf-8",
    )
    sm = stats_mod.StatsManager(data_dir=tmp_path)
    # daily_stats was a string; load() repairs it to a dict so record_* works.
    sm.record_translation("hi", "嗨")
    assert sm.d["total_asr_calls"] == 2
    assert isinstance(sm.d["daily_stats"], dict)
    assert sum(sm.d["daily_stats"].values()) == 1


def test_get_summary_returns_valid_dict(stats_mod, tmp_path):
    sm = stats_mod.StatsManager(data_dir=tmp_path)
    sm.record_translation("hello world", "你好世界")
    sm.record_tts()
    summary = sm.get_summary()
    assert summary["asr_calls"] == 1
    assert summary["mt_calls"] == 1
    assert summary["tts_calls"] == 1
    assert summary["source_chars"] == len("hello world")
    assert summary["translated_chars"] == len("你好世界")
    assert summary["first_use"]  # populated by load()
