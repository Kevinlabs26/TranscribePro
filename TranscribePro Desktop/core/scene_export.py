"""
Scene-aware export packs: Markdown notes + SRT (+ optional AI section).
"""
from __future__ import annotations

import io
import re
import zipfile
from datetime import datetime
from typing import Iterable

from core.scenes import get_scene, normalize_scene


# A session name is user-controlled. When we embed it in the markdown
# `**Session**: {name}` line or in the meta.txt `session_name=` line,
# we must neutralise any embedded markdown / control characters that
# could let the user reshape the export: e.g. a name like
# `# fake heading\n## Action items` would otherwise inject new sections
# into the user's exported notes, and embedded newlines / null bytes
# could break the meta.txt format. Strip all newlines and replace
# markdown-significant characters with spaces so the name stays a
# single inline line.
_NAME_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]+")


def _safe_inline_text(raw: str, fallback: str = "Session") -> str:
    """Make a string safe to embed as a single inline token in markdown."""
    if not raw:
        return fallback
    text = str(raw)
    # Collapse control chars (newline/tab/CR) into single spaces so the
    # value stays on one line.
    text = _NAME_CONTROL_CHARS.sub(" ", text)
    # Markdown-significant characters. Keeping them visible (escaped) is
    # friendlier than stripping them: `[*_` -> backslash-escaped.
    text = text.replace("\\", "\\\\")
    text = re.sub(r"([`*_~#>|])", r"\\\1", text)
    # Collapse runs of whitespace to a single space.
    text = re.sub(r"\s+", " ", text).strip()
    # Cap length so a 1MB name does not bloat the export.
    text = text[:200]
    return text or fallback


def _ms_to_srt(ms: int) -> str:
    ms = max(0, int(ms or 0))
    h = ms // 3_600_000
    m = (ms % 3_600_000) // 60_000
    s = (ms % 60_000) // 1000
    milli = ms % 1000
    return f"{h:02d}:{m:02d}:{s:02d},{milli:03d}"


def _entry_times(entries) -> list[tuple[int, int]]:
    times = []
    previous_end = 0
    for index, entry in enumerate(entries):
        start_ms = int(getattr(entry, "start_ms", 0) or 0)
        end_ms = int(getattr(entry, "end_ms", 0) or 0)
        if end_ms <= start_ms:
            start_ms = previous_end
            end_ms = start_ms + 3000
        previous_end = end_ms
        times.append((start_ms, end_ms))
    return times


def build_srt(entries) -> str:
    if not entries:
        return ""
    times = _entry_times(entries)
    lines = []
    idx = 1
    for entry, (start_ms, end_ms) in zip(entries, times):
        body_lines = []
        for text in (getattr(entry, "translated_text", ""), getattr(entry, "source_text", "")):
            text = (text or "").strip()
            if text and text not in body_lines:
                body_lines.append(text)
        if not body_lines:
            continue
        lines.append(str(idx))
        lines.append(f"{_ms_to_srt(start_ms)} --> {_ms_to_srt(end_ms)}")
        lines.extend(body_lines)
        lines.append("")
        idx += 1
    return "\n".join(lines).rstrip() + ("\n" if lines else "")


def _heading_for_scene(scene_id: str) -> str:
    scene = get_scene(scene_id)
    labels = {
        "meeting": "Meeting notes",
        "lecture": "Class / lecture notes",
        "media": "Media notes",
        "customer": "Customer conversation notes",
        "speak": "Speaking practice notes",
    }
    return labels.get(scene["id"], f"{scene['label']} notes")


def _structure_hints(scene_id: str) -> list[str]:
    scene_id = normalize_scene(scene_id)
    if scene_id == "lecture":
        return [
            "## Key concepts",
            "- _(fill from session or generate Scene notes)_",
            "",
            "## Vocabulary / terms",
            "- _(add glossary terms here)_",
            "",
            "## Questions to review",
            "- ",
            "",
        ]
    if scene_id == "meeting":
        return [
            "## Decisions",
            "- ",
            "",
            "## Action items",
            "- [ ] ",
            "",
            "## Open questions",
            "- ",
            "",
        ]
    if scene_id == "customer":
        return [
            "## Needs / pain points",
            "- ",
            "",
            "## Commitments / next steps",
            "- [ ] ",
            "",
        ]
    if scene_id == "media":
        return [
            "## Timeline highlights",
            "- ",
            "",
            "## Useful phrases",
            "- ",
            "",
        ]
    if scene_id == "speak":
        return [
            "## Practice goals",
            "- ",
            "",
            "## Phrases to reuse",
            "- ",
            "",
        ]
    return ["## Summary", "- ", ""]


def build_markdown(
    entries,
    *,
    scene_id: str,
    session_name: str = "",
    session_id: str = "",
    ai_section: str = "",
) -> str:
    scene_id = normalize_scene(scene_id)
    scene = get_scene(scene_id)
    title = _heading_for_scene(scene_id)
    # Escape the user-controlled session name before embedding it in
    # markdown. A name with newlines or `#` characters would otherwise
    # inject fake headings/sections into the export.
    name = _safe_inline_text(session_name or session_id or "Session")
    times = _entry_times(entries) if entries else []

    parts = [
        f"# {title}",
        "",
        f"- **Session**: {name}",
        f"- **Scene**: {scene['label']} (`{scene_id}`)",
        f"- **Exported**: {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"- **Lines**: {len(entries)}",
        "",
    ]

    if ai_section and ai_section.strip():
        parts.extend(["## AI scene notes", "", ai_section.strip(), ""])

    parts.extend(_structure_hints(scene_id))
    parts.extend(["## Transcript", ""])

    if not entries:
        parts.append("_(empty session)_")
        parts.append("")
    else:
        for entry, (start_ms, end_ms) in zip(entries, times):
            stamp = _ms_to_srt(start_ms).replace(",", ".")
            src = (getattr(entry, "source_text", "") or "").strip()
            tgt = (getattr(entry, "translated_text", "") or "").strip()
            parts.append(f"### [{stamp}]")
            if src:
                parts.append(f"- **Source**: {src}")
            if tgt and tgt != src:
                parts.append(f"- **Target**: {tgt}")
            parts.append("")

    parts.extend(
        [
            "---",
            "",
            "_Generated by TranscribePro scene export. Companion file: `subtitles.srt`._",
            "",
        ]
    )
    return "\n".join(parts)


def build_scene_zip(
    entries,
    *,
    scene_id: str,
    session_name: str = "",
    session_id: str = "",
    ai_section: str = "",
) -> bytes:
    scene_id = normalize_scene(scene_id)
    md = build_markdown(
        entries,
        scene_id=scene_id,
        session_name=session_name,
        session_id=session_id,
        ai_section=ai_section,
    )
    srt = build_srt(entries)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("notes.md", md)
        zf.writestr("subtitles.srt", srt or "")
        zf.writestr(
            "meta.txt",
            "\n".join(
                [
                    f"scene={scene_id}",
                    f"session_id={session_id}",
                    # meta.txt is a simple key=value format; collapse any
                    # embedded newlines in the user-controlled name to a
                    # single space so the file stays parseable.
                    f"session_name={_NAME_CONTROL_CHARS.sub(' ', session_name or '').strip()[:200]}",
                    f"lines={len(entries)}",
                    f"exported_at={datetime.now().isoformat(timespec='seconds')}",
                    "",
                ]
            ),
        )
    return buf.getvalue()
