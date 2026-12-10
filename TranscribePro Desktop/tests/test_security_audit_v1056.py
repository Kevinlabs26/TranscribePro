import base64
import json
from pathlib import Path
from fastapi.testclient import TestClient
import pytest

from core import glossary as glossary_mod, phrases as phrases_pkg, server
from core.glossary import GlossaryManager
from core.gemini_live_turn import GeminiLiveError
from core.phrases.gemini_live_adapter import synthesize_phrase_via_gemini_live
from core.phrases.io_codec import export_phrases_csv
from core.phrases.store import PhraseStore


def test_csv_exports_neutralize_formula_injection_and_set_nosniff(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    csv_phrases = export_phrases_csv([
        {"category_name": "=CMD|'/C calc'!A0", "step_group": "+1+1", "source_text": "-2+3", "target_text": "@SUM(A1)", "target_lang": "fr", "favorite": True},
        {"category_name": "\t=1", "step_group": "  =HYPERLINK()", "source_text": "normal", "target_text": "normal", "target_lang": "en", "favorite": False},
    ])
    for dangerous in ("'=CMD|'/C calc'!A0", "'+1+1", "'-2+3", "'@SUM(A1)", "'\t=1", "'  =HYPERLINK()"):
        assert dangerous in csv_phrases

    monkeypatch.setattr(glossary_mod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = [{"source": "=1+1", "target": "@bad", "sourceLang": "+en", "targetLang": "-fr", "bidirectional": False}]
    csv_glossary = mgr.export_csv()
    for dangerous in ("'=1+1", "'@bad", "'+en", "'-fr"):
        assert dangerous in csv_glossary

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    try:
        resp_csv = client.get("/api/phrases/export", params={"format": "csv"})
        resp_json = client.get("/api/phrases/export", params={"format": "json"})
        assert resp_csv.headers.get("x-content-type-options") == "nosniff"
        assert resp_json.headers.get("x-content-type-options") == "nosniff"
    finally:
        phrases_pkg.phrase_store.close_all()


def test_phrasebook_dos_bounds_and_chunked_batch_delete(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    store = PhraseStore(tmp_path / "chunk_test.db")
    try:
        ids = [store.create_phrase({"source_text": f"s{i}", "target_text": f"t{i}"})["id"] for i in range(620)]
        assert store.batch_delete_phrases(ids) == 620
        assert store.list_phrases() == []
    finally:
        store.close_all()

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    try:
        assert client.post("/api/phrases/translate", json={"source_text": "x" * 1001, "target_lang": "fr"}).status_code == 422
        assert client.post("/api/phrases/batch-delete", json={"ids": list(range(1, 2002))}).status_code == 422
        assert client.post("/api/phrases/reorder", json={"ids": list(range(1, 2002))}).status_code == 422
        assert client.post("/api/phrases/categories/reorder", json={"ids": list(range(1, 2002))}).status_code == 422
        assert client.post("/api/phrases/import", json={"content": "a" * 2_000_001}).status_code == 413
        many_rows = "\n".join(f"src{i},tgt{i}" for i in range(2005))
        assert client.post("/api/phrases/import", json={"content": many_rows, "format": "csv"}).status_code == 422
    finally:
        phrases_pkg.phrase_store.close_all()


@pytest.mark.asyncio
async def test_gemini_live_adapter_caps_pcm_audio_response():
    oversized_b64 = base64.b64encode(b"\x00" * (11 * 1024 * 1024)).decode("ascii")
    frames = [
        json.dumps({"setupComplete": {}}),
        json.dumps({"serverContent": {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm", "data": oversized_b64}}]}}}),
    ]

    class FakeSocket:
        def __init__(self): self._it = iter(frames)
        async def send(self, _raw): pass
        async def close(self): pass
        def __aiter__(self): return self
        async def __anext__(self):
            try: return next(self._it)
            except StopIteration as exc: raise StopAsyncIteration from exc

    async def fake_connect(_key): return FakeSocket()

    with pytest.raises(GeminiLiveError, match="size limit"):
        await synthesize_phrase_via_gemini_live("AIza-test", "hello", "fr", connect_fn=fake_connect)


def test_preview_voice_whitelist_and_clear_cache_removes_phrase_audio(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    try:
        bad_voice = client.post("/api/gemini-live/preview-voice", json={"voice_name": "EvilVoice"})
        assert bad_voice.status_code == 422

        created = client.post("/api/phrases", json={"source_text": "你好", "target_text": "Bonjour"}).json()["phrase"]
        cache_dir = tmp_path / "data" / "phrase_cache"
        cache_dir.mkdir(parents=True, exist_ok=True)
        cached_wav = cache_dir / "deadbeef.audio"
        cached_wav.write_bytes(b"RIFF_FAKE")

        clear_resp = client.post("/api/data/clear", json={"history": False, "recordings": False, "stats": False, "cache": True})
        assert clear_resp.status_code == 200
        assert not cached_wav.exists()
        assert len(client.get("/api/phrases").json()["phrases"]) == 1
        assert client.get("/api/phrases").json()["phrases"][0]["id"] == created["id"]
    finally:
        phrases_pkg.phrase_store.close_all()


def test_phrase_window_security_flags_present():
    src = (Path(__file__).resolve().parent.parent / "electron" / "main" / "phrase-window.ts").read_text(encoding="utf-8")
    assert "contextIsolation: true" in src
    assert "nodeIntegration: false" in src
    assert "sandbox: true" in src
    assert "protectWindowNavigation" in src
    assert "65536" in src
