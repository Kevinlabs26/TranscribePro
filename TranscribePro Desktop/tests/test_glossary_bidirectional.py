"""Tests for bidirectional glossary translation, ASR, highlighting, and I/O."""

from fastapi.testclient import TestClient

from core import glossary as glossary_module
from core import server
from core.asr_engine import ASRManager
from core.gemini_live_capture import build_gemini_glossary_prompt
from core.glossary import GlossaryManager


def _new_manager(tmp_path, monkeypatch) -> GlossaryManager:
    monkeypatch.setattr(glossary_module, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []
    return mgr


def test_bidirectional_term_matches_forward_reverse_and_auto(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    assert mgr.add_term({
        "source": "全能神教会",
        "target": "L'Église de Dieu Tout-Puissant",
        "sourceLang": "zh",
        "targetLang": "fr",
        "bidirectional": True,
    })

    forward = mgr.get_terms_for_text("关于全能神教会", "zh", "fr")
    reverse = mgr.get_terms_for_text("Bienvenue à L'Église de Dieu Tout-Puissant", "fr", "zh")
    auto_reverse = mgr.get_terms_for_text("L'Église de Dieu Tout-Puissant dit", "auto", "zh")

    assert len(forward) == 1 and forward[0]["target"] == "L'Église de Dieu Tout-Puissant"
    assert len(reverse) == 1 and reverse[0]["source"] == "L'Église de Dieu Tout-Puissant"
    assert reverse[0]["target"] == "全能神教会"
    assert len(auto_reverse) == 1 and auto_reverse[0]["target"] == "全能神教会"
    assert mgr.get_terms("fr", "zh")[0]["target"] == "全能神教会"


def test_bidirectional_general_and_forward_tie_and_oneway(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    mgr.terms = [
        {"source": "alpha", "target": "阿尔法", "sourceLang": "", "targetLang": "", "bidirectional": True},
        {"source": "beta", "target": "贝塔", "sourceLang": "en", "targetLang": "zh"},
        {"source": "gamma", "target": "伽马", "sourceLang": "en", "targetLang": "zh", "bidirectional": True},
        {"source": "伽马", "target": "Gamma-Explicit", "sourceLang": "zh", "targetLang": "en"},
    ]

    assert mgr.get_terms_for_text("测试阿尔法版本", "zh", "en")[0]["target"] == "alpha"
    assert mgr.get_terms_for_text("use alpha now", "en", "zh")[0]["target"] == "阿尔法"
    assert mgr.get_terms_for_text("这是贝塔版", "zh", "en") == []
    assert mgr.get_terms_for_text("这是伽马版", "zh", "en")[0]["target"] == "Gamma-Explicit"


def test_gemini_live_asr_and_phrase_highlight_bidirectional(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    mgr.terms = [
        {"source": "人工智能", "target": "intelligence artificielle", "sourceLang": "zh", "targetLang": "fr", "bidirectional": True},
        {"source": "专用术语", "target": "terme exclusif", "sourceLang": "zh", "targetLang": "fr"},
    ]
    monkeypatch.setattr(glossary_module, "glossary_manager", mgr)

    live_fr_zh = build_gemini_glossary_prompt("fr", "zh")
    live_auto_zh = build_gemini_glossary_prompt("auto", "zh")
    assert "'intelligence artificielle' -> '人工智能'" in live_fr_zh
    assert "'intelligence artificielle' -> '人工智能'" in live_auto_zh
    assert "terme exclusif" not in live_fr_zh

    assert mgr.asr_hint("fr") == "intelligence artificielle"
    cloud_asr = ASRManager()
    cloud_prompt = cloud_asr._glossary_prompt()
    assert "intelligence artificielle" in cloud_prompt
    assert "terme exclusif" not in cloud_prompt

    src_phrases = mgr.match_phrases("source")
    tgt_phrases = mgr.match_phrases("target")
    assert "人工智能" in src_phrases and "intelligence artificielle" in src_phrases
    assert "专用术语" in src_phrases and "terme exclusif" not in src_phrases
    assert "人工智能" in tgt_phrases and "intelligence artificielle" in tgt_phrases
    assert "terme exclusif" in tgt_phrases and "专用术语" not in tgt_phrases


def test_csv_json_and_text_import_export_roundtrip(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    mgr.add_term({"source": "GPU", "target": "显卡", "sourceLang": "en", "targetLang": "zh", "bidirectional": True})
    mgr.add_term({"source": "CPU", "target": "处理器", "sourceLang": "en", "targetLang": "zh"})

    csv_body = mgr.export_csv()
    assert "原文 (source),译文 (target),源语言 (sourceLang),目标语言 (targetLang),双向互译 (bidirectional)" in csv_body
    assert "GPU,显卡,en,zh,true" in csv_body
    assert "CPU,处理器,en,zh,false" in csv_body

    reimported = _new_manager(tmp_path / "reimport", monkeypatch)
    reimported.import_from_text(csv_body, fmt="csv", mode="replace")
    assert reimported.terms[0].get("bidirectional") is True
    assert "bidirectional" not in reimported.terms[1]

    # Legacy 4-column CSV + explicit false row with default_bidirectional=True
    legacy_csv = "source,target,sourceLang,targetLang,bidirectional\nA,甲,en,zh\nB,乙,en,zh,false\n"
    reimported.import_from_text(legacy_csv, fmt="csv", mode="replace", default_bidirectional=True)
    assert reimported.terms[0].get("bidirectional") is True
    assert "bidirectional" not in reimported.terms[1]

    # Plain-text bidirectional separator import
    plain_result = reimported.import_from_text("苹果 <-> pomme\n香蕉 ↔ banane\n", fmt="csv", mode="replace")
    assert plain_result["added"] == 2
    assert all(item.get("bidirectional") is True for item in reimported.terms)


def test_bilingual_headers_and_chinese_language_names_import(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    csv_text = (
        "原文 (source),译文 (target),源语言 (sourceLang),目标语言 (targetLang),双向互译 (bidirectional)\n"
        "原文/source,译文/target,源语言,目标语言,方向\n"
        "source,target,sourceLang,targetLang\n"
        "原文,译文\n"
        "人工智能,intelligence artificielle,中文,法语,双向\n"
        "你好,Salama,简体中文,马达加斯加语,true\n"
        "谢谢,Asante,中文,斯瓦西里语,单向\n"
        "source code,源代码,英语,中文,是\n"
        "BrandX,品牌X,通用,全部,互译\n"
    )
    res = mgr.import_from_text(csv_text, fmt="csv", mode="replace")
    assert res["added"] == 5
    assert [t["source"] for t in mgr.terms] == ["人工智能", "你好", "谢谢", "source code", "BrandX"]
    assert mgr.terms[0]["sourceLang"] == "zh" and mgr.terms[0]["targetLang"] == "fr" and mgr.terms[0]["bidirectional"] is True
    assert mgr.terms[1]["sourceLang"] == "zh" and mgr.terms[1]["targetLang"] == "mg" and mgr.terms[1]["bidirectional"] is True
    assert mgr.terms[2]["sourceLang"] == "zh" and mgr.terms[2]["targetLang"] == "sw" and "bidirectional" not in mgr.terms[2]
    assert mgr.terms[3]["sourceLang"] == "en" and mgr.terms[3]["targetLang"] == "zh" and mgr.terms[3]["bidirectional"] is True
    assert mgr.terms[4]["sourceLang"] == "" and mgr.terms[4]["targetLang"] == "" and mgr.terms[4]["bidirectional"] is True


def test_server_bidirectional_bulk_toggle_and_import(tmp_path, monkeypatch):
    mgr = _new_manager(tmp_path, monkeypatch)
    mgr.add_term({"source": "hello", "target": "bonjour", "sourceLang": "en", "targetLang": "fr"})
    monkeypatch.setattr(glossary_module, "glossary_manager", mgr)
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret-token")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret-token"})
    toggle_on = client.put("/api/glossary/bidirectional", json={"bidirectional": True})
    assert toggle_on.status_code == 200
    assert toggle_on.json() == {"status": "ok", "updated": 1, "bidirectional": True}
    assert mgr.terms[0].get("bidirectional") is True

    import_resp = client.post("/api/glossary/import", json={
        "content": "source,target,sourceLang,targetLang\nwater,eau,en,fr\n",
        "format": "csv",
        "mode": "skip",
        "default_bidirectional": True,
    })
    assert import_resp.status_code == 200
    assert mgr.terms[1].get("bidirectional") is True

    toggle_off = client.put("/api/glossary/bidirectional", json={"bidirectional": False})
    assert toggle_off.status_code == 200
    assert toggle_off.json()["updated"] == 2
    assert all("bidirectional" not in item for item in mgr.terms)
