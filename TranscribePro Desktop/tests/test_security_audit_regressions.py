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
