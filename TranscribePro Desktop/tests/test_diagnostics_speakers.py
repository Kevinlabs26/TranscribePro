import json
from pathlib import Path


def test_diagnostic_pack_redacts_keys(monkeypatch):
    from config import settings
    from core.diagnostics import build_diagnostic_pack

    monkeypatch.setattr(settings, "openai_api_key", "sk-secret-should-hide")
    pack = build_diagnostic_pack()
    text = json.dumps(pack)
    assert "sk-secret-should-hide" not in text
    assert pack["app"]["version"]
    assert "settings" in pack
    assert "devices" in pack
    assert "engines" in pack


def test_speaker_label_store(tmp_path: Path, monkeypatch):
    from core import speaker_labels as sl

    store = sl.SpeakerLabelStore(path=tmp_path / "labels.json")
    store.set_label("sess1", 1, "客户")
    store.set_label("sess1", 3, "销售")
    assert store.display_name("sess1", 1) == "客户"
    store.merge_labels("sess1", 3, 1)
    labels = store.get_session("sess1")
    assert "3" not in labels
    assert labels.get("1") == "客户"


def test_history_remapper_speaker(tmp_path, monkeypatch):
    from core import database as dbmod

    db_path = tmp_path / "t.db"
    monkeypatch.setattr(dbmod, "DB_PATH", db_path)
    # re-init db
    hdb = dbmod.HistoryDB()
    hdb.add(source_text="a", session_id="s1", speaker_id=1)
    hdb.add(source_text="b", session_id="s1", speaker_id=2)
    hdb.add(source_text="c", session_id="s1", speaker_id=1)
    updated = hdb.remapper_speaker("s1", 1, 2)
    assert updated >= 2
    counts = {row["speaker_id"]: row["count"] for row in hdb.speaker_counts("s1")}
    assert counts.get(2, 0) == 3
    assert 1 not in counts
