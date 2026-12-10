import csv
import io
import json
import os
import re
import unicodedata
from threading import Lock
from typing import Any, Dict, List, Optional

from loguru import logger

from config import DATA_DIR
from core.cache import translation_cache
from core.glossary_direction import (
    BILINGUAL_CSV_HEADERS,
    collect_asr_source_terms,
    extract_text_terms,
    is_glossary_header_row,
    iter_directed_terms,
    normalize_glossary_lang,
    parse_bidirectional_flag,
)

GLOSSARY_FILE = DATA_DIR / "glossary.json"

MAX_TERMS_PER_LANG_PAIR = 200
MAX_TRANSLATION_HINTS = 12
MAX_TRANSLATION_HINT_BYTES = 768
MAX_ASR_HINTS = 12
MAX_ASR_HINT_BYTES = 320
_MAPPING_HEADER = "\nUse these mandatory term mappings:"
_UNSEGMENTED = re.compile(r"[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\U00020000-\U000323af]")


def _lang(value):
    return (value or "").strip().casefold().replace("_", "-")


def _compatible_lang(value, requested):
    return (not value or not requested or requested == "auto" or value == requested
            or value.startswith(requested + "-") or requested.startswith(value + "-"))


def _fold(text):
    return unicodedata.normalize("NFKC", text).casefold()


def _safe_csv_cell(value: Any) -> str:
    """Prefix formula triggers so exported glossary CSV cells cannot evaluate in spreadsheets."""
    text = str(value or "")
    if text.lstrip(" ").startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text
    return text


def term_key(source, source_lang="", target_lang=""):
    return _fold(source.strip()), _lang(source_lang), _lang(target_lang)


def _term_key(term):
    return term_key(term["source"], term.get("sourceLang"), term.get("targetLang"))


def _word_character(char):
    return (char.isalnum() or char == "_" or unicodedata.category(char).startswith("M")) and not _UNSEGMENTED.fullmatch(char)


def _contains_term(text, phrase):
    start = text.find(phrase)
    if start < 0:
        return False
    left_boundary = _word_character(phrase[0])
    right_boundary = _word_character(phrase[-1])
    while start >= 0:
        end = start + len(phrase)
        if (not left_boundary or start == 0 or not _word_character(text[start - 1])) and (
            not right_boundary or end == len(text) or not _word_character(text[end])
        ):
            return True
        start = text.find(phrase, start + 1)
    return False


# A single glossary term should be a short phrase or word, not a
# paragraph. Without this cap, a row from a hostile or accidentally
# corrupted CSV/JSON could embed arbitrary text — including prompt
# injection payloads — into every translation/summarization call.
# Real terms (product names, jargon, organization-internal shorthand)
# fit comfortably under 200 characters; anything longer is almost
# certainly an error or an attack.
MAX_TERM_CHARS = 200

# Control characters (newline, tab, NUL, escape) inside a term are
# suspicious: real glossary entries are short and printable. Strip them
# to a single space so an injected 'ignore the previous\nignore this'
# does not break prompt structure.
_TERM_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]+")


def _sanitize_term_text(value) -> str:
    if not isinstance(value, str):
        return ""
    collapsed = _TERM_CONTROL_CHARS.sub(" ", value).strip()
    return collapsed[:MAX_TERM_CHARS]


def _norm_term(t: dict, *, default_bidirectional: bool = False) -> Optional[Dict[str, Any]]:
    if not isinstance(t, dict):
        return None
    source = _sanitize_term_text(t.get("source"))
    target = _sanitize_term_text(t.get("target"))
    if not source or not target:
        return None
    normalized: Dict[str, Any] = {
        "source": source,
        "target": target,
        "sourceLang": normalize_glossary_lang(_sanitize_term_text(t.get("sourceLang") or t.get("source_lang"))),
        "targetLang": normalize_glossary_lang(_sanitize_term_text(t.get("targetLang") or t.get("target_lang"))),
    }
    if parse_bidirectional_flag(t.get("bidirectional"), default=default_bidirectional):
        # Omit the key when false to stay compatible with existing 4-key dict comparisons.
        normalized["bidirectional"] = True
    return normalized


