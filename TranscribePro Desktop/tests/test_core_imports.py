"""
Smoke tests: verify core modules import without errors.
Run: pytest tests/ -v
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def test_config_imports():
    """Config module loads without error (pydantic model)"""
    from config import settings
    assert settings is not None
    assert hasattr(settings, "app_language")


def test_core_modules_import():
    """All core modules can be imported"""
    import core.asr_engine
    import core.mt_engine
    import core.vad
    import core.history
    import core.glossary
    import core.stats
    import core.cache
    import core.errors
    assert core.asr_engine.asr_manager is not None


def test_history_entry():
    """History Entry dataclass works"""
    from core.history import Entry, history_manager
    entry = Entry(
        source_text="hello",
        translated_text="你好",
        source_lang="en",
        target_lang="zh",
        direction="receive",
    )
    assert entry.source_text == "hello"


def test_glossary():
    """Glossary manager basic operations"""
    from core.glossary import glossary_manager
    original_len = len(glossary_manager.terms)
    glossary_manager.add_term({"source": "test", "target": "测试"})
    assert len(glossary_manager.terms) == original_len + 1
    # Cleanup
    glossary_manager.delete_term(len(glossary_manager.terms) - 1)
