import io
import json
import subprocess
import sys

import httpx
import pytest


def test_test_profile_cannot_use_user_config_or_credential_backend():
    from pathlib import Path
    import keyring
    import config
    from keyring.backends.null import Keyring
    assert config.DATA_DIR.is_relative_to(Path(__file__).resolve().parents[1] / ".pytest-data")
    assert isinstance(keyring.get_keyring(), Keyring)


def test_embedded_runtime_isolation_disables_user_site_packages():
    result = subprocess.run([sys.executable, "-I", "-c",
                             "import json,site,sys; print(json.dumps([sys.flags.no_user_site,site.ENABLE_USER_SITE]))"],
                            capture_output=True, text=True, check=True)
    assert json.loads(result.stdout) == [1, False]


@pytest.fixture
def secret(monkeypatch):
    from config import settings
    value = "audit-provider-" + "x" * 350
    monkeypatch.setattr(settings, "provider_profiles", [{"id": "audit", "api_key": value}])
    return value


@pytest.mark.parametrize("kind", ["json", "text", "list"])
def test_provider_error_redacts_before_truncating(secret, kind):
    from core.errors import http_error_detail
    message = "Rejected credential: " + secret
    response = (httpx.Response(401, json={"error": {"message": message}}) if kind == "json" else
                httpx.Response(401, json=[message]) if kind == "list" else
                httpx.Response(401, text=message))
    detail = http_error_detail(response)
    assert secret[:40] not in detail
    assert "REDACTED" in detail
    assert len(detail) <= 300


def test_live_error_payload_and_history_do_not_expose_keys(secret):
    from core.errors import ErrorHandler, ErrorSeverity, error_payload
    text = "Provider rejected " + secret
    assert secret not in error_payload(RuntimeError(text))["message"]
    handler = ErrorHandler()
    handler.handle(ErrorSeverity.ERROR, "provider", text)
    assert secret not in handler.get_history()[0].message


def test_log_formatter_redacts_full_exception_chain(secret):
    from core.diagnostics import safe_log_format
    from loguru import logger
    output = io.StringIO()
    sink = logger.add(output, format=safe_log_format)
    try:
        try:
            try:
                raise ValueError("Upstream echoed " + secret)
            except ValueError as cause:
                raise RuntimeError("Translation failed") from cause
        except RuntimeError:
            logger.exception("Provider failure " + secret)
    finally:
        logger.remove(sink)
    logged = output.getvalue()
    assert secret not in logged
    assert "REDACTED" in logged
    assert "Traceback" in logged and "ValueError" in logged and "RuntimeError" in logged


def test_connection_error_endpoint_does_not_echo_key(secret, monkeypatch):
    from fastapi.testclient import TestClient
    from config import settings
    from core import server
    monkeypatch.setattr(server, "DAEMON_TOKEN", "audit")
    monkeypatch.setattr(settings, "provider_profiles", [{"id": "audit", "api_key": secret, "base_url": "https://example.invalid/v1"}])

    async def fail(*args, **kwargs):
        raise httpx.ConnectError("Connection rejected " + secret)

    monkeypatch.setattr(httpx.AsyncClient, "get", fail)
    response = TestClient(server.app).post("/api/providers/test", json={"profile_id": "audit"}, headers={"X-TranscribePro-Token": "audit"})
    assert response.status_code == 502
    assert secret not in response.text
    assert "REDACTED" in response.text


def test_legacy_profile_key_is_migrated_only_after_secure_persistence(tmp_path, monkeypatch):
    import config
    secret = "audit-legacy-" + "key" * 8
    path = tmp_path / "settings.json"
    profile = {"id": "legacy", "api_key": secret, "models": []}
    path.write_text(json.dumps({"provider_profiles": [profile]}), encoding="utf-8")
    monkeypatch.setattr(config, "_SETTINGS_FILE", path)
    monkeypatch.setattr(config.settings, "provider_profiles", [profile.copy()])
    monkeypatch.setattr(config, "_load_keyring_secret", lambda name: None)
    monkeypatch.setattr(config, "_save_keyring_secret", lambda *args: False)
    assert config._migrate_plaintext_secrets() is False
    assert secret in path.read_text(encoding="utf-8")
    stored = {}

    def save(name, value):
        stored[name] = value
        return True

    monkeypatch.setattr(config, "_save_keyring_secret", save)
    assert config._migrate_plaintext_secrets() is True
    assert secret not in path.read_text(encoding="utf-8")
    assert stored["provider:legacy"] == secret


@pytest.mark.parametrize("url", ["http://api.example/v1", "http://192.168.1.10/v1", "http://localhost.evil/v1",
                                 "http://127.0.0.1.evil/v1", "http://2130706433/v1", "http://[::]/v1",
                                 "https://user:password@example.com/v1", "file:///api", "//localhost/api",
                                 "https://example.com/v1#fragment"])
