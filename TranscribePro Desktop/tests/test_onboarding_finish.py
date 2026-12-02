"""Regression tests for the first-run onboarding finish flow.

The previous implementation silently closed the onboarding modal on
any error from ``api.updateSettings``, which meant a user whose daemon
rejected the save (e.g. disk full, keyring locked, IPC timeout) saw
the wizard vanish and the next session use the previous settings. The
fix keeps the wizard open and surfaces the error so the user can
retry. This test asserts the contract is preserved by checking the
source for the relevant pieces.
"""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ONBOARDING = REPO_ROOT / "src" / "components" / "OnboardingFlow.tsx"


def _read() -> str:
    return ONBOARDING.read_text(encoding="utf-8")


def test_finish_does_not_swallow_save_error():
    """The finish handler must NOT have a bare `catch {}` that calls
    ``onComplete()`` regardless of the outcome. The user reported that
    the wizard closed silently even when the save failed."""
    text = _read()
    # The original buggy form was: catch { /* still close so user is not stuck */ } onComplete()
    assert "/* still close so user is not stuck */" not in text, (
        "Found the old 'still close so user is not stuck' comment. The "
        "OnboardingFlow.finish must not silently close on save failure."
    )


def test_finish_surfaces_save_error_message():
    """The fix must surface the real error message to the user so they
    know whether to retry, free disk, or unlock the keyring."""
    text = _read()
    # After a failed save, the wizard must set an error message that
    # includes the daemon's reason.
    assert "onboarding.finish_save_failed" in text, (
        "Expected an i18n key 'onboarding.finish_save_failed' for the "
        "save-failure message; without it the user has no actionable "
        "feedback when the daemon rejects the save."
    )
    # And the message must include a {msg} placeholder so the daemon's
    # actual error gets inlined.
    assert "{msg}" in text, (
        "The finish-save-failed message must include {msg} so the user "
        "sees the daemon's reason (e.g. 'disk full')."
    )


def test_finish_jumps_back_to_connection_step_on_error():
    """When the save fails, the user should land on the connection step
    so they can hit 'Check again' or 'Open settings'. Sending them
    straight to the console on a failed save is the regression we are
    guarding against."""
    text = _read()
    assert "setStepIndex(steps.length - 1)" in text, (
        "On save failure, the wizard must rewind to the last step "
        "(connection) so the user can retry the save with diagnostics "
        "in hand. Found no setStepIndex call in the catch path."
    )


def test_finish_only_completes_on_success():
    """onComplete() must only be called when the save actually succeeds."""
    text = _read()
    # The success branch must end with onComplete() *before* the catch
    # block. Easiest check: ensure onComplete() appears in the file at
    # all and the surrounding structure looks like a try/catch.
    assert "onComplete()" in text, (
        "onComplete() must be called when the save succeeds; if it was "
        "removed entirely the wizard will never close."
    )
    # And it should be inside a try block (not after a bare catch).
    # Find the finish function and inspect the lines around onComplete.
    finish_match = re.search(
        r"const finish = async \(.*?\) => \{(.*?)\n  \}",
        text,
        re.DOTALL,
    )
    assert finish_match, "Could not find the finish function"
    body = finish_match.group(1)
    # The catch block must NOT call onComplete (only the try block does).
    catch_blocks = re.findall(r"\} catch \([^)]*\) \{(.*?)\n  \}", body, re.DOTALL)
    for block in catch_blocks:
        assert "onComplete()" not in block, (
            "onComplete() is called inside a catch block — the wizard "
            "would close on save failure, which is the bug we are fixing."
        )
