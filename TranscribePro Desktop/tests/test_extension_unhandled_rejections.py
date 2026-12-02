"""Regression tests for unhandled rejection / try/catch coverage in the
Live Extension background and offscreen scripts."""

import re
from pathlib import Path
import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
LIVE_EXT = REPO_ROOT.parent / "TranscribePro Live Extension"

pytestmark = pytest.mark.skipif(
    not LIVE_EXT.exists(), reason="Live Extension is not included in the public tree"
)


def _slice_to_end_of_block(source: str, start: int) -> str:
    """Return the substring from `start` up to and including the
    closing brace of the first `if (...) { ... }` block that starts at
    or after `start`. Skips over braces inside strings, template
    literals, line/block comments, and regex literals so a long
    comment block inside the handler does not throw off the depth
    tracker."""
    i = source.find("{", start)
    if i < 0:
        return source[start:]
    depth = 0
    in_str = False
    in_tmpl = False
    in_line_comment = False
    in_block_comment = False
    in_regex = False
    quote = ""
    while i < len(source):
        ch = source[i]
        nxt = source[i + 1] if i + 1 < len(source) else ""
        if in_line_comment:
            if ch == chr(10):
                in_line_comment = False
            i += 1
            continue
        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if in_str:
            if ch == chr(92):
                i += 2
                continue
            if ch == quote:
                in_str = False
            i += 1
            continue
        if in_tmpl:
            if ch == chr(92):
                i += 2
                continue
            if ch == "`":
                in_tmpl = False
            i += 1
            continue
        if in_regex:
            if ch == chr(92):
                i += 2
                continue
            if ch == "/":
                i += 1
                while i < len(source) and source[i].isalpha():
                    i += 1
                in_regex = False
                continue
            i += 1
            continue
        if ch == "/" and nxt == "/":
            in_line_comment = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch == chr(34) or ch == "'":
            in_str = True
            quote = ch
            i += 1
            continue
        if ch == "`":
            in_tmpl = True
            i += 1
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return source[start:i + 1]
        i += 1
    return source[start:]


def _read(relative: str) -> str:
    return (LIVE_EXT / relative).read_text(encoding="utf-8")


def test_offscreen_start_handles_recorder_start_failure():
    body = _read("apps/extension/src/offscreen/index.ts")
    # The catch block that follows recorder.start() must release the
    # three resources opened earlier in startCapture. We check that
    # all three cleanup calls appear in the ~1000 chars following
    # recorder.start() — the catch block is roughly 30 lines and lives
    # in the same function, so this is a tight bound.
    rec_start = body.find("recorder.start(")
    assert rec_start > 0, "recorder.start() not found"
    after = body[rec_start:rec_start + 1200]
    assert "catch" in after, (
        "recorder.start() is not followed by a catch block"
    )
    assert "track.stop()" in after, (
        "recorder.start's catch must stop the new MediaStream's tracks."
    )
    assert "clearInterval(volumeTimer)" in after, (
        "recorder.start's catch must clear the volume interval set up "
        "earlier in startCapture."
    )
    assert "audioCtx.close()" in after, (
        "recorder.start's catch must close the AudioContext, otherwise "
        "the audio device stays open."
    )


def test_offscreen_message_handlers_catch_errors():
    """Every long-running message handler in the background must report
    errors back to sendResponse rather than letting an unhandled
    rejection kill the service worker."""
    body = _read("apps/extension/src/background/index.ts")
    # The five offscreen/ handlers we audited: realtime-stats,
    # chunk, backpressure, chunk-error, error. Each must follow the
    # .then(...).catch(error => sendResponse({ok:false,error}))
    # pattern.
    for msg_type in (
        "offscreen/realtime-stats",
        "offscreen/chunk",
        "offscreen/backpressure",
        "offscreen/chunk-error",
        "offscreen/error",
    ):
        # Find the message block and confirm it has a .catch for the
        # main promise chain. We don't need to be exhaustive about
        # which line; we just need a catch within the handler's body.
        # Use a brace-balanced slice so the assertion is robust to
        # long comment blocks (round 25 added an explanatory comment
        # to the offscreen/backpressure handler that pushed the .catch
        # past a fixed 1500-char window).
        idx = body.find(f'"{msg_type}"')
        assert idx > 0, f"Handler for {msg_type} not found"
        # Walk forward from the message type marker to find the closing
        # `}` of the `if (...) { ... }` block, tracking brace depth while
        # ignoring braces inside strings, template literals, comments,
        # and regexes. This is intentionally a small, self-contained
        # scanner rather than a full TypeScript parser — we only need
        # enough to know where the handler block ends.
        snippet = _slice_to_end_of_block(body, idx)
        assert ".catch(" in snippet, (
            f"Handler for {msg_type} has no .catch within its block — "
            "a rejected promise would surface as an unhandled rejection "
            "in the SW."
        )


