"""Regression tests for the /api/providers/test* endpoints."""

from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
import pytest


@pytest.fixture(autouse=True)
def isolate_daemon_auth(monkeypatch):
    from core import server
    from core.mt_engine_openai import OpenAILLMEngine
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    async def fake_complete(self, *args, **kwargs):
        return "OK"

    monkeypatch.setattr(OpenAILLMEngine, "complete", fake_complete)


def _make_client():
    from core import server
    from config import settings
    settings.provider_profiles = [{
        "id": "prof-test",
        "name": "Test Profile",
        "base_url": "https://mock-provider/v1",
        "api_key": "sk-test",
        "api_format": "chat_completions",
        "models": [
            {"id": "m-uuid-1", "type": "text", "name": "openai/gpt-oss-120b"},
            {"id": "m-uuid-2", "type": "asr", "name": "whisper-large-v3-turbo"},
        ],
    }]
    return TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})


def _mock_models_response(data):
    return httpx.Response(200, json={"data": data})


def _async_return(value):
    async def _inner(self, url, **kwargs):
        return value
    return _inner


def test_test_provider_returns_ok_when_reachable():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
        {"id": "whisper-large-v3-turbo"},
    ]))):
        resp = client.post("/api/providers/test", json={"profile_id": "prof-test"})
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"status": "ok"}


def test_test_provider_returns_502_with_detail_when_unreachable():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", side_effect=httpx.ConnectError("nope")):
        resp = client.post("/api/providers/test", json={"profile_id": "prof-test"})
    assert resp.status_code == 502, resp.text
    assert "nope" in resp.text


def test_test_provider_returns_502_when_provider_rejects_key():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(
        httpx.Response(401, json={"error": {"message": "Invalid API Key"}})
    )):
        resp = client.post("/api/providers/test", json={"profile_id": "prof-test"})
    assert resp.status_code == 502, resp.text
    body = resp.json()
    assert body["error"]
    assert "401" in body["error"] or "Invalid" in body["error"]


def test_test_provider_model_matches_exact():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
        {"id": "whisper-large-v3-turbo"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-uuid-1",
        })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "ok"
    assert body["model"] == "openai/gpt-oss-120b"


def test_test_provider_model_matches_case_insensitive():
    client = _make_client()
    from config import settings
    settings.provider_profiles[0]["models"][0]["name"] = "OpenAI/GPT-OSS-120B"
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-uuid-1",
        })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "ok"


def test_test_provider_model_matches_provider_prefix():
    client = _make_client()
    from config import settings
    settings.provider_profiles[0]["models"][0]["name"] = "gpt-oss-120b"
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-uuid-1",
        })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "ok"


def test_test_provider_model_422_lists_available_names():
    client = _make_client()
    from config import settings
    settings.provider_profiles[0]["models"][0]["name"] = "gpt-4-typo"
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
        {"id": "llama-3.1-70b"},
        {"id": "mixtral-8x7b"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-uuid-1",
        })
    assert resp.status_code == 422, resp.text
    body = resp.json()
    assert body["error"]
    assert ("gpt-oss-120b" in body["error"]
            or "llama-3.1-70b" in body["error"])


def test_test_provider_model_404_for_unknown_model_id():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "openai/gpt-oss-120b"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-does-not-exist",
        })
    assert resp.status_code == 404, resp.text


def test_test_provider_model_probes_real_asr_endpoint(monkeypatch):
    from core.asr_engine import ASRManager

    called = []

    async def fake_transcribe(self, url, api_key, model, *_args, **kwargs):
        called.append((url, bool(api_key), model, kwargs.get("allow_empty")))
        return "", "en", "Test Profile"

    monkeypatch.setattr(ASRManager, "_transcribe_compatible", fake_transcribe)
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "whisper-large-v3-turbo"},
    ]))):
        resp = client.post("/api/providers/test-model", json={
            "profile_id": "prof-test", "model_id": "m-uuid-2",
        })

    assert resp.status_code == 200, resp.text
    assert resp.json()["tested"] == "asr"
    assert called == [("https://mock-provider/v1/audio/transcriptions", True, "whisper-large-v3-turbo", True)]


def test_list_provider_models_returns_sorted_unique_ids():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", new=_async_return(_mock_models_response([
        {"id": "gpt-5"},
        {"id": "claude-sonnet-4"},
        {"id": "gpt-5"},
        {"id": ""},
    ]))):
        resp = client.post("/api/providers/models", json={"profile_id": "prof-test"})
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"models": ["claude-sonnet-4", "gpt-5"]}


def test_list_provider_models_rejects_empty_and_non_loopback_http():
    from config import settings

    client = _make_client()
    settings.provider_profiles[0]["base_url"] = ""
    empty_resp = client.post("/api/providers/models", json={"profile_id": "prof-test"})
    assert empty_resp.status_code == 422

    settings.provider_profiles[0]["base_url"] = "http://192.168.1.50:8317/v1"
    unsafe_resp = client.post("/api/providers/models", json={"profile_id": "prof-test"})
    assert unsafe_resp.status_code == 502
    assert "API Base URL" in unsafe_resp.json()["error"]


def test_list_provider_models_returns_502_when_unreachable():
    client = _make_client()
    with patch.object(httpx.AsyncClient, "get", side_effect=httpx.ConnectError("refused")):
        resp = client.post("/api/providers/models", json={"profile_id": "prof-test"})
    assert resp.status_code == 502
    assert "refused" in resp.json()["error"]
