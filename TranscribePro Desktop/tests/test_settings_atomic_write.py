"""Regression tests for the atomic settings.json write path.

`save_settings` reads settings.json first (to diff removed provider
profiles) and only then rewrites it. On SMB shares and some cloud-sync
folders the Windows redirector keeps a short-lived hold on the file it
just read, so `os.replace(tmp, settings.json)` is refused with
WinError 5 even though every handle is closed. Before `_write_settings_file`
existed, every save on such a filesystem returned False and rolled back
the keyring entries it had just written, which the user experienced as
"my API key will not stick".

These tests pin both halves of the contract:
  * a refused rename must not lose the settings write;
  * a successful rename must stay the fast path (fallback is not gratuitous).
"""

import json
from pathlib import Path

import pytest


@pytest.fixture
def settings_module(tmp_path, monkeypatch):
    import config

    monkeypatch.setattr(config, "_SETTINGS_FILE", tmp_path / "settings.json")
    monkeypatch.setattr(config, "_save_keyring_secret", lambda name, value: True)
    monkeypatch.setattr(config.settings, "provider_profiles", [{
        "id": "provider-1",
        "name": "Test",
        "base_url": "https://example.test/v1",
        "api_key": "secret-profile-key",
        "text_model": "model",
        "asr_model": "asr",
        "tts_model": "tts",
    }])
    return config


def test_save_succeeds_when_rename_is_refused(settings_module, monkeypatch):
    """Refused os.replace must degrade to an in-place write, not fail the save."""
    config = settings_module
    real_replace = config.os.replace

    def refuse_replace(src, dst):
        raise PermissionError(13, "Access is denied", str(dst))

    monkeypatch.setattr(config.os, "replace", refuse_replace)
    monkeypatch.setattr(config.time, "sleep", lambda _seconds: None)

    assert config.save_settings() is True
    payload = json.loads(config._SETTINGS_FILE.read_text(encoding="utf-8"))
    assert payload["provider_profiles"][0]["id"] == "provider-1"
    assert "api_key" not in payload["provider_profiles"][0], (
        "fallback write must still keep secrets out of settings.json"
    )
    assert not config._SETTINGS_FILE.with_suffix(".json.tmp").exists(), (
        "the fallback must clean up its temp file"
    )
    monkeypatch.setattr(config.os, "replace", real_replace)


def test_rename_is_retried_before_falling_back(settings_module, monkeypatch):
    """A transient refusal must be absorbed by retry, not by the fallback."""
    config = settings_module
    calls = {"n": 0}
    real_replace = config.os.replace

    def flaky_replace(src, dst):
        calls["n"] += 1
        if calls["n"] == 1:
            raise PermissionError(13, "Access is denied", str(dst))
        return real_replace(src, dst)

    monkeypatch.setattr(config.os, "replace", flaky_replace)
    monkeypatch.setattr(config.time, "sleep", lambda _seconds: None)

    assert config.save_settings() is True
    assert calls["n"] >= 2, "the rename should have been retried"
    assert config._SETTINGS_FILE.read_text(encoding="utf-8").strip().endswith("}")

    monkeypatch.setattr(config.os, "replace", real_replace)


def test_fallback_write_still_produces_valid_json(settings_module, monkeypatch):
    """A refused rename must not leave a truncated or empty settings.json."""
    config = settings_module
    monkeypatch.setattr(
        config.os,
        "replace",
        lambda src, dst: (_ for _ in ()).throw(PermissionError(13, "denied", str(dst))),
    )
    monkeypatch.setattr(config.time, "sleep", lambda _seconds: None)

    # Seed a pre-existing file so the read-then-write order matches the caller.
    config._SETTINGS_FILE.write_text(json.dumps({"provider_profiles": [{"id": "gone"}]}), encoding="utf-8")
    _ = config._load_json_settings()

    assert config.save_settings() is True
    payload = json.loads(config._SETTINGS_FILE.read_text(encoding="utf-8"))
    assert isinstance(payload, dict) and payload, "settings.json must not be empty"
    assert isinstance(payload.get("provider_profiles"), list)