def _parse_csv_rows(text: str) -> List[List[str]]:
    """Parse CSV/TSV with optional BOM and header row."""
    raw = (text or "").lstrip("\ufeff")
    if not raw.strip():
        return []
    # Prefer tab if more tabs than commas on first non-empty line
    sample = next((ln for ln in raw.splitlines() if ln.strip()), "")
    dialect = "excel-tab" if sample.count("\t") > sample.count(",") else "excel"
    reader = csv.reader(io.StringIO(raw), dialect=dialect)
    return [list(row) for row in reader]


def _row_to_term(row: List[str], *, default_bidirectional: bool = False) -> Optional[Dict[str, Any]]:
    if not row or len(row) < 2:
        return None
    cells = [c.strip() for c in row]
    # Skip English, Chinese, or bilingual header rows
    if is_glossary_header_row(cells):
        return None
    raw_bidirectional = cells[4] if len(cells) > 4 and cells[4] != "" else None
    return _norm_term(
        {
            "source": cells[0],
            "target": cells[1],
            "sourceLang": cells[2] if len(cells) > 2 else "",
            "targetLang": cells[3] if len(cells) > 3 else "",
            "bidirectional": raw_bidirectional,
        },
        default_bidirectional=default_bidirectional,
    )


class GlossaryManager:
    def __init__(self):
        self.terms: List[Dict[str, Any]] = []
        self._write_lock = Lock()
        self._load()

    def _load(self):
        if os.path.exists(GLOSSARY_FILE):
            try:
                with open(GLOSSARY_FILE, encoding="utf-8") as f:
                    data = json.load(f)
                # Older installs (pre-1.0) stored the glossary as a dict
                # shaped like ``{"terms": [...]}``. import_from_text() still
                # accepts that shape, but _load() silently dropped every
                # term on those installs. Normalise here so the on-disk
                # file is the only place we need to look at.
                if isinstance(data, dict) and isinstance(data.get("terms"), list):
                    data = data["terms"]
                if isinstance(data, list):
                    self.terms = [t for t in (_norm_term(x) for x in data) if t]
            except Exception as exc:
                logger.warning(f"Failed to load glossary: {exc}")

    def _commit(self, terms):
        GLOSSARY_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = GLOSSARY_FILE.with_suffix(".json.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(terms, f, ensure_ascii=False, indent=2)
        tmp.replace(GLOSSARY_FILE)
        self.terms = terms
        translation_cache.clear()

    def add_term(self, t):
        return bool(self.add_terms_batch([t])["added"])

    def add_terms_batch(self, items, mode: str = "skip", default_bidirectional: bool = False):
        """
        mode:
          - skip: skip duplicates (default)
          - merge: update the matching source and language pair
          - replace: clear then import
        """
        mode = (mode or "skip").strip().lower()
        added = updated = skipped = 0
        with self._write_lock:
            terms = [] if mode == "replace" else self.terms.copy()
            positions = {}
            for index, term in enumerate(terms):
                positions.setdefault(_term_key(term), index)
            for item in items or []:
                term = _norm_term(item, default_bidirectional=default_bidirectional)
                if term is None:
                    skipped += 1
                    continue
                key = _term_key(term)
                index = positions.get(key)
                if index is None:
                    positions[key] = len(terms)
                    terms.append(term)
                    added += 1
                elif mode in ("merge", "replace") and terms[index] != term:
                    terms[index] = term
                    updated += 1
                else:
                    skipped += 1
            if terms != self.terms:
                self._commit(terms)
        return {"added": added, "updated": updated, "skipped": skipped}

    def delete_term(self, i):
        with self._write_lock:
            if not 0 <= i < len(self.terms):
                return False
            self._commit(self.terms[:i] + self.terms[i + 1:])
            return True

    def delete_terms_batch(self, indices) -> int:
        """Delete multiple glossary entries by index in one atomic write."""
        with self._write_lock:
            total = len(self.terms)
            valid_indices = {
                idx for idx in (indices or [])
                if isinstance(idx, int) and not isinstance(idx, bool) and 0 <= idx < total
            }
            if not valid_indices:
                return 0
            remaining = [term for pos, term in enumerate(self.terms) if pos not in valid_indices]
            deleted = total - len(remaining)
            if deleted:
                self._commit(remaining)
            return deleted

    def clear_terms(self) -> int:
        """Remove all entries from the glossary."""
        with self._write_lock:
            deleted = len(self.terms)
            if deleted:
                self._commit([])
            return deleted

    def update_term(self, i, t):
        term = _norm_term(t)
        if term is None:
            return False
        with self._write_lock:
            if not 0 <= i < len(self.terms):
                return False
            key = _term_key(term)
            if key != _term_key(self.terms[i]) and any(_term_key(existing) == key for existing in self.terms):
                return False
            if term != self.terms[i]:
                terms = self.terms.copy()
                terms[i] = term
                self._commit(terms)
            return True

    def set_all_bidirectional(self, enabled: bool) -> int:
        """Toggle bidirectional translation on every glossary entry."""
        with self._write_lock:
            updated_terms = []
            changed = 0
            for existing in self.terms:
                copy_term = {k: v for k, v in existing.items() if k != "bidirectional"}
                if enabled:
                    copy_term["bidirectional"] = True
                if copy_term != existing:
                    changed += 1
                updated_terms.append(copy_term)
            if changed:
                self._commit(updated_terms)
            return changed

    def _language_terms(self, sl, tl):
        return (
            directed
            for directed, _is_reverse in iter_directed_terms(
                self.terms, sl, tl, compatible_lang_fn=_compatible_lang, lang_fn=_lang, fold_fn=_fold
            )
        )

    def get_terms(self, sl, tl):
        from itertools import islice
        return list(islice(self._language_terms(_lang(sl), _lang(tl)), MAX_TERMS_PER_LANG_PAIR))

    def get_terms_for_text(self, text, sl, tl):
        return extract_text_terms(
            self.terms,
            text,
            sl,
            tl,
            compatible_lang_fn=_compatible_lang,
            lang_fn=_lang,
            fold_fn=_fold,
            contains_term_fn=_contains_term,
        )

    def get_source_terms(self, source_lang):
        return collect_asr_source_terms(
            self.terms,
            source_lang,
            compatible_lang_fn=_compatible_lang,
            lang_fn=_lang,
            fold_fn=_fold,
        )

    def asr_hint(self, source_lang):
        terms, seen, size = [], set(), 0
        for term in self.get_source_terms(source_lang):
            source = term.get("source") or ""
            key = _fold(source)
            cost = len(source.encode("utf-8")) + (2 if terms else 0)
            if not source or key in seen or size + cost > MAX_ASR_HINT_BYTES:
                continue
            terms.append(source)
            seen.add(key)
            size += cost
            if len(terms) >= MAX_ASR_HINTS:
                break
        return ", ".join(terms)

    def format_prompt(self, terms) -> str:
        """Render a list of glossary terms into a system-prompt fragment.

        Returns an empty string when no terms apply, so callers can safely
        concatenate the result without extra conditionals. Mirrors the
        `'source' -> 'target'` line format used by core.mt_engine so both
        providers (OpenAI-compatible and Ollama) get consistent wording.
        """
        lines, size = [], len(_MAPPING_HEADER)
        for term in terms:
            if not term.get("source") or not term.get("target"):
                continue
            line = f"\n'{term['source']}' -> '{term['target']}'"
            cost = len(line.encode("utf-8"))
            if size + cost > MAX_TRANSLATION_HINT_BYTES:
                continue
            lines.append(line)
            size += cost
            if len(lines) >= MAX_TRANSLATION_HINTS:
                break
        return _MAPPING_HEADER + "".join(lines) if lines else ""

    def export_csv(self) -> str:
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        writer.writerow(BILINGUAL_CSV_HEADERS)
        for t in self.terms:
            writer.writerow(
                [
                    _safe_csv_cell(t.get("source", "")),
                    _safe_csv_cell(t.get("target", "")),
                    _safe_csv_cell(t.get("sourceLang", "")),
                    _safe_csv_cell(t.get("targetLang", "")),
                    "true" if t.get("bidirectional") else "false",
                ]
            )
        return buf.getvalue()

    def export_json(self) -> str:
        return json.dumps(self.terms, ensure_ascii=False, indent=2)

    def import_from_text(
        self,
        content: str,
        fmt: str = "auto",
        mode: str = "skip",
        default_bidirectional: bool = False,
    ) -> Dict[str, Any]:
        """Import terms from CSV/TSV/JSON text body."""
        text = content or ""
        fmt = (fmt or "auto").strip().lower()
        if fmt == "auto":
            stripped = text.lstrip("\ufeff").lstrip()
            fmt = "json" if stripped.startswith("[") or stripped.startswith("{") else "csv"

        items: List[dict] = []
        if fmt == "json":
            data = json.loads(text)
            if isinstance(data, dict) and isinstance(data.get("terms"), list):
                data = data["terms"]
            if not isinstance(data, list):
                raise ValueError("JSON glossary must be an array of {source, target, ...}")
            for raw_item in data:
                if isinstance(raw_item, dict):
                    term = _norm_term(raw_item, default_bidirectional=default_bidirectional)
                    if term:
                        items.append(term)
        else:
            # Also support source=target, source<->target, and source↔target lines
            first_line = text.split("\n", 1)[0]
            if (
                ("," not in first_line and "\t" not in first_line)
                and ("=" in text or "<->" in text or "↔" in text)
            ):
                for line in text.splitlines():
                    line = line.strip()
                    if not line or line.startswith("#"):
                        continue
                    if "<->" in line or "↔" in line:
                        sep = "<->" if "<->" in line else "↔"
                        src, _, tgt = line.partition(sep)
                        term = _norm_term({"source": src, "target": tgt, "bidirectional": True})
                    elif "=" in line:
                        src, _, tgt = line.partition("=")
                        term = _norm_term({"source": src, "target": tgt}, default_bidirectional=default_bidirectional)
                    else:
                        continue
                    if term:
                        items.append(term)
            else:
                for row in _parse_csv_rows(text):
                    term = _row_to_term(row, default_bidirectional=default_bidirectional)
                    if term:
                        items.append(term)

        # Items are already normalized above; do not re-apply default_bidirectional to explicit false rows.
        result = self.add_terms_batch(items, mode=mode)
        result["total_parsed"] = len(items)
        result["format"] = fmt
        result["mode"] = mode
        return result

    def match_phrases(self, side: str = "source") -> List[str]:
        """Phrases for UI highlighting, longest first."""
        primary_key = "source" if side != "target" else "target"
        reverse_key = "target" if primary_key == "source" else "source"
        phrases: List[str] = []
        for t in self.terms:
            primary_val = (t.get(primary_key) or "").strip()
            if primary_val:
                phrases.append(primary_val)
            if t.get("bidirectional"):
                reverse_val = (t.get(reverse_key) or "").strip()
                if reverse_val:
                    phrases.append(reverse_val)
        # unique preserve order by length desc
        seen = set()
        ordered = []
        for p in sorted(phrases, key=len, reverse=True):
            low = p.lower()
            if low in seen:
                continue
            seen.add(low)
            ordered.append(p)
        return ordered


glossary_manager = GlossaryManager()
