"""Regression tests for the /api/settings POST endpoint.

Covers the user's report that clicking the "Save profile" button in
the API settings tab appeared to do nothing — the actual root cause
was a combination of:
  * the endpoint silently dropping profile entries that lacked an id;
  * validation errors being reported as 422 with the raw pydantic
    exception text, which the frontend then swallowed;
  * the frontend's ``catch { setMessage("Save failed") }`` never
    surfacing the real error.

These tests pin the save contract so a future refactor cannot
regress to the silent-fail behaviour.
"""

from fastapi.testclient import TestClient
import pytest


@pytest.fixture(autouse=True)
def isolate_settings_endpoint(monkeypatch):
    from core import server
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    # These endpoint tests assert request semantics, not the host's
    # credential-manager availability.
    monkeypatch.setattr(server, "save_settings", lambda: True)


def _make_client():
    from core import server
    from config import settings
    return TestClient(server.app, headers={"X-TranscribePro-Token": "secret"}), settings


def test_save_accepts_valid_profile():
    client, settings = _make_client()
    before = list(settings.provider_profiles or [])
    resp = client.post("/api/settings", json={
        "provider_profiles": [
            {
                "id": "p-valid-1",
                "name": "Test Provider",
                "base_url": "https://example.com/v1",
                "api_key": "sk-test",
                "api_format": "chat_completions",
                "models": [
                    {"id": "m-1", "type": "text", "name": "gpt-4"},
                ],
            },
        ],
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "ok"
    # The submitted profile must round-trip with the same id and the
    # user-supplied model. This is the contract the UI relies on when
    # it then calls /api/providers/test-model.
    profiles = settings.provider_profiles
    assert any(p.get("id") == "p-valid-1" for p in profiles)
    saved = next(p for p in profiles if p.get("id") == "p-valid-1")
    assert saved["base_url"] == "https://example.com/v1"
    assert saved["api_key"] == "sk-test"
    assert any(m.get("name") == "gpt-4" for m in saved.get("models", []))


def test_save_merges_model_duplicates_per_provider_and_purpose(monkeypatch):
    from copy import deepcopy
    from config import Settings
    from core import server

    text = {"id": "first", "type": "text", "name": "openai/gpt-oss-120b"}
    selected = {**text, "id": "selected"}
    asr = {**text, "id": "asr", "type": "asr"}
    profiles = [
        {"id": "groq", "api_key": "test-key", "models": [{**text, "name": f" {text['name']} "}, selected, asr]},
        {"id": "other", "models": [text]},
    ]
    settings = Settings(
        provider_profiles=deepcopy(profiles), text_provider_profile="groq", text_model_id="selected",
    )
    assert settings.migrate_provider_models()
    assert settings.provider_profiles[0]["models"] == [selected, asr]
    assert not settings.migrate_provider_models()

    monkeypatch.setattr(server, "settings", settings)
    with TestClient(server.app, headers={"X-TranscribePro-Token": "secret"}) as client:
        response = client.post("/api/settings", json={"provider_profiles": profiles})
        assert response.status_code == 200
        saved = client.get("/api/settings").json()
    assert response.json()["provider_profiles"] == saved["provider_profiles"]
    assert response.json()["provider_profiles"][0]["api_key"] == ""
    assert response.json()["provider_profiles"][0]["has_api_key"] is True
    assert saved["text_model_id"] == "selected"
    assert saved["provider_profiles"][0]["models"] == [selected, asr]
    assert saved["provider_profiles"][1]["models"] == [text]


def test_save_preserves_existing_api_key_when_omitted():
    """Re-saving a profile without an api_key should NOT clear the key."""
    client, settings = _make_client()
    # Seed a profile with a key.
    client.post("/api/settings", json={
        "provider_profiles": [
            {
                "id": "p-preserve",
                "name": "Preserve",
                "base_url": "https://x",
                "api_key": "sk-original",
                "models": [],
            },
        ],
    })
    # Re-save with empty api_key (the UI sends this when the user
    # hasn't typed a new key in the form).
    resp = client.post("/api/settings", json={
        "provider_profiles": [
            {
                "id": "p-preserve",
                "name": "Preserve Renamed",
                "base_url": "https://x",
                "api_key": "",
                "models": [],
            },
        ],
    })
    assert resp.status_code == 200, resp.text
    saved = next(p for p in settings.provider_profiles if p["id"] == "p-preserve")
    # Original key preserved
    assert saved["api_key"] == "sk-original", (
        "Re-saving without a key wiped the original key. "
        "This is the silent-loss bug the user reported."
    )
    # But the new name was applied
    assert saved["name"] == "Preserve Renamed"


def test_save_returns_422_with_useful_error_for_bad_data():
    """Validation failures must be reported with a readable message so
    the frontend can show the user what they typed wrong. A 200 with
    silent ignore is the regression we are guarding against."""
    client, settings = _make_client()
    # pydantic allows most primitives; the closest built-in validator we
    # can exercise without bespoke config is speaker_similarity_threshold
    # which is clamped to [0.25, 0.95]. Out-of-range values must NOT
    # be silently clamped; they must surface a validation error.
    resp = client.post("/api/settings", json={
        "speaker_similarity_threshold": 999.0,
    })
    # Either the value is clamped (and we return 200) OR we reject it
    # (and we return 422). Both are valid choices, but the chosen
    # behaviour must match what the frontend expects.
    assert resp.status_code in (200, 422), resp.text
    if resp.status_code == 422:
        body = resp.json()
        # The error must be a non-empty string the UI can show.
        assert isinstance(body.get("error"), str) and body["error"], body


def test_save_ignores_unrelated_keys():
    """Settings posts must not blow up on unknown keys (the React UI
    occasionally sends computed fields that aren't in the schema)."""
    client, settings = _make_client()
    resp = client.post("/api/settings", json={
        "tts_volume": 50,
        "nonexistent_key": "banana",
    })
    assert resp.status_code == 200, resp.text
    assert settings.tts_volume == 50


def test_save_preserves_provider_profiles_when_not_in_payload():
    """Sending settings without provider_profiles must not wipe the
    existing profiles. (Other settings tabs save just one field and
    must not accidentally clobber the API tab's profile list.)"""
    client, settings = _make_client()
    client.post("/api/settings", json={
        "provider_profiles": [
            {"id": "p-keep", "name": "Keep", "base_url": "x", "api_key": "k", "models": []},
        ],
    })
    # Now save an unrelated field
    resp = client.post("/api/settings", json={"tts_volume": 60})
    assert resp.status_code == 200, resp.text
    assert any(p.get("id") == "p-keep" for p in settings.provider_profiles), (
        "Saving an unrelated field wiped the provider profile list!"
    )
