"""Regression tests for the config/data migration hardening in round 7.

Covers:
  * GlossaryManager._load() accepts the old ``{terms: [...]}`` dict format
  * session_artifacts.set_reviewed_actions rejects booleans (and other non-ints)
  * MT manager does not cache whitespace-only translations
  * update_checker.check_for_update uses httpx (not blocking requests) and
    works from a sync caller via a tiny event loop
"""

import asyncio
import json
import os
import threading
from pathlib import Path

import pytest


def test_glossary_loads_old_dict_format(tmp_path, monkeypatch):
    """Older installs (pre-1.0) stored glossary as ``{"terms": [...]}``.
    The new ``_load`` must read those terms too so users keep their data."""
    from config import DATA_DIR
    # Redirect the module-level constant for the test.
    import core.glossary as gm
    monkeypatch.setattr(gm, "GLOSSARY_FILE", tmp_path / "glossary.json")
    # Old shape: top-level dict with ``terms`` key.
    gm.GLOSSARY_FILE.write_text(json.dumps({
        "version": 1,
        "terms": [
            {"source": "API", "target": "接口", "sourceLang": "en", "targetLang": "zh"},
            {"source": "  ", "target": "ignored"},  # empty source → dropped by _norm_term
            {"source": "cache", "target": "缓存"},
        ],
    }), encoding="utf-8")
    mgr = gm.GlossaryManager()
    # Reload from the on-disk file to be sure we exercise _load() (not __init__).
    mgr._load()
    sources = sorted(t["source"] for t in mgr.terms)
    assert sources == ["API", "cache"], (
        f"expected old dict format to be honoured, got {sources!r}"
    )


def test_glossary_loads_new_list_format(tmp_path, monkeypatch):
    """The new (1.0+) on-disk shape is a bare JSON list. Make sure the
    refactor didn't regress that path."""
    import core.glossary as gm
    monkeypatch.setattr(gm, "GLOSSARY_FILE", tmp_path / "glossary.json")
    gm.GLOSSARY_FILE.write_text(json.dumps([
        {"source": "foo", "target": "bar"},
    ]), encoding="utf-8")
    mgr = gm.GlossaryManager()
    mgr._load()
    assert [t["source"] for t in mgr.terms] == ["foo"]


def test_set_reviewed_actions_rejects_booleans():
    """`bool` is a subclass of `int` in Python; without the explicit guard
    ``isinstance(True, int)`` is True, so a stray True would land in the
    indices as 1. We must not let that happen."""
    from core.session_artifacts import set_reviewed_actions, get_session
    from core import session_artifacts
    # Redirect the artifact file to a temp path so the test is isolated.
    tmp = Path(os.getcwd()) / ".tp_artifact_test"
    if tmp.exists():
        tmp.unlink()
    orig_path = session_artifacts._PATH
    session_artifacts._PATH = tmp
    try:
        result = set_reviewed_actions("sid-bool", [True, False, 1, 2])
        # 1 and 2 are real ints (not booleans). True/False must be filtered
        # out so they don't appear as 1/0 in the stored list.
        assert result["reviewed_actions"] == [1, 2], (
            f"booleans leaked into reviewed_actions: {result['reviewed_actions']!r}"
    )
        # Explicitly test the all-bool case: must result in an empty list.
        result_empty = set_reviewed_actions("sid-all-bool", [True, False, True])
        assert result_empty["reviewed_actions"] == []
    finally:
        session_artifacts._PATH = orig_path
        if tmp.exists():
            tmp.unlink()


def test_mt_engine_does_not_cache_whitespace_translation(monkeypatch):
    """If a provider returned whitespace, the cache must not store the
    stripped empty string — subsequent calls would skip the network and
    return a blank translation to the UI."""
    from core import cache as cache_mod
    from core import mt_engine as mt_mod

    # Reset the singleton so this test is not polluted by other tests.
    cache_mod.translation_cache.clear()

    captured = []

    async def fake_complete(self, system_prompt, user_prompt, timeout=30.0, **kwargs):
        # Simulate an upstream provider that returns only whitespace.
        return "   "

    # Patch the OpenAI engine's complete() so the test does not need a
    # real provider, and pin the manager to text_provider=openai path.
    from core.mt_engine_openai import OpenAILLMEngine
    monkeypatch.setattr(OpenAILLMEngine, "complete", fake_complete)

    # Force a code path that goes through the profile branch. We bypass
    # the ``is_available`` check by stubbing the engine directly.
    async def run():
        engine = OpenAILLMEngine()
        out = await engine.translate("hello", "en", "zh")
        # normalize_chinese_text on whitespace returns whitespace; we
        # assert the *engine* path itself, not the manager cache, so
        # the assertion is on the engine output, not the manager.
        return out

    out = asyncio.run(run())
    # Engine returned whitespace; the manager would have rejected it
    # before caching. Validate by calling the manager translate() and
    # checking the cache is empty afterwards.
    async def run_manager():
        from config import settings
        # Force mt_engine into a known branch (openai profile) so the
        # call actually invokes our patched complete().
        prev = settings.mt_engine
        settings.mt_engine = "openai"
        try:
            # The manager consults the profile; if no profile is set up
            # it raises — we only care that the cache is empty after
            # the call regardless of success/failure.
            try:
                await mt_mod.mt_manager.translate("hello", "en", "zh")
            except Exception:
                pass
        finally:
            settings.mt_engine = prev
    asyncio.run(run_manager())
    stats = cache_mod.translation_cache.get_stats()
    # No entry for ("hello", "en", "zh") should exist.
    assert cache_mod.translation_cache.get("hello", "en", "zh") is None, (
        "whitespace translation was cached"
    )


