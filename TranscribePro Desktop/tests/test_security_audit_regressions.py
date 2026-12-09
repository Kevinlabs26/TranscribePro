"""Run the real extraction/redaction implementations against malicious inputs."""
import io
import tarfile

import pytest


@pytest.mark.parametrize("filtered", [True, False])
@pytest.mark.parametrize("kind", [tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.CHRTYPE])
def test_model_archive_rejects_links_and_devices(tmp_path, monkeypatch, filtered, kind):
    from core import model_fetch
    monkeypatch.setattr(model_fetch, "_TARFILE_FILTER_SUPPORTED", filtered)
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode="w") as tf:
        link = tarfile.TarInfo("pivot")
        link.type = kind
        link.linkname = "../outside"
        tf.addfile(link)
        payload = tarfile.TarInfo("pivot/pwned.txt")
        payload.size = 3
        tf.addfile(payload, io.BytesIO(b"bad"))
    archive.seek(0)
    with tarfile.open(fileobj=archive) as tf, pytest.raises(RuntimeError):
        model_fetch._safe_extract(tf, tmp_path / "dest")
    assert not (tmp_path / "outside/pwned.txt").exists()


def test_diagnostics_redacts_bearer_and_unlabelled_configured_keys(monkeypatch):
    from core import diagnostics
    secret = "audit-synthetic-secret-123456"
    monkeypatch.setattr(diagnostics.settings, "openai_api_key", secret)
    text = diagnostics.diagnostic_text({"error": f"Authorization: Bearer {secret}; failed {secret}",
                                        "url": "https://user:password@example.invalid/?token=synthetic"})
    assert secret not in text
    assert "user:password" not in text
    assert "token=synthetic" not in text


def test_update_metadata_rejects_plain_http_before_dns(monkeypatch):
    from core import public_http, update_checker
    monkeypatch.setattr(public_http.socket, "getaddrinfo", lambda *args: pytest.fail("Unexpected DNS"))
    with pytest.raises(ValueError, match="HTTPS"):
        update_checker._validate_update_url("http://public.example.invalid/releases.json")


def test_webhook_rejects_cleartext_and_url_credentials():
    from core.automation import _validate_webhook_url
    for url in ["http://example.invalid/hook", "https://user:password@example.invalid/hook"]:
        with pytest.raises(ValueError):
            _validate_webhook_url(url)


def test_diagnostics_redacts_google_and_github_tokens():
    from core import diagnostics

    google_key = "AIzaSyAuditSyntheticKey1234567890"
    github_token = "ghp_AuditSyntheticToken1234567890"
    redacted = diagnostics.redact_text(f"gemini={google_key} gh={github_token}")
    assert google_key not in redacted
    assert github_token not in redacted


def test_glossary_import_file_path_rejects_disallowed_targets_and_allows_csv(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from core import server
    from core.glossary import glossary_manager

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-audit-token")
    monkeypatch.setattr(glossary_manager, "import_from_text", lambda content, fmt="auto", mode="skip": {"added": 1, "updated": 0})

    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "test-audit-token"}

    txt_file = tmp_path / "notes.txt"
    txt_file.write_text("foo,bar\n", encoding="utf-8")
    bad_ext_resp = client.post("/api/glossary/import", json={"file_path": str(txt_file)}, headers=headers)
    assert bad_ext_resp.status_code == 400

    unc_resp = client.post("/api/glossary/import", json={"file_path": "\\\\attacker\\share\\terms.csv"}, headers=headers)
    assert unc_resp.status_code == 400

    csv_file = tmp_path / "terms.csv"
    csv_file.write_text("source,target\nAuditSrc,AuditDst\n", encoding="utf-8")
    ok_resp = client.post("/api/glossary/import", json={"file_path": str(csv_file), "mode": "skip"}, headers=headers)
    assert ok_resp.status_code == 200


def test_translation_cache_uses_sha256_keys():
    from core.cache import TranslationCache

    cache = TranslationCache()
    cache_key = cache._make_key("hello", "en", "zh")
    assert len(cache_key) == 64
    assert all(ch in "0123456789abcdef" for ch in cache_key)


def test_ws_stream_rejects_arbitrary_localhost_ports(monkeypatch):
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect
    from core import server

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-ws-token")
    client = TestClient(server.app)

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/stream", headers={"origin": "http://localhost:9999"}):
            pass

    with client.websocket_connect("/ws/stream", headers={"origin": "http://localhost:5175"}) as ws:
        ws.send_json({"type": "auth", "token": "test-ws-token"})
        assert ws.receive_json()["type"] == "status"
