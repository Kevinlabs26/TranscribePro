"""Unit tests for GlossaryManager.format_prompt (system-prompt fragment builder).

Regression test for the bug where mt_engine_ollama.format_prompt() raised
AttributeError because the method did not exist on GlossaryManager.
"""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest


@pytest.fixture
def isolated_glossary(tmp_path, monkeypatch):
    """Point config at a fresh temp dir and clear the singleton."""
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    import config
    monkeypatch.setattr(config, "DATA_DIR", tmp_path, raising=False)
    import core.glossary as gl_mod
    monkeypatch.setattr(gl_mod, "GLOSSARY_FILE", tmp_path / "glossary.json", raising=False)
    yield gl_mod.GlossaryManager()


def test_format_prompt_empty_returns_empty_string(isolated_glossary):
    assert isolated_glossary.format_prompt([]) == ""


def test_format_prompt_skips_incomplete_terms(isolated_glossary):
    out = isolated_glossary.format_prompt([
        {"source": "", "target": "x"},
        {"source": "y", "target": ""},
        {"source": "a", "target": "b"},
    ])
    assert "'a' -> 'b'" in out
    assert "'x'" not in out
    assert "'y'" not in out


def test_format_prompt_uses_mandatory_heading(isolated_glossary):
    out = isolated_glossary.format_prompt([{"source": "API", "target": "A"}])
    assert "mandatory" in out.lower()
    assert "'API' -> 'A'" in out


def test_format_prompt_preserves_all_terms(isolated_glossary):
    terms = [
        {"source": "API", "target": "a"},
        {"source": "OAuth", "target": "b"},
        {"source": "WebSocket", "target": "c"},
    ]
    out = isolated_glossary.format_prompt(terms)
    for t in terms:
        assert f"'{t['source']}' -> '{t['target']}'" in out


def test_format_prompt_handles_unicode(isolated_glossary):
    out = isolated_glossary.format_prompt([{"source": "会议室", "target": "meeting room"}])
    assert "会议室" in out
    assert "meeting room" in out


def test_request_terms_are_filtered_by_text_and_source_language(isolated_glossary):
    isolated_glossary.terms = [
        {"source": "OpenAI", "target": "开放人工智能", "sourceLang": "en", "targetLang": "zh"},
        {"source": "WebSocket", "target": "网络套接字", "sourceLang": "en", "targetLang": "zh"},
        {"source": "bonjour", "target": "你好", "sourceLang": "fr", "targetLang": "zh"},
    ]

    used = isolated_glossary.get_terms_for_text("Using openai today", "en", "zh")
    french = isolated_glossary.get_source_terms("fr")

    assert [term["source"] for term in used] == ["OpenAI"]
    assert [term["source"] for term in french] == ["bonjour"]


def test_translation_matches_against_entire_library_and_respects_word_boundaries(isolated_glossary):
    glossary = isolated_glossary
    glossary.terms = [
        *[{"source": f"entry {i}", "target": "other", "sourceLang": "fr"} for i in range(250)],
        {"source": "API", "target": "terme générique"},
        {"source": "API", "target": "接口", "sourceLang": "fr", "targetLang": "zh"},
        {"source": "城市", "target": "city", "sourceLang": "zh", "targetLang": "en"},
    ]
    assert not glossary.get_terms_for_text("C’est la capitale.", "fr", "zh")
    assert [term["target"] for term in glossary.get_terms_for_text("L’API est prête.", "fr-FR", "zh")] == ["接口"]
    assert [term["source"] for term in glossary.get_terms_for_text("entry 250", "fr", "zh")] == []
    assert [term["source"] for term in glossary.get_terms_for_text("entry 249", "auto", "zh")] == ["entry 249"]
    assert [term["target"] for term in glossary.get_terms_for_text("寻找城市地图", "zh", "en")] == ["city"]


def test_glossary_prompt_budgets_are_applied_to_complete_terms(isolated_glossary):
    from core.glossary import MAX_ASR_HINT_BYTES, MAX_ASR_HINTS, MAX_TRANSLATION_HINT_BYTES, MAX_TRANSLATION_HINTS

    glossary = isolated_glossary
    glossary.terms = [
        {"source": "日" * 200, "target": "日" * 200, "sourceLang": "ja"},
        *[{"source": f"提示词{i}", "target": f"译文{i}", "sourceLang": "zh"} for i in range(100)],
        {"source": "Neutral", "target": "中立"},
    ]
    assert glossary.asr_hint("auto") == "Neutral"
    asr_terms = glossary.asr_hint("zh").split(", ")
    assert len(asr_terms) == MAX_ASR_HINTS and "提示词0" in asr_terms
    assert len(glossary.asr_hint("zh").encode("utf-8")) <= MAX_ASR_HINT_BYTES
    prompt = glossary.format_prompt(glossary.terms)
    assert prompt.count(" -> ") == MAX_TRANSLATION_HINTS
    assert len(prompt.encode("utf-8")) <= MAX_TRANSLATION_HINT_BYTES
    assert "日" not in prompt
