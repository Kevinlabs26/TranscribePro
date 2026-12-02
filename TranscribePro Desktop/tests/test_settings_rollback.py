# Regression tests for the Desktop settings save-with-rollback pattern.
#
# Before the fix, three places in App.tsx called api.updateSettings()
# and either discarded the rejection or assumed the save would
# succeed:
#   * setLanguage     - switched locale first, then saved; on failure
#                        the user was stuck in French for the session
#                        and reverted to English on restart, with no
#                        message.
#   * setAppTheme     - same pattern as setLanguage.
#   * onSubtitleSettingsRequest - silently swallowed with a comment
#                                claiming "UI is already up to date",
#                                but if the daemon rejected the save
#                                the user's change was lost.
#
# Each of these now rolls back the local state AND surfaces a toast
# so the user can tell what happened.

from pathlib import Path
import re

REPO_ROOT = Path(__file__).resolve().parent.parent
APP = REPO_ROOT / "src" / "App.tsx"


def _read() -> str:
    return APP.read_text(encoding="utf-8")


def test_set_language_rolls_back_on_save_failure():
    text = _read()
    match = re.search(
        r"const setLanguage = async[^{]*\{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert match, "setLanguage not found"
    body = match.group(1)
    assert "previousLocale" in body, (
        "setLanguage must snapshot the previous locale so it can roll "
        "back if the daemon save fails."
    )
    assert "setLocale(previousLocale)" in body, (
        "setLanguage must restore the previous locale in the catch block. "
        "Without rollback the user sees a language that the daemon will "
        "discard on the next launch."
    )
    assert "toast(" in body, (
        "setLanguage must surface a toast (not just console.error) so "
        "the user knows the language could not be saved."
    )


def test_set_app_theme_rolls_back_on_save_failure():
    text = _read()
    match = re.search(
        r"const setAppTheme = async[^{]*\{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert match, "setAppTheme not found"
    body = match.group(1)
    assert "previousTheme" in body, (
        "setAppTheme must snapshot the previous theme so it can roll "
        "back if the daemon save fails."
    )
    assert "setTheme(previousTheme)" in body, (
        "setAppTheme must restore the previous theme in the catch block. "
        "Without rollback the user sees a theme that the daemon will "
        "discard on the next launch."
    )
    assert "applyTheme(previousTheme)" in body, (
        "setAppTheme must reapply the previous theme to the DOM, not "
        "just the React state - otherwise the visual theme would "
        "temporarily disagree with the persisted setting."
    )


def test_subtitle_settings_request_surfaces_failure():
    text = _read()
    match = re.search(
        r"const unsub = window\.electronAPI\?\.onSubtitleSettingsRequest\?\.\(\(data\) => \{(.*?)\n    \}\)",
        text,
        re.DOTALL,
    )
    assert match, "onSubtitleSettingsRequest handler not found"
    body = match.group(1)
    assert ".catch(() => { /* save failed silently" not in body, (
        "onSubtitleSettingsRequest still has the silent-swallow comment. "
        "The user must be told when a subtitle setting could not be saved."
    )
    assert ".catch((error: any) => {" in body, (
        "onSubtitleSettingsRequest must have a real catch that surfaces "
        "the error to the user, not a no-op catch."
    )
    assert "toast(" in body, (
        "onSubtitleSettingsRequest's catch block must show a toast so the "
        "user can tell that the change will not persist across restart."
    )