def test_history_handlers_reject_untrusted_senders():
    """The history/* message handlers must check the sender. Without
    the guard, any content script on any page the user visits can
    `chrome.runtime.sendMessage({type:'history/delete',...})` and wipe
    the user's local history. We assert that every history/* handler
    calls the sender guard before doing the destructive work."""
    body = _read("apps/extension/src/background/index.ts")
    # The guard helper must exist.
    assert "function isTrustedExtensionSender" in body, (
        "isTrustedExtensionSender helper is missing — without it a "
        "malicious content script can delete the user's history."
    )
    # Every history/* handler must call the guard before sendResponse
    # returns its data. We allow the guard anywhere in the first
    # 6 lines after the type check.
    for msg_type in (
        "history/list",
        "history/detail",
        "history/update",
        "history/export",
        "history/delete",
    ):
        idx = body.find(f'"{msg_type}"')
        assert idx > 0, f"Handler for {msg_type} not found"
        snippet = body[idx:idx + 400]
        assert "isTrustedExtensionSender" in snippet, (
            f"Handler for {msg_type} does not call isTrustedExtensionSender; "
            "a content script on any page can call it directly."
        )


def test_api_base_url_validated_before_save():
    """The sidepanel save handler must reject API base URLs that the
    fetch() call cannot use (javascript:, data:, file:). Without this
    check, the user's API key + transcripts would be sent to a bogus
    URL the next time the offscreen recorder tries to upload a chunk,
    and the failure would surface as a cryptic 'Failed to fetch'."""
    body = _read("apps/extension/src/sidepanel/index.ts")
    assert "function validateApiBaseUrl" in body, (
        "validateApiBaseUrl helper is missing — the sidepanel will "
        "accept any string in the API URL field."
    )
    # The validation must be invoked from saveSettings before the
    # persistSettings call (so chrome.storage stays clean on bad input).
    save_idx = body.find("async function saveSettings")
    assert save_idx > 0
    save_body = body[save_idx:save_idx + 1500]
    assert "validateApiBaseUrl" in save_body, (
        "saveSettings must call validateApiBaseUrl before persisting "
        "the user-supplied URL."
    )
    # It must reject non-http(s) schemes.
    helper_idx = body.find("function validateApiBaseUrl")
    helper_body = body[helper_idx:helper_idx + 800]
    assert "javascript:" in helper_body or "http:" in helper_body
    assert "protocol !==" in helper_body or "protocol ===" in helper_body


def test_start_capture_has_reentry_guard():
    """startCapture must not allow two concurrent invocations to both
    pass the `if (activeSession)` check before either has set
    `activeSession = session`. We assert on the presence of the guard
    flag and the wrapper pattern."""
    body = _read("apps/extension/src/offscreen/index.ts")
    assert "let startInFlight" in body, (
        "startInFlight re-entry guard is missing. Two concurrent "
        "startSession calls would both create audio captures and "
        "double-bill the user."
    )
    # The outer startCapture must check it before delegating.
    # The snippet may include a long comment explaining the guard, so
    # we look at a wider window.
    start_idx = body.find("async function startCapture")
    assert start_idx > 0
    snippet = body[start_idx:start_idx + 1500]
    assert "startInFlight" in snippet
    assert "finally" in snippet
