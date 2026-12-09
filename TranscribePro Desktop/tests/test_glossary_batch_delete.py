"""Tests for batch deletion and clear-all glossary actions."""

from fastapi.testclient import TestClient

from core import glossary as glossary_module
from core import server
from core.cache import translation_cache
from core.glossary import GlossaryManager


def _new_manager(tmp_path, monkeypatch) -> GlossaryManager:
    monkeypatch.setattr(glossary_module, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []
    return mgr


def test_delete_terms_batch_and_clear_terms(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    for idx in range(5):
        assert mgr.add_term({"source": f"s{idx}", "target": f"t{idx}"})

    translation_cache.put("term-0", "cached", "en", "zh")
    assert translation_cache.get("term-0", "en", "zh") == "cached"
    deleted = mgr.delete_terms_batch([3, 1, 1, -1, 99, True, False])
    assert deleted == 2
    assert [t["source"] for t in mgr.terms] == ["s0", "s2", "s4"]
    assert translation_cache.get("term-0", "en", "zh") is None

    assert mgr.delete_terms_batch([999]) == 0
    assert mgr.clear_terms() == 3
    assert mgr.terms == []
    assert mgr.clear_terms() == 0


def test_server_batch_delete_and_clear_all(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    for src, tgt in [("a", "1"), ("b", "2"), ("c", "3")]:
        mgr.add_term({"source": src, "target": tgt})
    monkeypatch.setattr(glossary_module, "glossary_manager", mgr)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret-token")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret-token"})

    invalid = client.post("/api/glossary/batch-delete", json={"indices": "bad"})
    assert invalid.status_code == 422

    batch_resp = client.post("/api/glossary/batch-delete", json={"indices": [2, 0]})
    assert batch_resp.status_code == 200
    assert batch_resp.json() == {"status": "ok", "deleted": 2}
    assert [t["source"] for t in mgr.terms] == ["b"]

    clear_resp = client.delete("/api/glossary")
    assert clear_resp.status_code == 200
    assert clear_resp.json() == {"status": "ok", "deleted": 1}
    assert mgr.terms == []