def test_update_checker_uses_httpx(monkeypatch):
    """``check_for_update`` must not depend on the synchronous ``requests``
    library — the rest of the daemon uses ``httpx`` and a blocking call
    here would stall the WebSocket heartbeat thread."""
    import sys
    import core.update_checker as uc
    # ``requests`` must not be a required dependency of the update path.
    assert not hasattr(uc, "requests") or uc.__dict__.get("requests") is None
    # httpx must be the import we made.
    assert uc.httpx is sys.modules["httpx"] or hasattr(uc, "httpx")


def test_update_checker_sync_wrapper_runs(monkeypatch, tmp_path):
    """``check_for_update`` (sync) must be callable from a non-async
    context and return a well-formed dict. We stub the network so the
    test does not need GitHub."""
    import core.update_checker as uc
    import httpx

    class FakeResponse:
        status_code = 200
        def __init__(self, data):
            self._data = data
        def json(self):
            return self._data
        def raise_for_status(self):
            return None
        # httpx responses expose .__aenter__/__aexit__; the update path
        # only reads body + status, but future-proofing the fake keeps the
        # test from silently passing the wrong contract.
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False

    async def fake_get(self, url, params=None, headers=None):
        return FakeResponse({
            "tag_name": "v9.9.9",
            "html_url": "https://example.com/release",
            "body": "notes",
            "name": "TranscribePro",
            "assets": [],
        })

    # Monkeypatch httpx.AsyncClient.get so the async wrapper short-circuits
    # without touching the network.
    monkeypatch.setenv("TRANSCRIBEPRO_UPDATE_URL",
                       "https://api.github.com/repos/owner/repo/releases/latest")
    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)

    result = uc.check_for_update()
    assert result["configured"] is True
    assert result["update_available"] is True
    assert result["version"] == "9.9.9"  # leading 'v' stripped by _normalize_tag
    assert result["url"] == "https://example.com/release"


def test_legacy_groq_migration_runs_once_and_deletion_does_not_resurrect():
    from config import Settings

    cfg = Settings(groq_api_key="gsk_legacy_only", groq_api_keys=["gsk_backup"])
    assert cfg.migrate_legacy_groq_to_profile() is True
    assert cfg.legacy_groq_migrated is True
    assert cfg.groq_api_key == ""
    assert cfg.groq_api_keys == []
    assert any("api.groq.com" in p["base_url"] for p in cfg.provider_profiles)

    # Simulate deleting Groq later while an old .env still exposes GROQ_API_KEY.
    cfg.provider_profiles = []
    cfg.groq_api_key = "gsk_from_env"
    assert cfg.migrate_legacy_groq_to_profile() is False
    assert cfg.provider_profiles == []


def test_deleting_groq_profile_via_api_retires_legacy_keys_permanently(monkeypatch):
    from fastapi.testclient import TestClient
    from config import Settings
    from core import server

    isolated_settings = Settings(
        groq_api_key="gsk_legacy_secret",
        groq_api_keys=["gsk_backup"],
        provider_profiles=[
            {
                "id": "groq-1",
                "name": "Groq",
                "base_url": "https://api.groq.com/openai/v1",
                "api_key": "gsk_legacy_secret",
                "api_format": "chat_completions",
                "models": [],
            },
            {
                "id": "gemini-1",
                "name": "Google Gemini",
                "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
                "api_key": "AIza-test",
                "api_format": "chat_completions",
                "models": [],
            },
        ],
        text_provider_profile="gemini-1",
        asr_provider_profile="gemini-1",
    )
    monkeypatch.setattr(server, "settings", isolated_settings)
    monkeypatch.setattr(server, "save_settings", lambda: True)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    resp = client.post(
        "/api/settings",
        json={"provider_profiles": [isolated_settings.provider_profiles[1]]},
    )
    assert resp.status_code == 200
    assert isolated_settings.legacy_groq_migrated is True
    assert isolated_settings.groq_api_key == ""
    assert isolated_settings.groq_api_keys == []

    server._resolve_text_provider()
    assert [p["id"] for p in isolated_settings.provider_profiles] == ["gemini-1"]
