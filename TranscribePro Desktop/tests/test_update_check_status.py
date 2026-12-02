"""Failed update checks must not be indistinguishable from current versions."""
import asyncio

import httpx
import pytest

from core import update_checker


@pytest.mark.parametrize("response,status", [
    (httpx.ReadTimeout("test timeout"), "error"),
    (503, "error"),
    (b"not json", "error"),
    ([], "error"),
    ({}, "error"),
    ({"version": "not-a-version"}, "error"),
    ({"version": "1.0.7"}, "up_to_date"),
    ({"version": "1.0.6"}, "up_to_date"),
    ({"version": "v1.0.8", "url": "https://example.com/setup.exe"}, "available"),
    ({"version": "1.0.8"}, "available"),
])
def test_update_check_distinguishes_failure_from_valid_versions(monkeypatch, response, status):
    monkeypatch.setattr(update_checker, "APP_VERSION", "1.0.7")
    monkeypatch.setattr(update_checker, "_configured_url", lambda: "https://example.com/update.json")
    monkeypatch.setattr(update_checker, "_validate_update_url", lambda _: None)

    def handle(request):
        if isinstance(response, Exception):
            raise response
        if isinstance(response, int):
            return httpx.Response(response, request=request)
        if isinstance(response, bytes):
            return httpx.Response(200, content=response, request=request)
        return httpx.Response(200, json=response, request=request)

    monkeypatch.setattr(update_checker, "public_http_transport", lambda: httpx.MockTransport(handle))
    result = asyncio.run(update_checker.check_for_update_async())
    assert result["configured"] is True
    assert result["status"] == status
    assert result["update_available"] is (status == "available")
    if status == "error":
        assert result["version"] is None
        assert result["message"] != "You are on the latest version"
    else:
        assert result["version"] == response["version"].removeprefix("v")


def test_unconfigured_update_check_does_not_attempt_network(monkeypatch):
    monkeypatch.setattr(update_checker, "_configured_url", lambda: "")

    def unexpected_transport():
        pytest.fail("unconfigured check must not make a network request")

    monkeypatch.setattr(update_checker, "public_http_transport", unexpected_transport)
    result = asyncio.run(update_checker.check_for_update_async())
    assert result["status"] == "not_configured"
    assert result["configured"] is False
    assert result["update_available"] is False
