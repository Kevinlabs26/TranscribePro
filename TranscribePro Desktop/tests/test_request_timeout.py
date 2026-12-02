# Regression tests for the request-timeout wiring.
#
# Both the Desktop API client and the Live Extension sidepanel used to
# call `fetch` with no AbortController, so a hung local daemon or a
# wedged Supabase endpoint left the user staring at a stuck spinner
# forever. The fix is to wrap fetches in a timeout that surfaces a
# human-readable error so the user can tell "I waited too long" from
# "the daemon said no".

from pathlib import Path
import re
import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
LIVE_EXT = REPO_ROOT.parent / "TranscribePro Live Extension"
DESKTOP_CLIENT = REPO_ROOT / "src" / "api" / "client.ts"
EXT_HTTP = REPO_ROOT.parent / "TranscribePro Live Extension" / "apps" / "extension" / "src" / "shared" / "http.ts"
EXT_SIDEPANEL = REPO_ROOT.parent / "TranscribePro Live Extension" / "apps" / "extension" / "src" / "sidepanel" / "index.ts"
EXT_SUPABASE = REPO_ROOT.parent / "TranscribePro Live Extension" / "apps" / "api" / "src" / "supabaseAuth.ts"

pytestmark = pytest.mark.skipif(
    not LIVE_EXT.exists(), reason="Live Extension is not included in the public tree"
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_desktop_client_has_fetch_with_timeout_helper():
    text = _read(DESKTOP_CLIENT)
    assert "async function fetchWithTimeout" in text, (
        "Desktop client must define a fetchWithTimeout helper so every "
        "daemon request can be aborted after a deadline."
    )
    assert 'error instanceof DOMException' in text, (
        "fetchWithTimeout must catch DOMException to detect the AbortError "
        "that the AbortController raises on timeout."
    )
    assert "timed out" in text, (
        "fetchWithTimeout must surface a 'timed out' message so the user "
        "can distinguish a hang from a daemon-side error."
    )


def test_desktop_client_request_uses_timeout_by_default():
    text = _read(DESKTOP_CLIENT)
    match = re.search(
        r"async function request<T>[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "request function not found"
    body = match.group(1)
    assert "DEFAULT_REQUEST_TIMEOUT_MS" in body, (
        "request() must default to a finite timeout so daemon hangs do "
        "not block the UI indefinitely."
    )
    assert "fetchWithTimeout" in body, (
        "request() must call fetchWithTimeout (not raw fetch) for the "
        "default path so the timeout actually applies."
    )


def test_desktop_client_supports_per_call_timeout_override():
    text = _read(DESKTOP_CLIENT)
    match = re.search(
        r"async function request<T>[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "request function not found"
    body = match.group(1)
    assert "timeoutMs" in body, (
        "request() must accept a per-call timeoutMs option so callers "
        "(e.g. /events long-poll) can disable the timeout."
    )
    assert "timeoutMs > 0" in body, (
        "request() must treat timeoutMs=0 as 'no timeout' so long-poll "
        "callers can opt out of the new deadline."
    )


def test_extension_http_has_fetch_with_timeout():
    text = _read(EXT_HTTP)
    assert "export async function fetchWithTimeout" in text, (
        "Extension shared http must export fetchWithTimeout so the "
        "sidepanel can use it for cloud auth and billing requests."
    )
    assert "DEFAULT_CLOUD_REQUEST_TIMEOUT_MS" in text, (
        "fetchWithTimeout must have a sane default. Without it every "
        "caller would have to pass a number."
    )
    assert 'name === "AbortError"' in text, (
        "fetchWithTimeout must detect AbortError and rewrap it; otherwise "
        "the sidepanel shows the raw DOMException name to the user."
    )


def test_sidepanel_cloud_auth_uses_timeout():
    text = _read(EXT_SIDEPANEL)
    match = re.search(
        r"async function requestCloudAuth[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "requestCloudAuth function not found"
    body = match.group(1)
    assert "fetchWithTimeout" in body, (
        "requestCloudAuth must call fetchWithTimeout. Without it, a "
        "hung Supabase or gateway would leave the 'login' button "
        "stuck forever."
    )


def test_supabase_auth_wraps_timeout_error():
    text = _read(EXT_SUPABASE)
    match = re.search(
        r"async function requestSupabaseAuth[^{]*\{(.*?)\n\}",
        text,
        re.DOTALL,
    )
    assert match, "requestSupabaseAuth not found"
    body = match.group(1)
    assert "TimeoutError" in body or "AbortError" in body, (
        "requestSupabaseAuth must catch timeout/abort errors from fetch."
    )
    assert "504" in body, (
        "Timeout should be mapped to HTTP 504 (Gateway Timeout) so the "
        "sidepanel can distinguish it from a real auth failure."
    )
    assert "Supabase Auth request timed out" in body, (
        "The friendly timeout message must mention Supabase so the user "
        "knows which leg of the request hung."
    )
