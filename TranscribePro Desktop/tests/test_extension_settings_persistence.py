# Regression tests for the TranscribePro Live Extension settingsStore.
#
# The user reported that settings silently stopped saving on the Chrome
# extension side. The root cause was twofold:
#   * chrome.storage.sync.set and chrome.storage.local.set rejections
#     were lost in Promise.all;
#   * the sidepanel called void saveSettings() everywhere, so even if
#     the storage layer had thrown, the user would have seen nothing.
#
# These tests assert the storage layer now surfaces a real error and
# that the sidepanel reports it.

from pathlib import Path
import re
import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
EXT_ROOT = REPO_ROOT.parent / "TranscribePro Live Extension"
SETTINGS_STORE = EXT_ROOT / "apps" / "extension" / "src" / "shared" / "settingsStore.ts"
SIDEPANEL = EXT_ROOT / "apps" / "extension" / "src" / "sidepanel" / "index.ts"

pytestmark = pytest.mark.skipif(
    not EXT_ROOT.exists(), reason="Live Extension is not included in the public tree"
)


def _read_settings_store() -> str:
    return SETTINGS_STORE.read_text(encoding="utf-8")


def _read_sidepanel() -> str:
    return SIDEPANEL.read_text(encoding="utf-8")


def test_persist_settings_uses_all_settled():
    text = _read_settings_store()
    assert "Promise.allSettled" in text, (
        "persistSettings must use Promise.allSettled so a rejection in "
        "chrome.storage.sync does not mask a successful chrome.storage.local "
        "write (or vice versa)."
    )
    # Scope the Promise.all check to the persistSettings function body
    # so we don't false-positive on Promise.all used in unrelated reads.
    match = re.search(
        r"export async function persistSettings[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "persistSettings function not found in settingsStore"
    body = match.group(1)
    assert "Promise.allSettled" in body, (
        "persistSettings must use Promise.allSettled for its writes."
    )
    assert "Promise.all([" not in body, (
        "persistSettings still uses Promise.all for its writes; a "
        "single reject will cancel the other write and the user gets "
        "a silent half-save."
    )


def test_persist_settings_throws_combined_error():
    text = _read_settings_store()
    assert "Settings could not be saved" in text, (
        "persistSettings must throw a recognizable error so callers can "
        "surface the cause to the user. The previous silent-rejection "
        "behavior was the bug we are guarding against."
    )


def test_sidepanel_save_settings_reports_storage_failure():
    text = _read_sidepanel()
    match = re.search(
        r"async function saveSettings\(\)[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "saveSettings function not found in sidepanel"
    body = match.group(1)
    assert "persistSettings" in body, "saveSettings must call persistSettings"
    assert "try" in body and "catch" in body, (
        "saveSettings must wrap persistSettings in try/catch. Without "
        "it, chrome.storage rejections become unhandled and the user "
        "sees nothing."
    )
    assert "elements.status" in body, (
        "saveSettings's catch block must update elements.status so the "
        "failure becomes visible to the user instead of vanishing into "
        "a voided promise."
    )


def test_sidepanel_uses_persist_settings():
    text = _read_sidepanel()
    assert "persistSettings" in text, (
        "sidepanel must call persistSettings (not raw chrome.storage) "
        "so the storage layer's error handling kicks in."
    )
