"""
TranscribePro - Export functions (TXT, SRT, JSON, DOCX)
"""
import json
from datetime import datetime
from dataclasses import asdict
from itertools import chain
from loguru import logger


def _parse_ts(ts_str: str) -> datetime:
    """Parse timestamp string, return datetime or epoch start."""
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(ts_str, fmt)
        except (ValueError, TypeError):
            continue
    return datetime(1970, 1, 1)


def _speaker_name(entry) -> str:
    spk = int(getattr(entry, "speaker_id", 0) or 0)
    speaker = {2: "Me", 1: "Other"}.get(spk, f"Speaker {spk}")
    try:
        from core.speaker_labels import speaker_label_store
        sid = getattr(entry, "session_id", "") or ""
        custom = speaker_label_store.display_name(sid, spk)
        if custom:
            speaker = custom
    except Exception:
        pass
    return speaker


def export_txt(entries, fp):
    try:
        with open(fp, "w", encoding="utf-8") as f:
            f.write("TranscribePro History\n" + "=" * 40 + "\n\n")
            for e in entries:
                ts = getattr(e, "timestamp", "")
                f.write(
                    f"[{ts}] ({_speaker_name(e)})\n"
                    f"Original: {e.source_text}\n"
                    f"Translated: {e.translated_text}\n\n"
                )
        return True
    except Exception as ex:
        logger.error(f"Export TXT: {ex}")
        return False


def export_srt(entries, fp):
    try:
        entries = iter(entries)
        first = next(entries, None)
        if first is None:
            return False
        # Calculate offset from first entry's timestamp
        base = _parse_ts(getattr(first, "timestamp", ""))
        with open(fp, "w", encoding="utf-8") as f:
            idx = 1
            previous_end = 0.0
            for e in chain((first,), entries):
                start_ms = getattr(e, "start_ms", 0)
                end_ms = getattr(e, "end_ms", 0)
                if end_ms > start_ms:
                    start_sec, end_sec = start_ms / 1000, end_ms / 1000
                else:
                    ts = getattr(e, "timestamp", "")
                    entry_time = _parse_ts(ts) if ts else base
                    start_sec = max(previous_end, (entry_time - base).total_seconds())
                    end_sec = start_sec + 3
                previous_end = end_sec

                def fmt_time(sec):
                    h = int(sec // 3600)
                    m = int((sec % 3600) // 60)
                    s = int(sec % 60)
                    ms = int((sec % 1) * 1000)
                    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

                lines = [text for text in (e.translated_text, e.source_text) if text]
                lines = list(dict.fromkeys(lines))
                if lines:
                    f.write(f"{idx}\n{fmt_time(start_sec)} --> {fmt_time(end_sec)}\n{'\n'.join(lines)}\n\n")
                    idx += 1
        return True
    except Exception as ex:
        logger.error(f"Export SRT: {ex}")
        return False


def export_json(entries, fp):
    try:
        with open(fp, "w", encoding="utf-8") as f:
            f.write("[")
            has_entries = False
            for entry in entries:
                f.write(",\n" if has_entries else "\n")
                data = json.dumps(asdict(entry), ensure_ascii=False, indent=2)
                f.write("  " + data.replace("\n", "\n  "))
                has_entries = True
            f.write("\n]" if has_entries else "]")
        return True
    except Exception as ex:
        logger.error(f"Export JSON: {ex}")
        return False


def export_docx(entries, fp):
    """Write a Word document with bilingual transcript lines."""
    try:
        from docx import Document
        from docx.shared import Pt, RGBColor
    except ImportError as ex:
        logger.error(f"Export DOCX requires python-docx: {ex}")
        return False

    try:
        doc = Document()
        title = doc.add_heading("TranscribePro Transcript", level=1)
        title.runs[0].font.color.rgb = RGBColor(0x1E, 0x29, 0x3B)

        entries = iter(entries)
        first = next(entries, None)
        if first is None:
            doc.add_paragraph("No transcript entries.")
        else:
            for e in chain((first,), entries):
                ts = getattr(e, "timestamp", "") or ""
                head = doc.add_paragraph()
                run = head.add_run(f"[{ts}] {_speaker_name(e)}")
                run.bold = True
                run.font.size = Pt(10)
                run.font.color.rgb = RGBColor(0x47, 0x55, 0x69)

                src = (getattr(e, "source_text", None) or "").strip()
                if src:
                    p = doc.add_paragraph()
                    label = p.add_run("Original: ")
                    label.bold = True
                    label.font.size = Pt(10)
                    body = p.add_run(src)
                    body.font.size = Pt(11)

                tr = (getattr(e, "translated_text", None) or "").strip()
                if tr:
                    p = doc.add_paragraph()
                    label = p.add_run("Translation: ")
                    label.bold = True
                    label.font.size = Pt(10)
                    body = p.add_run(tr)
                    body.font.size = Pt(11)

                doc.add_paragraph("")

        doc.save(fp)
        return True
    except Exception as ex:
        logger.error(f"Export DOCX: {ex}")
        return False
