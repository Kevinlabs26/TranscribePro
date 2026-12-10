"""JSON and CSV/TSV import/export helpers for the Phrasebook module."""

import csv
import io
import json
from typing import Any, Dict, List

from core.glossary_direction import normalize_glossary_lang

BILINGUAL_PHRASE_HEADERS = [
    "分类 (category)",
    "步骤分组 (step_group)",
    "中文提示 (source_text)",
    "外语译文 (target_text)",
    "目标语言 (target_lang)",
    "收藏 (favorite)",
]

_HEADER_TOKENS = frozenset({
    "category", "分类", "分类 (category)",
    "step_group", "step", "步骤", "步骤分组", "步骤分组 (step_group)",
    "source", "source_text", "中文", "中文提示", "原文", "中文提示 (source_text)",
    "target", "target_text", "译文", "外语译文", "外语译文 (target_text)",
})


def _is_header_row(cells: List[str]) -> bool:
    first_three = [c.strip().lower() for c in cells[:4] if c.strip()]
    return bool(first_three) and any(tok in _HEADER_TOKENS for tok in first_three)


def _truthy(raw: Any) -> bool:
    if isinstance(raw, bool):
        return raw
    return str(raw or "").strip().lower() in {"1", "true", "yes", "y", "是", "★", "favorite"}


def _norm_lang(raw: Any) -> str:
    clean = str(raw or "").strip()
    if not clean:
        return "fr"
    normalized = normalize_glossary_lang(clean)
    return normalized or clean


def export_phrases_json(categories: List[Dict[str, Any]], phrases: List[Dict[str, Any]]) -> str:
    payload = {
        "categories": [{"name": c["name"], "sort_order": c.get("sort_order", 0)} for c in categories],
        "phrases": [
            {
                "category": p.get("category_name") or "",
                "step_group": p.get("step_group") or "",
                "source_text": p.get("source_text") or "",
                "target_text": p.get("target_text") or "",
                "target_lang": p.get("target_lang") or "fr",
                "favorite": bool(p.get("favorite")),
            }
            for p in phrases
        ],
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


def _safe_csv_cell(value: Any) -> str:
    """Prefix spreadsheet formula triggers so exported cells never execute in Excel/Sheets."""
    text = str(value or "")
    if text.lstrip(" ").startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text
    return text


def export_phrases_csv(phrases: List[Dict[str, Any]]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(BILINGUAL_PHRASE_HEADERS)
    for p in phrases:
        writer.writerow([
            _safe_csv_cell(p.get("category_name") or ""),
            _safe_csv_cell(p.get("step_group") or ""),
            _safe_csv_cell(p.get("source_text") or ""),
            _safe_csv_cell(p.get("target_text") or ""),
            _safe_csv_cell(p.get("target_lang") or "fr"),
            "true" if p.get("favorite") else "false",
        ])
    return "\ufeff" + buf.getvalue()


def _parse_json_items(raw_text: str) -> List[Dict[str, Any]]:
    data = json.loads(raw_text)
    rows = data.get("phrases") if isinstance(data, dict) else data
    if not isinstance(rows, list):
        raise ValueError("Invalid phrase JSON payload.")
    return [
        {
            "category": str(r.get("category") or r.get("category_name") or "").strip(),
            "step_group": str(r.get("step_group") or "").strip(),
            "source_text": str(r.get("source_text") or r.get("source") or "").strip(),
            "target_text": str(r.get("target_text") or r.get("target") or "").strip(),
            "target_lang": _norm_lang(r.get("target_lang") or r.get("targetLang") or "fr"),
            "favorite": _truthy(r.get("favorite")),
        }
        for r in rows if isinstance(r, dict)
    ]


def _parse_csv_items(raw_text: str) -> List[Dict[str, Any]]:
    sample = next((ln for ln in raw_text.splitlines() if ln.strip()), "")
    dialect = "excel-tab" if sample.count("\t") > sample.count(",") else "excel"
    items: List[Dict[str, Any]] = []
    for row in csv.reader(io.StringIO(raw_text), dialect=dialect):
        cells = [c.strip() for c in row]
        if not cells or _is_header_row(cells):
            continue
        if len(cells) >= 4:
            items.append({
                "category": cells[0],
                "step_group": cells[1],
                "source_text": cells[2],
                "target_text": cells[3],
                "target_lang": _norm_lang(cells[4] if len(cells) > 4 else "fr"),
                "favorite": _truthy(cells[5] if len(cells) > 5 else False),
            })
        elif len(cells) >= 2:
            items.append({
                "category": "",
                "step_group": "",
                "source_text": cells[0],
                "target_text": cells[1],
                "target_lang": _norm_lang(cells[2] if len(cells) > 2 else "fr"),
                "favorite": False,
            })
    return items


def parse_phrases_import(raw_text: str, fmt: str = "auto") -> List[Dict[str, Any]]:
    clean = (raw_text or "").lstrip("\ufeff").strip()
    if not clean:
        return []
    use_json = fmt == "json" or (fmt == "auto" and clean.startswith(("{", "[")))
    raw_items = _parse_json_items(clean) if use_json else _parse_csv_items(clean)
    return [item for item in raw_items if item["source_text"] or item["target_text"]]


def import_phrases_into_store(store, items: List[Dict[str, Any]], mode: str = "merge") -> Dict[str, int]:
    """Import normalized phrase dicts into store with category resolution."""
    eff_mode = (mode or "merge").strip().lower()
    if eff_mode == "replace":
        store.clear_all()
    categories = {c["name"]: c["id"] for c in store.list_categories()}
    existing = {
        (p.get("category_id"), p["source_text"], p["target_lang"]): p["id"]
        for p in store.list_phrases()
    }
    added = updated = skipped = 0
    for item in items:
        cat_name = item.get("category") or ""
        cat_id = None
        if cat_name:
            if cat_name not in categories:
                categories[cat_name] = store.create_category(cat_name)["id"]
            cat_id = categories[cat_name]
        key = (cat_id, item["source_text"], item["target_lang"])
        payload = {**item, "category_id": cat_id}
        if key in existing:
            if eff_mode == "merge":
                store.update_phrase(existing[key], payload)
                updated += 1
            else:
                skipped += 1
        else:
            created = store.create_phrase(payload)
            existing[key] = created["id"]
            added += 1
    return {"added": added, "updated": updated, "skipped": skipped, "imported": added + updated}