def test_provider_url_rejects_plaintext_remote_and_credentials(url):
    from core.provider_http import provider_url
    with pytest.raises(ValueError, match="API Base URL"):
        provider_url(url)


@pytest.mark.parametrize("url", ["https://api.example/v1", "https://192.168.1.10/v1", "http://127.0.0.1:11434",
                                 "http://127.0.0.2/api", "http://[::1]:11434"])
def test_provider_url_preserves_secure_or_loopback_endpoints(url):
    from core.provider_http import provider_url
    assert provider_url(url) == url


@pytest.mark.asyncio
async def test_asr_text_tts_and_probes_reject_remote_http_before_network(monkeypatch):
    import numpy as np
    from config import settings
    from core.asr_engine import ASRManager
    from core.mt_engine_openai import OpenAILLMEngine
    from core.tts_engine import TTSManager
    from core import server

    def unexpected_client(*args, **kwargs):
        raise AssertionError("Unsafe URL reached the HTTP client")

    monkeypatch.setattr(httpx, "AsyncClient", unexpected_client)
    monkeypatch.setattr(settings, "provider_profiles", [{"id": "audit", "base_url": "http://192.168.1.10/v1",
                                                        "api_key": "audit-key", "text_model": "model"}])
    monkeypatch.setattr(settings, "text_provider_profile", "audit")
    monkeypatch.setattr(settings, "asr_provider_profile", "audit")
    monkeypatch.setattr(settings, "tts_provider_profile", "audit")
    monkeypatch.setattr(settings, "api_provider", "custom_openai")
    monkeypatch.setattr(settings, "groq_api_key", "")
    monkeypatch.setattr(settings, "groq_api_keys", [])
    monkeypatch.setattr(settings, "asr_engine", "custom_openai")
    monkeypatch.setattr(settings, "mt_engine", "auto")
    for operation in (lambda: OpenAILLMEngine().complete("Translate", "test"),
                      lambda: TTSManager()._synthesize_openai("test"),
                      lambda: ASRManager()._transcribe_compatible("http://192.168.1.10/v1/audio/transcriptions",
                                                                "audit-key", "model", np.zeros(1600), 16000, "en", "test")):
        with pytest.raises(ValueError, match="API Base URL"):
            await operation()
    response = await server.test_provider({"profile_id": "audit"})
    assert response.status_code == 502 and b"API Base URL" in response.body
    checks = await server.provider_connectivity()
    assert checks["ok"] is False and "API Base URL" in checks["message"]


@pytest.mark.asyncio
async def test_https_provider_does_not_follow_plaintext_redirect(monkeypatch):
    from config import settings
    from core.mt_engine_openai import OpenAILLMEngine
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(302, headers={"Location": "http://remote.invalid/steal"})

    original = httpx.AsyncClient

    def client(**kwargs):
        assert kwargs["trust_env"] is True
        return original(transport=httpx.MockTransport(respond), **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", client)
    monkeypatch.setattr(settings, "provider_profiles", [{"id": "audit", "base_url": "https://api.example/v1",
                                                        "api_key": "audit-key", "text_model": "model"}])
    monkeypatch.setattr(settings, "text_provider_profile", "audit")
    with pytest.raises(RuntimeError, match="302"):
        await OpenAILLMEngine().complete("Translate", "test")
    assert len(requests) == 1 and requests[0].url.scheme == "https"


@pytest.mark.asyncio
async def test_local_ollama_http_ignores_proxy_and_pins_localhost(monkeypatch):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import threading
    from config import settings
    from core.mt_engine_ollama import OllamaEngine
    from core.provider_http import provider_url
    from core.cache import translation_cache

    seen = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            seen.append(self.path)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"models": []}')

        def do_POST(self):
            seen.append(self.path)
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            assert payload["model"] == "audit-model"
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"message": {"content": "bonjour"}}')

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as local:
        worker = threading.Thread(target=local.serve_forever, daemon=True)
        worker.start()
        try:
            base = f"http://localhost:{local.server_port}"
            assert provider_url(base) == f"http://127.0.0.1:{local.server_port}"
            monkeypatch.setenv("HTTP_PROXY", "http://unreachable.invalid:1")
            monkeypatch.setenv("ALL_PROXY", "http://unreachable.invalid:1")
            monkeypatch.setenv("NO_PROXY", "")
            monkeypatch.setattr(settings, "ollama_base_url", base)
            monkeypatch.setattr(translation_cache, "get", lambda *args: None)
            monkeypatch.setattr(translation_cache, "put", lambda *args, **kwargs: None)
            engine = OllamaEngine("audit-model")
            assert engine.is_available() is True
            assert await engine.translate("audit synthetic phrase", "en", "fr") == "bonjour"
        finally:
            local.shutdown()
            worker.join(timeout=2)
    assert seen == ["/api/tags", "/api/chat"]
