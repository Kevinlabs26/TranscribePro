from core.glossary import GlossaryManager, _norm_term


def test_norm_term_requires_source_and_target():
    assert _norm_term({"source": "a", "target": ""}) is None
    assert _norm_term({"source": " Hello ", "target": " 你好 "})["source"] == "Hello"


def test_import_csv_and_export(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []

    csv_text = "source,target,sourceLang,targetLang\nAPI,接口,en,zh\n\"hello, world\",你好世界,en,zh\n"
    result = mgr.import_from_text(csv_text, fmt="csv", mode="skip")
    assert result["added"] == 2
    assert any(t["source"] == "API" for t in mgr.terms)
    assert any(t["source"] == "hello, world" for t in mgr.terms)

    out = mgr.export_csv()
    assert "API" in out and "接口" in out
    assert "hello, world" in out or '"hello, world"' in out


def test_import_merge_updates_existing(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []
    mgr.add_term({"source": "API", "target": "旧译"})
    result = mgr.import_from_text("source,target\nAPI,接口\n", fmt="csv", mode="merge")
    assert result["updated"] == 1
    assert mgr.terms[0]["target"] == "接口"


def test_import_replace_clears(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []
    mgr.add_term({"source": "old", "target": "旧"})
    mgr.import_from_text("source,target\nnew,新\n", fmt="csv", mode="replace")
    assert len(mgr.terms) == 1
    assert mgr.terms[0]["source"] == "new"


def test_import_json(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = []
    result = mgr.import_from_text(
        '[{"source":"GPU","target":"显卡","sourceLang":"en","targetLang":"zh"}]',
        fmt="json",
        mode="skip",
    )
    assert result["added"] == 1


def test_match_phrases_longest_first(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    mgr = GlossaryManager()
    mgr.terms = [
        {"source": "AI", "target": "人工智能", "sourceLang": "", "targetLang": ""},
        {"source": "AI model", "target": "AI 模型", "sourceLang": "", "targetLang": ""},
    ]
    phrases = mgr.match_phrases("source")
    assert phrases[0] == "AI model"


def test_add_import_and_edit_distinguish_language_pairs(tmp_path, monkeypatch):
    from core import glossary as gmod

    monkeypatch.setattr(gmod, "GLOSSARY_FILE", tmp_path / "glossary.json")
    glossary = GlossaryManager()
    french = {"source": "API", "sourceLang": "en", "targetLang": "fr", "target": "interface"}
    chinese = {**french, "targetLang": "zh", "target": "接口"}
    assert glossary.add_term(french)
    assert glossary.add_term(chinese)
    assert not glossary.add_term({**french, "source": "api", "targetLang": "FR"})
    assert not glossary.update_term(0, chinese)

    result = glossary.import_from_text("source,target,sourceLang,targetLang\nAPI,新版接口,en,zh\n", fmt="csv", mode="merge")
    assert result["updated"] == 1
    reloaded = GlossaryManager()
    assert reloaded.get_terms_for_text("Use the API", "en", "fr") == [french]
    assert reloaded.get_terms_for_text("Use the API", "en", "zh") == [{**chinese, "target": "新版接口"}]
