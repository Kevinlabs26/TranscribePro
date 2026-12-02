"""Regression tests for automation export / scene-export / speaker-label hardening (round 20)."""

import json
import zipfile

import pytest

from core.automation import _atomic_write_json, _sanitize_export_name


# Issue 99a
@pytest.mark.parametrize(
    "raw, expected_contains",
    [
        ("../../config/settings", "config"),
        ("normal name", "normal"),
        ("", None),
        ("   ", None),
        ("a" * 500, None),
        ("a/b/c", None),
    ],
)
def test_sanitize_export_name_neutralizes_traversal(raw, expected_contains):
    out = _sanitize_export_name(raw, fallback="fallback")
    if expected_contains is None:
        assert "/" not in out
        assert chr(92) not in out
        assert not out.startswith(".")
        assert len(out) <= 80
    else:
        assert expected_contains in out
        assert "/" not in out
        assert chr(92) not in out


def test_sanitize_export_name_strips_dangerous_chars():
    out = _sanitize_export_name("a?b*c" + chr(34) + "d<e>f|g" + chr(9) + "h:i", fallback="x")
    assert "/" not in out
    assert chr(92) not in out
    assert "?" not in out
    assert "*" not in out
    assert chr(34) not in out
    assert "<" not in out
    assert ">" not in out
    assert "|" not in out
    assert chr(9) not in out
    for letter in "abcdefghi":
        assert letter in out.lower()


# Issue 99b
def test_atomic_write_json_rejects_traversal_via_double_dot(tmp_path):
    out_dir = tmp_path / "exports"
    out_dir.mkdir()
    target = out_dir / ".." / "outside" / "evil.json"
    with pytest.raises(ValueError, match="would escape"):
        _atomic_write_json(target, {"k": "v"}, root=out_dir)
    assert not target.exists()


def test_atomic_write_json_allows_in_dir(tmp_path):
    out_dir = tmp_path / "exports"
    out_dir.mkdir()
    target = out_dir / "good.json"
    _atomic_write_json(target, {"a": 1}, root=out_dir)
    assert target.exists()
    assert json.loads(target.read_text(encoding="utf-8")) == {"a": 1}


def test_atomic_write_json_allows_root_itself(tmp_path):
    # Edge case: a caller may legitimately want to write the file at
    # the root itself (e.g. an "index.json").
    out_dir = tmp_path / "exports"
    out_dir.mkdir()
    _atomic_write_json(out_dir / "index.json", {"a": 1}, root=out_dir)
    assert (out_dir / "index.json").exists()


# Issue 100
def test_speaker_label_set_rejects_oversized_id(tmp_path):
    from core.speaker_labels import SpeakerLabelStore

    store = SpeakerLabelStore(path=tmp_path / "labels.json")
    store.set_label("sess1", 1, "Customer")
    assert store.get_session("sess1") == {"1": "Customer"}
    huge = 9_999_999_999_999_999_999
    store.set_label("sess1", huge, "evil")
    assert "evil" not in store.get_session("sess1").values()
    assert store.get_session("sess1") == {"1": "Customer"}


def test_speaker_label_set_rejects_negative_id(tmp_path):
    from core.speaker_labels import SpeakerLabelStore

    store = SpeakerLabelStore(path=tmp_path / "labels.json")
    store.set_label("sess1", -1, "evil")
    assert store.get_session("sess1") == {}


def test_speaker_label_set_rejects_non_integer(tmp_path):
    from core.speaker_labels import SpeakerLabelStore

    store = SpeakerLabelStore(path=tmp_path / "labels.json")
    store.set_label("sess1", "not-a-number", "evil")
    assert store.get_session("sess1") == {}


def test_speaker_label_merge_rejects_oversized_id(tmp_path):
    from core.speaker_labels import SpeakerLabelStore

    store = SpeakerLabelStore(path=tmp_path / "labels.json")
    store.set_label("sess1", 1, "Customer")
    store.merge_labels("sess1", 9_999_999_999_999_999_999, 1)
    assert store.get_session("sess1") == {"1": "Customer"}


# Issue 101
def _make_entries(n=3):
    import types

    entries = []
    for i in range(n):
        e = types.SimpleNamespace(
            session_id="sess-1",
            session_name="Test",
            scene="meeting",
            start_ms=i * 1000,
            end_ms=(i + 1) * 1000,
            source_text=f"Hello {i}",
            translated_text=f"NiHao {i}",
            speaker_id=0,
        )
        entries.append(e)
    return entries


def test_scene_export_markdown_neutralizes_session_name():
    from core.scene_export import build_markdown

    evil_name = "# Injected" + chr(10) + "## Decisions" + chr(10) + "- pwned"
    md = build_markdown(
        _make_entries(),
        scene_id="meeting",
        session_name=evil_name,
        session_id="sess-1",
    )
    lines = md.splitlines()
    for line in lines:
        if line.startswith("# "):
            assert line.startswith("# Meeting notes"), (
                "unexpected top-level heading: " + repr(line)
            )
        elif line.startswith("## "):
            allowed_subheadings = (
                "## Decisions",
                "## Action items",
                "## Open questions",
                "## Transcript",
            )
            assert any(line.startswith(s) for s in allowed_subheadings), (
                "unexpected sub-heading: " + repr(line)
            )
    session_line = next(l for l in lines if l.startswith("- **Session**"))
    assert chr(10) not in session_line
    long_md = build_markdown(
        _make_entries(),
        scene_id="meeting",
        session_name="X" * 5000,
        session_id="sess-1",
    )
    long_session_line = next(l for l in long_md.splitlines() if l.startswith("- **Session**"))
    assert len(long_session_line) < 250


def test_scene_export_meta_txt_neutralizes_session_name():
    import io

    from core.scene_export import build_scene_zip

    evil_name = "# evil" + chr(10) + "broken line"
    buf = build_scene_zip(
        _make_entries(),
        scene_id="meeting",
        session_name=evil_name,
        session_id="sess-1",
    )
    with zipfile.ZipFile(io.BytesIO(buf)) as zf:
        meta = zf.read("meta.txt").decode("utf-8")
    lines = meta.splitlines()
    name_lines = [l for l in lines if l.startswith("session_name=")]
    assert len(name_lines) == 1
    value = name_lines[0].split("=", 1)[1]
    assert chr(10) not in value
    assert chr(13) not in value


def test_scene_export_zip_files_are_unchanged():
    import io

    from core.scene_export import build_scene_zip

    buf = build_scene_zip(
        _make_entries(3),
        scene_id="meeting",
        session_name="Normal Session",
        session_id="sess-1",
    )
    with zipfile.ZipFile(io.BytesIO(buf)) as zf:
        names = sorted(zf.namelist())
    assert names == ["meta.txt", "notes.md", "subtitles.srt"]
