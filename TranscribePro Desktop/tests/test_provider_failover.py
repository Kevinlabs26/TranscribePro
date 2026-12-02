import pytest


def test_asr_provider_prompt_stays_below_groq_limit():
    from core.asr_engine import ASR_PROVIDER_PROMPT_MAX_BYTES, _bounded_provider_prompt

    prompt = _bounded_provider_prompt("请使用简体中文记录。", "重要术语, " * 1000)

    assert prompt.startswith("请使用简体中文记录。")
    assert len(prompt.encode("utf-8")) <= ASR_PROVIDER_PROMPT_MAX_BYTES
    assert ASR_PROVIDER_PROMPT_MAX_BYTES < 896


@pytest.mark.asyncio
async def test_asr_tries_selected_backup_after_retryable_failure(monkeypatch):
    from config import settings
    from core.asr_engine import ASRManager

    profiles = [
        {"id": "primary", "name": "Primary", "base_url": "https://a/v1", "api_key": "a", "models": []},
        {"id": "backup", "name": "Backup", "base_url": "https://b/v1", "api_key": "b", "models": []},
    ]
    monkeypatch.setattr(settings, "provider_profiles", profiles)
    monkeypatch.setattr(settings, "asr_provider_profile", "primary")
    monkeypatch.setattr(settings, "text_provider_profile", "primary")
    monkeypatch.setattr(settings, "provider_failover_enabled", True)
    monkeypatch.setattr(settings, "provider_failover_profiles", ["backup"])
    monkeypatch.setattr(settings, "asr_engine", "custom_openai")
    monkeypatch.setattr(settings, "offline_mode", False)

    calls = []

    async def fake_transcribe(self, profile_id, *_args, **_kwargs):
        calls.append(profile_id)
        if profile_id == "primary":
            raise RuntimeError("provider failed with HTTP 429")
        return "bonjour", "fr", "Backup"

    monkeypatch.setattr(ASRManager, "_transcribe_profile", fake_transcribe)
    result = await ASRManager().transcribe([0.0], 16000, "fr")

    assert result[0] == "bonjour"
    assert calls == ["primary", "backup"]


def test_windows_keyring_write_is_mirrored_to_dpapi(monkeypatch):
    import config

    mirrored = []
    monkeypatch.setattr(config, "HAS_KEYRING", True)
    monkeypatch.setattr(config.keyring, "set_password", lambda *_args: None)
    monkeypatch.setattr(config, "_save_fallback_secret", lambda name, value: mirrored.append((name, value)) or True)

    assert config._save_keyring_secret("provider:test", "secret") is True
    assert mirrored == [("provider:test", "secret")]


def test_dpapi_fallback_round_trip(monkeypatch, tmp_path):
    import config

    monkeypatch.setattr(config, "_FALLBACK_SECRETS_FILE", tmp_path / "secrets.bin")
    assert config._save_fallback_secret("provider:test", "secret") is True
    assert config._load_fallback_secrets()["provider:test"] == "secret"
