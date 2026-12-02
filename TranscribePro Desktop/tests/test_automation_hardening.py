# Regression tests for automation hardening (round 17).

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


# --- Issue 90: double-fenced LLM responses --------------------------

def test_strip_markdown_fence_double_outer():
    r"""When a model wraps the response in triple-backtick json with
    another triple-backtick json inside, the previous
    removeprefix/removesuffix chain only stripped the outermost fence,
    so json.loads broke and the brief was lost. The helper must strip
    up to TWO fences in each direction."""
    sys.path.insert(0, str(REPO_ROOT))
    from core.errors import strip_markdown_fence, parse_llm_json

    body = '{"summary": "x", "decisions": []}'
    double_wrapped = f"```json\n```json\n{body}\n```\n```"
    assert parse_llm_json(double_wrapped) == {"summary": "x", "decisions": []}

    # Triple wrap (rare but happens with chatty models)
    triple = f"```json\n```json\n```json\n{body}\n```\n```\n```"
    assert parse_llm_json(triple) == {"summary": "x", "decisions": []}


def test_strip_markdown_fence_plain_json():
    """Bare JSON without any fence must parse too."""
    from core.errors import parse_llm_json
    assert parse_llm_json('{"a": 1}') == {"a": 1}
    assert parse_llm_json('[1, 2, 3]') == [1, 2, 3]


def test_strip_markdown_fence_recovers_embedded_json():
    """A response that adds a sentence around the JSON must still extract
    the JSON object via the regex fallback. The previous implementation
    raised json.JSONDecodeError, killing the brief."""
    from core.errors import parse_llm_json
    text = 'Sure, here is the brief: {"summary": "ok"} hope it helps.'
    assert parse_llm_json(text) == {"summary": "ok"}


def test_strip_markdown_fence_raises_helpful_error():
    """Garbage input must raise ValueError with a hint."""
    from core.errors import parse_llm_json
    try:
        parse_llm_json("definitely not json")
    except ValueError as exc:
        assert "first 200 chars" in str(exc)
    else:
        raise AssertionError("parse_llm_json should have raised")


def test_automation_uses_parse_llm_json():
    """Automation recipe must use the robust parser so the user actually
    gets a brief when the model double-fences the response."""
    text = (REPO_ROOT / "core" / "automation.py").read_text(encoding="utf-8")
    # Strip out block comments before searching for the chain — the
    # comment in the file is allowed to mention the old call so a
    # future reader can see what changed and why.
    code_only = re.sub(r"#.*", "", text)
    # The old chain of removeprefix/removesuffix is gone from the code.
    assert ".removeprefix(\"```json\")" not in code_only
    # The new helper is used.
    assert "parse_llm_json" in text


def test_server_uses_parse_llm_json():
    """server.py has 4 LLM-output JSON parse sites; all must use the
    robust helper now. Otherwise one of them would still drop the brief
    on a double-fenced response."""
    text = (REPO_ROOT / "core" / "server.py").read_text(encoding="utf-8")
    code_only = re.sub(r"#.*", "", text)
    # The 4 sites: meeting_brief x2, insight_recommendation, scene-pack export.
    # Each used to do `.removeprefix("```json")`. Verify zero remain.
    assert code_only.count('.removeprefix("```json")') == 0
    # And the new helper is wired in at least 4 places.
    assert text.count("parse_llm_json") >= 4


# --- Issue 91: webhook SSRF protection -------------------------------

def test_validate_webhook_blocks_loopback():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="non-public address"):
        _validate_webhook_url("https://127.0.0.1:8080/admin")


def test_validate_webhook_blocks_link_local():
    """AWS IMDS lives at 169.254.169.254. Without this guard, a user
    typo or social-engineered setting could leak IAM credentials."""
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="non-public address"):
        _validate_webhook_url("https://169.254.169.254/latest/meta-data/")


def test_validate_webhook_blocks_private_10():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="non-public address"):
        _validate_webhook_url("https://10.0.0.1/internal")


def test_validate_webhook_blocks_private_192():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="non-public address"):
        _validate_webhook_url("https://192.168.1.1/router")


def test_validate_webhook_blocks_file_scheme():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="scheme"):
        _validate_webhook_url("file:///etc/passwd")


def test_validate_webhook_blocks_gopher_scheme():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="scheme"):
        _validate_webhook_url("gopher://internal/0")


def test_validate_webhook_blocks_localhost_hostname():
    from core.automation import _validate_webhook_url
    import pytest
    with pytest.raises(ValueError, match="non-public address"):
        _validate_webhook_url("https://localhost:9000/x")


# --- Issue 92: diagnostics redacts every secret per line ------------

def test_diagnostics_redacts_every_secret_per_line():
    """A line containing two secrets (api_key + password) must have BOTH
    redacted. The previous single-pass regex (re.sub without explicit
    count matches all, but the pattern only consumed the first
    whitespace-delimited token, so `password=secret123 trailing` only
    redacted part of the value when it was followed by other content)
    must be replaced by a pattern that eats the whole value."""
    from core.diagnostics import _REDACT_INLINE
    line = 'api_key=abc123 password=def456 user=alice'
    out = _REDACT_INLINE.sub(r"\g<1>***REDACTED***", line)
    assert "abc123" not in out
    assert "def456" not in out
    assert "user=alice" in out  # non-secret kept


def test_diagnostics_redacts_apikey_no_separator():
    """The bare word `apikey` (no underscore/dash) must be in the regex."""
    from core.diagnostics import _REDACT_INLINE
    line = 'apikey=sk-abcdef'
    out = _REDACT_INLINE.sub(r"\g<1>***REDACTED***", line)
    assert "sk-abcdef" not in out


def test_diagnostics_redacts_passwd():
    from core.diagnostics import _REDACT_INLINE
    line = 'passwd=hunter2'
    out = _REDACT_INLINE.sub(r"\g<1>***REDACTED***", line)
    assert "hunter2" not in out


def test_diagnostics_redacts_quoted_json_value():
    """JSON-style `{"api_key": "abc"}` must be redacted. The new
    pattern accepts either single/double-quoted or bare values."""
    from core.diagnostics import _REDACT_INLINE
    line = 'headers = {"authorization": "Bearer abc", "x-other": "fine"}'
    out = _REDACT_INLINE.sub(r"\g<1>***REDACTED***", line)
    assert "abc" not in out
    assert "x-other" in out
    assert "fine" in out
