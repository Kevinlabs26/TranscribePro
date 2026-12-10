"""Security regression tests for v1.0.58 audit findings."""

import os
import time

from fastapi.testclient import TestClient
import pytest

from core import phrases as phrases_pkg, server
from core.audio_capture import ProcessAudioCapture
from core.phrases.store import PhraseStore
from core.send_monitor import strip_self_monitor_echo_tail
from core.win_job import _load_kernel32_job_api, attach_process_to_kill_on_close_job


def test_send_monitor_embedded_regex_is_linear_and_keeps_stripping():
    whitespace_payload = (" " * 6000) + "中文"
    started_at = time.perf_counter()
    kept_text = strip_self_monitor_echo_tail(whitespace_payload, "bonjour tout le monde")
    elapsed_seconds = time.perf_counter() - started_at

    assert elapsed_seconds < 0.05
    assert kept_text == whitespace_payload

    bleed_text = "我觉得是这样，Bonjour tout le monde. 然后呢"
    cleaned_text = strip_self_monitor_echo_tail(bleed_text, "Bonjour tout le monde.")
    assert cleaned_text == "我觉得是这样，然后呢"


def test_win_job_rejects_invalid_pids_and_sets_handle_argtypes():
    assert attach_process_to_kill_on_close_job(True) is None  # type: ignore[arg-type]
    assert attach_process_to_kill_on_close_job(0) is None
    assert attach_process_to_kill_on_close_job(-5) is None
    assert attach_process_to_kill_on_close_job(2**32) is None

    if os.name == "nt":
        kernel32 = _load_kernel32_job_api()
        for fn_name in (
            "CreateJobObjectW",
            "SetInformationJobObject",
            "OpenProcess",
            "AssignProcessToJobObject",
            "CloseHandle",
        ):
            assert getattr(kernel32, fn_name).argtypes is not None


def test_process_audio_capture_validates_process_id():
    for bad_pid in ("--flag", "", "0", "-1", True, 0, -5, 2**32):
        with pytest.raises(ValueError, match="process_id"):
            ProcessAudioCapture(bad_pid)

    capture = ProcessAudioCapture("1234")
    assert capture.process_id == 1234


def test_phrasebook_integrity_errors_return_422_not_500(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "audit-secret-token")

    store = PhraseStore(tmp_path / "phrases.db")
    try:
        cat_a = store.create_category("分类A")
        cat_b = store.create_category("分类B")
        with pytest.raises(ValueError, match="Category name already exists"):
            store.rename_category(cat_b["id"], "分类A")
        assert cat_a["id"] != cat_b["id"]
    finally:
        store.close_all()

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "audit-secret-token"})
    try:
        cat1_resp = client.post("/api/phrases/categories", json={"name": "问候"})
        cat2_resp = client.post("/api/phrases/categories", json={"name": "告别"})
        assert cat1_resp.status_code == 200 and cat2_resp.status_code == 200
        cat1_id = cat1_resp.json()["category"]["id"]
        cat2_id = cat2_resp.json()["category"]["id"]

        dup_rename = client.put(f"/api/phrases/categories/{cat2_id}", json={"name": "问候"})
        assert dup_rename.status_code == 422

        bad_create = client.post("/api/phrases", json={
            "category_id": 999999,
            "source_text": "你好",
            "target_text": "Bonjour",
        })
        assert bad_create.status_code == 422

        good_create = client.post("/api/phrases", json={
            "category_id": cat1_id,
            "source_text": "你好",
            "target_text": "Bonjour",
        })
        assert good_create.status_code == 200
        phrase_id = good_create.json()["phrase"]["id"]

        bad_batch = client.post("/api/phrases/batch-update", json={
            "ids": [phrase_id],
            "category_id": 999999,
        })
        assert bad_batch.status_code == 422
    finally:
        phrases_pkg.phrase_store.close_all()
