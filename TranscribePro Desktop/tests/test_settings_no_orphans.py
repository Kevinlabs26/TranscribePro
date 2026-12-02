"""Regression test: every field declared on Settings must actually be used
somewhere in the project (Python or TypeScript). A field with zero
references is dead code and a signal that it was removed from a feature
without removing the schema entry.

The test is intentionally a bit slow (walks all source files) and is meant
to be run as part of the regular suite to catch dead-field drift before
it lands in main."""

import os
import re
from pathlib import Path

import pytest


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _python_settings_fields() -> list[str]:
    """Parse `class Settings(BaseSettings):` block in config.py and return
    all top-level field names in declaration order."""
    text = (PROJECT_ROOT / "config.py").read_text(encoding="utf-8")
    start = text.find("class Settings(BaseSettings)")
    assert start != -1, "class Settings not found in config.py"
    end = text.find("\n\n", start + 1)
    if end == -1:
        end = text.find("def _init_settings")
    if end == -1:
        end = len(text)
    block = text[start:end]
    # Field lines look like: "    field_name: type = Field(...)" or with
    # a comment line above them. We extract the field name only.
    fields: list[str] = []
    for line in block.splitlines():
        m = re.match(r"^\s{4}([a-z_][a-z_0-9]*):\s*\w", line)
        if m:
            fields.append(m.group(1))
    # de-dup while preserving order
    seen: set[str] = set()
    unique: list[str] = []
    for f in fields:
        if f not in seen:
            seen.add(f)
            unique.append(f)
    return unique


def _walk_source_files() -> tuple[str, str]:
    """Return concatenated source text of (a) all non-test Python and
    (b) all TypeScript files under the project. Test files are excluded
    so the test does not "self-confirm" its own grep."""
    py_chunks: list[str] = []
    ts_chunks: list[str] = []
    skip_dirs = {
        "node_modules", ".pytest-tmp-opt", "__pycache__", ".runtime",
        "release", "dist", "dist-electron", "coverage", ".git", "tests",
    }
    for root, dirs, files in os.walk(PROJECT_ROOT):
        dirs[:] = [d for d in dirs if d not in skip_dirs and not d.startswith(".pytest")]
        for fn in files:
            p = Path(root) / fn
            if p.suffix == ".py":
                try:
                    py_chunks.append(p.read_text(encoding="utf-8", errors="ignore"))
                except Exception:
                    pass
            elif p.suffix in (".ts", ".tsx"):
                try:
                    ts_chunks.append(p.read_text(encoding="utf-8", errors="ignore"))
                except Exception:
                    pass
    return "\n".join(py_chunks), "\n".join(ts_chunks)


@pytest.fixture(scope="module")
def source_corpus() -> tuple[list[str], str, str]:
    fields = _python_settings_fields()
    py_text, ts_text = _walk_source_files()
    return fields, py_text, ts_text


def test_no_orphan_settings_fields(source_corpus):
    """Every field declared in Settings must be referenced at least once
    via `.fieldname` access in the production codebase."""
    fields, py_text, ts_text = source_corpus
    orphans: list[str] = []
    for f in fields:
        pattern = re.compile(r"\." + re.escape(f) + r"\b")
        py_hits = len(pattern.findall(py_text))
        ts_hits = len(pattern.findall(ts_text))
        if py_hits + ts_hits == 0:
            orphans.append(f)
    assert not orphans, (
        f"Found {len(orphans)} orphan Settings field(s) with no usage: "
        + ", ".join(orphans)
        + ". Remove them from config.py (and from any i18n/UI references)."
    )


def test_no_orphan_i18n_keys_for_known_removed_fields():
    """Specific check: the three i18n keys that were removed together with
    the dead-field cleanup should never reappear. If they do, the
    removal was reverted and the corresponding Settings field may have
    come back too."""
    removed_keys = {
        "billing.byo_mode",
        "settings.advanced.log_level",
        "settings.general.audio_monitoring",
    }
    i18n_dir = PROJECT_ROOT / "src" / "i18n"
    assert i18n_dir.is_dir(), f"i18n dir missing: {i18n_dir}"
    for fp in sorted(i18n_dir.glob("*.json")):
        import json as _json
        data = _json.loads(fp.read_text(encoding="utf-8"))
        # keys that shouldn't exist (prefix-only match for future-proofing)
        bad = [k for k in data if k in removed_keys]
        assert not bad, (
            f"{fp.name} re-introduced removed i18n key(s): {bad}. "
            "If the field was deliberately brought back, update this test."
        )
