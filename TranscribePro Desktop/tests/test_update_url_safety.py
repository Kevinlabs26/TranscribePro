"""SSRF defence tests for the update-checker URL validator (round 31).

Before round 31, _configured_url() returned the env var / config URL
verbatim and passed it to httpx.AsyncClient.get() with NO scheme or host
validation. A user (or attacker controlling the config) could set
TRANSCRIBEPRO_UPDATE_URL=http://127.0.0.1:8080/admin and the desktop
app would fetch the local admin panel of any service running on the
user's machine, then surface the response in the UI. Cloud VMs are
even worse: http://169.254.169.254/latest/meta-data/ leaks cloud
credentials.

The fix: _validate_update_url() rejects anything that is not http(s)
and that resolves to a private/loopback/link-local/multicast/unspecified
address. Mirrors core.automation._validate_webhook_url — same threat
class, same defence."""
from unittest import mock

import pytest

from core import update_checker


def test_validator_function_is_defined():
    """The helper must exist so check_for_update_async can call it."""
    assert hasattr(update_checker, "_validate_update_url"), (
        "_validate_update_url is missing from core.update_checker — without "
        "it, an operator who mistypes the env var (or a config that gets "
        "stolen by a malicious process) could direct the update check at "
        "127.0.0.1:8080 or 169.254.169.254 (cloud IMDS)."
    )


def test_validator_rejects_file_scheme():
    assert pytest.raises(ValueError, update_checker._validate_update_url, "file:///etc/passwd")
    assert pytest.raises(ValueError, update_checker._validate_update_url, "file://update.json")


def test_validator_rejects_javascript_scheme():
    assert pytest.raises(ValueError, update_checker._validate_update_url, "javascript:alert(1)")


def test_validator_rejects_no_scheme():
    assert pytest.raises(ValueError, update_checker._validate_update_url, "api.github.com/repos/x/y/releases/latest")


def test_validator_rejects_loopback_literal():
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://127.0.0.1:8080/update.json")
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://127.0.0.1/update.json")


def test_validator_rejects_link_local_imds():
    # The cloud instance metadata service. Fetching this from a VM
    # would leak temporary cloud credentials back to the user.
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://169.254.169.254/latest/meta-data/")


def test_validator_rejects_private_ip():
    # 10.0.0.0/8 is the most common private range.
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://10.0.0.5/update.json")
    # 192.168.0.0/16 (LAN).
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://192.168.1.1/update.json")
    # 172.16.0.0/12 (Docker default bridge).
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://172.17.0.1/update.json")


def test_validator_rejects_multicast():
    # 224.0.0.0/4 — SSRF / amplification risk.
    assert pytest.raises(ValueError, update_checker._validate_update_url, "http://224.0.0.1/update.json")


def test_validator_rejects_unresolved_hostname():
    """A hostname that does not resolve must be rejected so we never
    fall through to httpx with a bad URL."""
    assert pytest.raises(
        ValueError,
        update_checker._validate_update_url,
        "http://this-host-does-not-resolve-12345.invalid/update.json",
    )


def test_validator_accepts_https_for_public_domain():
    # The default config (api.github.com over https) MUST still pass —
    # otherwise we break the normal update flow.
    update_checker._validate_update_url(
        "https://api.github.com/repos/owner/repo/releases/latest"
    )


def test_check_for_update_async_short_circuits_on_bad_url(monkeypatch):
    """End-to-end: a configured update URL pointing at 127.0.0.1 must
    produce a user-readable message instead of a successful fetch and
    a leaked response. Pin the contract via the public function so a
    future refactor that bypasses the validator is caught."""
    import os
    monkeypatch.setenv("TRANSCRIBEPRO_UPDATE_URL", "http://127.0.0.1:9999/update.json")
    # Run the sync wrapper (no event loop).
    result = update_checker.check_for_update()
    assert result["configured"] is True
    # The validator's ValueError must be surfaced as a user message,
    # not swallowed into the generic "Update check failed".
    assert "not allowed" in result["message"].lower() or "rejected" in result["message"].lower(), (
        f"expected user-readable rejection message, got: {result['message']!r}"
    )
    # update_available must be False (we never even tried the fetch).
    assert result["update_available"] is False


def test_validator_is_called_before_http_call(monkeypatch):
    """Pin the call ordering: the URL is validated BEFORE httpx is
    invoked. A refactor that moves the validator after the network call
    would still appear to work in tests that don't reach the network,
    but would leak the private response. We force the network call to
    raise if it's reached, then assert the message comes from the
    validator, not the network."""
    import os
    monkeypatch.setenv("TRANSCRIBEPRO_UPDATE_URL", "http://127.0.0.1:9999/update.json")
    # If httpx is called, raise an error that says "NETWORK REACHED".
    import httpx
    real_get = httpx.AsyncClient.get

    def boom(self, *args, **kwargs):
        raise RuntimeError("NETWORK REACHED — validator should have stopped us")

    with mock.patch.object(httpx.AsyncClient, "get", boom):
        result = update_checker.check_for_update()
    # The message should mention the URL was rejected (or not allowed),
    # NOT mention a network error.
    msg = result["message"].lower()
    assert "network" not in msg, (
        f"validator should reject before network call; got: {result['message']!r}"
    )
    assert "rejected" in msg or "not allowed" in msg, (
        f"expected validator rejection message, got: {result['message']!r}"
    )