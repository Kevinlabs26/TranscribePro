"""Tests for Phrasebook batch update and batch delete endpoints and store helpers."""

from fastapi.testclient import TestClient

from core import server
from core.phrases import router as phrase_router
from core.phrases.store import PhraseStore


def _make_client(monkeypatch, tmp_path):
    isolated_store = PhraseStore(tmp_path / "phrases_batch.db")
    monkeypatch.setattr(phrase_router, "phrase_store", isolated_store)
    monkeypatch.setattr(phrase_router, "_notify_phrases_changed", lambda: None)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    return client, isolated_store


def test_batch_update_moves_categories_clears_to_uncategorized_and_toggles_favorites(monkeypatch, tmp_path):
    client, isolated_store = _make_client(monkeypatch, tmp_path)
    try:
        cat_a = isolated_store.create_category("测试")
        cat_b = isolated_store.create_category("222")
        p1 = isolated_store.create_phrase({"category_id": cat_a["id"], "source_text": "句一", "target_text": "Phrase 1", "favorite": False})
        p2 = isolated_store.create_phrase({"category_id": cat_a["id"], "source_text": "句二", "target_text": "Phrase 2", "favorite": True})
        p3 = isolated_store.create_phrase({"category_id": cat_b["id"], "source_text": "句三", "target_text": "Phrase 3", "favorite": False})

        move_resp = client.post("/api/phrases/batch-update", json={"ids": [p1["id"], p2["id"]], "category_id": cat_b["id"]})
        assert move_resp.status_code == 200
        assert move_resp.json() == {"status": "ok", "updated": 2}
        assert isolated_store.get_phrase(p1["id"])["category_id"] == cat_b["id"]
        assert isolated_store.get_phrase(p2["id"])["category_id"] == cat_b["id"]

        clear_cat_resp = client.post("/api/phrases/batch-update", json={"ids": [p1["id"]], "category_id": None})
        assert clear_cat_resp.status_code == 200
        assert isolated_store.get_phrase(p1["id"])["category_id"] is None

        fav_resp = client.post("/api/phrases/batch-update", json={"ids": [p1["id"], p3["id"]], "favorite": True})
        assert fav_resp.status_code == 200
        assert fav_resp.json()["updated"] == 2
        assert isolated_store.get_phrase(p1["id"])["favorite"] is True
        assert isolated_store.get_phrase(p3["id"])["favorite"] is True

        unfav_resp = client.post("/api/phrases/batch-update", json={"ids": [p1["id"], p2["id"]], "favorite": False})
        assert unfav_resp.status_code == 200
        assert isolated_store.get_phrase(p1["id"])["favorite"] is False
        assert isolated_store.get_phrase(p2["id"])["favorite"] is False
    finally:
        isolated_store.close_all()


def test_batch_update_and_delete_validation_and_removal(monkeypatch, tmp_path):
    client, isolated_store = _make_client(monkeypatch, tmp_path)
    try:
        p1 = isolated_store.create_phrase({"source_text": "一", "target_text": "Un"})
        p2 = isolated_store.create_phrase({"source_text": "二", "target_text": "Deux"})
        p3 = isolated_store.create_phrase({"source_text": "三", "target_text": "Trois"})

        assert client.post("/api/phrases/batch-update", json={"ids": [p1["id"]]}).status_code == 422
        assert client.post("/api/phrases/batch-update", json={"ids": "bad", "favorite": True}).status_code == 422
        assert client.post("/api/phrases/batch-update", json={"ids": [p1["id"]], "category_id": "invalid"}).status_code == 422
        assert client.post("/api/phrases/batch-delete", json={"ids": "bad"}).status_code == 422

        del_resp = client.post("/api/phrases/batch-delete", json={"ids": [p1["id"], p3["id"], p1["id"], 99999]})
        assert del_resp.status_code == 200
        assert del_resp.json() == {"status": "ok", "deleted": 2}
        remaining = isolated_store.list_phrases()
        assert [row["id"] for row in remaining] == [p2["id"]]
    finally:
        isolated_store.close_all()
