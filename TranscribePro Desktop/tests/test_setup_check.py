"""Readiness must reflect inference failures, without real network or devices."""
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def setup(monkeypatch):
    from config import settings
    from core import server
    from core.asr_engine import asr_manager
    from core.mt_engine import mt_manager
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "asr_engine", "cloud")
    monkeypatch.setattr(settings, "mt_engine", "auto")
    async def asr(*args, **kwargs):
        assert kwargs["allow_empty"] is True
        return "", "en", "test"
    async def mt(*args, **kwargs):
        return "OK", "test"
    monkeypatch.setattr(asr_manager, "transcribe", asr)
    monkeypatch.setattr(mt_manager, "_complete_text_provider", mt)
    return TestClient(server.app, headers={"X-TranscribePro-Token": "secret"}), asr_manager, mt_manager


def test_setup_probes_both_inference_paths(setup, monkeypatch):
    client, asr, mt = setup
    assert client.post('/api/setup/check').json()['ok'] is True
    async def denied(*args, **kwargs):
        raise RuntimeError('ASR quota exhausted')
    monkeypatch.setattr(asr, 'transcribe', denied)
    result = client.post('/api/setup/check').json()
    assert result['ok'] is False
    assert result['checks'][0]['message'] == 'ASR quota exhausted'
    assert result['checks'][1]['ok'] is True


def test_local_model_must_be_loaded_and_prepare_can_retry(setup, monkeypatch):
    from config import settings
    client, asr, _ = setup
    monkeypatch.setattr(settings, 'asr_engine', 'local')
    monkeypatch.setattr(asr, 'local_status', lambda: {'available': True, 'loaded': False})
    assert client.post('/api/setup/check').json()['ok'] is False
    def prepare(*, retry):
        assert retry is True
        raise RuntimeError('disk full')
    monkeypatch.setattr(asr, '_ensure_local_model', prepare)
    response = client.post('/api/asr/prepare')
    assert response.status_code == 503
    assert response.json()['error'] == 'disk full'


def test_missing_ollama_model_cannot_be_ready(setup, monkeypatch):
    import httpx
    from config import settings
    from core import server
    client, _, _ = setup
    monkeypatch.setattr(settings, 'mt_engine', 'local_ollama')
    monkeypatch.setattr(settings, 'ollama_base_url', 'http://localhost:11434')
    monkeypatch.setattr(settings, 'ollama_model', 'missing:latest')
    class FakeClient:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, url, json):
            assert url.endswith('/api/chat')
            assert json['model'] == 'missing:latest'
            return httpx.Response(404, request=httpx.Request('POST', url))
    monkeypatch.setattr(server.httpx, 'AsyncClient', FakeClient)
    result = client.post('/api/setup/check').json()
    assert result['ok'] is False
    assert result['checks'][1]['id'] == 'ollama'
    assert result['checks'][1]['ok'] is False
