import asyncio

import httpx
import pytest

from config import settings
from core.cache import translation_cache
from core.glossary import glossary_manager
from core.mt_engine import MTManager


@pytest.mark.asyncio
@pytest.mark.parametrize("engine", ["auto", "local_ollama"])
async def test_old_request_cannot_replace_translation_after_glossary_edit(monkeypatch, tmp_path, engine):
    from core import glossary, mt_engine_ollama

    monkeypatch.setattr(glossary, "GLOSSARY_FILE", tmp_path / "glossary.json")
    monkeypatch.setattr(glossary_manager, "terms", [])
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "mt_engine", engine)
    translation_cache.clear()
    old_term = {"source": "API", "sourceLang": "zh", "targetLang": "fr", "target": "old wording"}
    assert glossary_manager.add_term(old_term)
    started, release = asyncio.Event(), asyncio.Event()

    async def response_text(prompt):
        if "old wording" in prompt:
            started.set()
            await release.wait()
            return "old wording"
        assert "new wording" in prompt
        return "new wording"

    async def complete(prompt, *args, **kwargs):
        return await response_text(prompt), "provider"

    async def post(url, *, json, **kwargs):
        text = await response_text(json["messages"][0]["content"])
        return httpx.Response(200, json={"message": {"content": text}}, request=httpx.Request("POST", url))

    manager = MTManager()
    monkeypatch.setattr(manager, "_complete_text_provider", complete)
    monkeypatch.setattr(mt_engine_ollama, "provider_post", post)
    args = ("使用 API。", "zh", "fr")
    in_flight = asyncio.create_task(manager.translate(*args))
    try:
        await asyncio.wait_for(started.wait(), 2)
        assert await asyncio.to_thread(glossary_manager.update_term, 0, {**old_term, "target": "new wording"})
        assert (await manager.translate(*args))[0] == "new wording"
        release.set()
        assert (await in_flight)[0] == "old wording"
        assert await manager.translate(*args) == ("new wording", "cache")
    finally:
        in_flight.cancel()
        await asyncio.gather(in_flight, return_exceptions=True)
        translation_cache.clear()
