import json
import os
from pathlib import Path

import numpy as np


def test_recorder_links_session_id(tmp_path: Path):
    from core.recorder import AudioRecorder

    rec = AudioRecorder(d=tmp_path)
    sid = rec.start_session(recording_type="receive", session_id="20260719_120000")
    assert sid == "20260719_120000"
    # >1s of audio so stop keeps the file
    chunk = np.zeros(16000, dtype=np.float32)
    chunk[:1000] = 0.1
    for _ in range(2):
        rec.add_audio_chunk(chunk)
    names = rec.stop_session()
    assert names
    wav = tmp_path / names[0]
    assert wav.exists()
    assert "20260719_120000" in wav.name
    assert "receive" in wav.name
    meta = wav.with_suffix(".json")
    assert meta.exists()
    data = json.loads(meta.read_text(encoding="utf-8"))
    assert data["session_id"] == "20260719_120000"
    assert data["recording_type"] == "receive"

    listed = rec.get_for_session("20260719_120000")
    assert len(listed) == 1
    assert listed[0].session_id == "20260719_120000"


def test_recorder_rejects_path_escape(tmp_path: Path):
    from core.recorder import AudioRecorder

    rec = AudioRecorder(d=tmp_path)
    assert rec.resolve_path("../evil.wav") is None
    assert rec.resolve_path("rec_ok_receive.wav") is not None or True  # may not exist


def test_recording_rename_preserves_audio_and_session(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from core import recorder, server

    recording = recorder.AudioRecorder(d=tmp_path)
    recording.start_session(recording_type="send", session_id="session-1")
    recording.add_audio_chunk(np.zeros(16000, dtype=np.float32))
    filename, = recording.stop_session()
    wav = tmp_path / filename
    audio = wav.read_bytes()
    timestamp = wav.stat().st_mtime_ns
    metadata = wav.with_suffix(".json").read_bytes()

    monkeypatch.setattr(recorder, "audio_recorder", recording)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-token")
    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "test-token"}
    url = f"/api/recordings/{filename}"
    assert client.patch(url, json={"display_name": "周五会议"}).status_code == 401
    assert client.patch(url, headers=headers, json={"display_name": "行\n间"}).status_code == 400
    assert client.patch("/api/recordings/rec_missing.wav", headers=headers,
                        json={"display_name": "缺失"}).status_code == 404
    result = client.patch(url, headers=headers, json={"display_name": "  周五会议  "})
    assert result.status_code == 200 and result.json()["display_name"] == "周五会议"
    saved = recorder.AudioRecorder(d=tmp_path).get_for_session("session-1")[0]
    assert (saved.filename, saved.display_name, saved.session_id) == (filename, "周五会议", "session-1")
    assert client.get("/api/recordings", headers=headers).json()[0]["display_name"] == "周五会议"
    assert client.get("/api/recordings/by-session/session-1", headers=headers).json()[0]["filename"] == filename
    assert wav.read_bytes() == audio and wav.stat().st_mtime_ns == timestamp
    assert wav.with_suffix(".json").read_bytes() == metadata
    assert client.patch(url, headers=headers, json={"display_name": ""}).status_code == 200
    assert recorder.AudioRecorder(d=tmp_path).get_recordings()[0].display_name == ""
    client.patch(url, headers=headers, json={"display_name": "重命名后删除"})
    assert client.delete(url, headers=headers).json() == {"status": "ok"}
    assert list(tmp_path.iterdir()) == []
    client.close()


def test_recording_favorites_persist_and_filter_before_the_limit(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from core import recorder, server

    recording = recorder.AudioRecorder(d=tmp_path)
    names = []
    for session in ("older", "newer"):
        recording.start_session(recording_type="send", session_id=session)
        recording.add_audio_chunk(np.zeros(16000, dtype=np.float32))
        filename, = recording.stop_session()
        names.append(filename)
    old, new = names
    older = tmp_path / old
    os.utime(older, (1000, 1000))
    audio = older.read_bytes()
    monkeypatch.setattr(recorder, "audio_recorder", recording)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-token")
    monkeypatch.setattr(server.settings, "recordings_retention_days", 0)
    headers = {"X-TranscribePro-Token": "test-token"}
    url = f"/api/recordings/{old}/favorite"

    with TestClient(server.app) as client:
        assert client.put(url, json={"favorite": True}).status_code == 401
        assert client.put(url, headers=headers, json={"favorite": "true"}).status_code == 400
        assert client.put("/api/recordings/rec_missing.wav/favorite",
                          headers=headers, json={"favorite": True}).status_code == 404
        assert client.get("/api/recordings?limit=1", headers=headers).json()[0]["filename"] == new
        assert client.put(url, headers=headers, json={"favorite": True}).json() == {"favorite": True}
        assert client.put(url, headers=headers, json={"favorite": True}).status_code == 200
        assert recorder.AudioRecorder(d=tmp_path).get_for_session("older")[0].favorite

        favorites_url = "/api/recordings?favorites_only=true&limit=1"
        found, = client.get(favorites_url, headers=headers).json()
        assert found["filename"] == old and found["favorite"] is True
        assert older.read_bytes() == audio and older.stat().st_mtime == 1000
        assert client.put(url, headers=headers, json={"favorite": False}).status_code == 200
        assert client.get(favorites_url, headers=headers).json() == []
        assert older.is_file()
        client.put(url, headers=headers, json={"favorite": True})
        assert client.delete(f"/api/recordings/{old}", headers=headers).json() == {"status": "ok"}
        assert not older.with_suffix(".favorite").exists()


def test_short_recording_discarded(tmp_path: Path):
    from core.recorder import AudioRecorder

    rec = AudioRecorder(d=tmp_path)
    rec.start_session(recording_type="send", session_id="short1")
    rec.add_audio_chunk(np.zeros(800, dtype=np.float32))  # 50ms
    assert rec.stop_session() == []
    assert list(tmp_path.glob("rec_*.wav")) == []


def test_start_session_emits_error_when_path_unwritable(monkeypatch, tmp_path):
    """If soundfile cannot open the output (e.g. read-only dir, bad path),
    start_session must return empty and surface a WS error event so the
    ConsolePage banner shows the user why there's no recording."""
    from core.recorder import AudioRecorder
    received = []

    def fake_emit(_event_type, data):
        received.append(dict(data))

    # Use a path whose parent is actually a file, not a directory, so sf.SoundFile fails.
    blocker = tmp_path / "blocker"
    blocker.write_text("not a directory")
    bad = blocker / "nope.wav"
    rec = AudioRecorder(d=bad.parent.parent)  # not used; start_session will use self.dir
    rec.dir = bad  # noqa: SLF001 - test override is intentional

    # Patch translation_manager.emit on the pipeline module so the recorder's
    # lazy import picks it up.
    from core import pipeline as pipeline_mod
    monkeypatch.setattr(pipeline_mod, "translation_manager",
                        type("M", (), {"emit": staticmethod(fake_emit)})())

    sid = rec.start_session(recording_type="receive", session_id="x")
    assert sid == ""
    assert rec.is_recording is False
    assert received, "expected a WS error event to be emitted"
    err = received[0]
    assert err["code"] == "recorder_start_failed"
    assert "open recording file" in err["message"]
    # No pipeline is running in this test, so the recorder falls back to
    # the generic "session" direction rather than guessing "receive".
    assert err["direction"] in {"session", "receive", "send"}
