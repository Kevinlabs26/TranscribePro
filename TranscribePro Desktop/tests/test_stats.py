import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.stats import StatsManager


def test_summary_exposes_daily_activity():
    manager = StatsManager()
    manager.d = {
        "total_usage_seconds": 0,
        "total_source_chars": 12,
        "total_translated_chars": 0,
        "total_asr_calls": 1,
        "total_mt_calls": 0,
        "total_tts_calls": 0,
        "first_use_date": "2026-07-18",
        "daily_stats": {"2026-07-18": 1},
    }

    summary = manager.get_summary()

    assert summary["daily_stats"] == {"2026-07-18": 1}
    assert summary["days_used"] == 1
