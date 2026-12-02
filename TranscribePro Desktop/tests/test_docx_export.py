"""DOCX history export."""
from pathlib import Path


def test_export_docx_writes_file(tmp_path):
    from core.history_export import export_docx

    class E:
        def __init__(self, **kw):
            self.__dict__.update(kw)

    entries = [
        E(
            timestamp="2026-07-01 12:00:00",
            speaker_id=1,
            session_id="s1",
            source_text="Hello",
            translated_text="你好",
        ),
        E(
            timestamp="2026-07-01 12:00:03",
            speaker_id=2,
            session_id="s1",
            source_text="World",
            translated_text="世界",
        ),
    ]
    out = tmp_path / "out.docx"
    assert export_docx(entries, str(out))
    assert out.exists()
    assert out.stat().st_size > 1000

    from docx import Document

    doc = Document(str(out))
    text = "\n".join(p.text for p in doc.paragraphs)
    assert "Hello" in text
    assert "你好" in text


def test_export_endpoint_accepts_docx(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from core.history import history_manager
    import core.server as server

    def export_docx(path, session_id=""):
        Path(path).write_bytes(b"PK\x03\x04fake-docx")
        return True

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(history_manager, "export_docx", export_docx)
    client = TestClient(server.app)
    headers = {"X-TranscribePro-Token": "secret"}
    response = client.get("/api/history/export?fmt=docx&session_id=session-1", headers=headers)
    assert response.status_code == 200
    assert response.content.startswith(b"PK")
