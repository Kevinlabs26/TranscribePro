"""Regression tests for the SubtitlePanel's settings save handlers.

The previous code used ``.catch(() => {})`` on every save call, so a
failed save (e.g. daemon down, keyring locked) was invisible. The fix
surfaces the error via the existing ``toast()`` API. This test pins
the contract so a future refactor cannot silently regress it.
"""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SUBTITLE = REPO_ROOT / "src" / "components" / "SubtitlePanel.tsx"
DISPLAY_SYNC = REPO_ROOT / "src" / "shared" / "subtitleDisplaySync.ts"


def _read() -> str:
    return SUBTITLE.read_text(encoding="utf-8")


def test_update_subtitle_setting_handles_error():
    text = _read()
    # updateSubtitleSetting delegates persistence to broadcastAndSaveSubtitleDisplay and surfaces errors via toast.
    match = re.search(
        r"const updateSubtitleSetting = \(.*?\) => \{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert match, "updateSubtitleSetting function not found"
    body = match.group(1)
    assert "broadcastAndSaveSubtitleDisplay" in body, "updateSubtitleSetting must use shared display sync helper"
    assert "toast(" in body, "updateSubtitleSetting must pass an error callback surfacing toast()"
    assert ".catch(() => {})" not in body, (
        "updateSubtitleSetting still uses a silent .catch(() => {}) — "
        "failures to save font / color / mode are invisible to the user."
    )
    sync_text = DISPLAY_SYNC.read_text(encoding="utf-8")
    assert "catch (" in sync_text and "onError?.(" in sync_text, (
        "subtitleDisplaySync helper must catch persistence failures and notify onError."
    )


def test_adjust_fs_handles_error():
    text = _read()
    match = re.search(
        r"const adjustFs = \(\w+: number\) => \{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert match, "adjustFs function not found"
    body = match.group(1)
    assert "updateSubtitleSetting({ subtitle_panel_font_size:" in body, (
        "adjustFs must use the shared save handler so failures are visible"
    )


def test_handle_export_has_try_catch():
    text = _read()
    match = re.search(
        r"const handleExport = \(fmt:.*?\) => \{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert match, "handleExport function not found"
    body = match.group(1)
    # The export must wrap the file download in a try so a failing
    # a.click() / OS-level save dialog does not crash the page.
    assert "try {" in body and "} catch" in body, (
        "handleExport must wrap its DOM-construction code in try/catch. "
        "Without it, an export failure is an unhandled promise rejection."
    )
