from fastapi.testclient import TestClient


def test_clear_local_data_requires_auth_and_preserves_unrelated_files(tmp_path, monkeypatch):
    from core import database, server, session_artifacts
    from core.recorder import audio_recorder
    from core.stats import StatsManager
    import core.stats as stats

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-token")
    monkeypatch.setattr(audio_recorder, "dir", tmp_path)
    monkeypatch.setattr(stats, "stats_manager", StatsManager(tmp_path))
    monkeypatch.setattr(session_artifacts, "_PATH", tmp_path / "session_artifacts.json")
    database.migrate()
    database.get_conn().execute("INSERT INTO history (source_text) VALUES ('test')")
    session_artifacts._PATH.write_text("{}", encoding="utf-8")
    stats.stats_manager.record_transcription("test")
    stats.stats_manager.flush()
    for name in ("rec_test.wav", "rec_test.title", "keep.wav", "settings.json"):
        (tmp_path / name).touch()
    headers = {"X-TranscribePro-Token": "test-token"}
    request = dict(history=True, recordings=True, stats=True, cache=True)

    with TestClient(server.app) as client:
        assert client.post("/api/data/clear", json=request).status_code == 401
        assert client.post("/api/data/clear", headers=headers, json={"recordings": "true"}).status_code == 422
        monkeypatch.setattr(server.translation_manager, "receive_pipeline", object())
        assert client.post("/api/data/clear", headers=headers, json=request).status_code == 409
        assert (tmp_path / "rec_test.wav").exists()
        monkeypatch.setattr(server.translation_manager, "receive_pipeline", None)
        response = client.post("/api/data/clear", headers=headers, json=request)
        assert response.status_code == 200
        assert response.json() == {
            "status": "ok", "history": True, "recordings_deleted": 1,
            "stats": True, "cache": True, "errors": [],
        }
        assert client.get("/api/history", headers=headers).json() == []
        assert stats.stats_manager.get_summary()["asr_calls"] == 0
        assert not session_artifacts._PATH.exists()
        assert not (tmp_path / "rec_test.wav").exists()
        assert not (tmp_path / "rec_test.title").exists()
        assert (tmp_path / "keep.wav").exists()
        assert (tmp_path / "settings.json").exists()
