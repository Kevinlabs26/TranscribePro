"""
Semi-automatic glossary candidates from a session transcript.

Heuristic only (no cloud NLP): prefer repeated / capitalized / multi-word tokens
paired with the entry's translation when available.
"""
from __future__ import annotations

import re
from collections import defaultdict
from typing import Iterable

from core.glossary import glossary_manager, term_key
from core.scenes import normalize_scene

_STOP_EN = {
    "a", "an", "the", "and", "or", "but", "if", "then", "else", "when", "while",
    "of", "to", "in", "on", "at", "for", "from", "by", "with", "as", "is", "are",
    "was", "were", "be", "been", "being", "this", "that", "these", "those", "it",
    "its", "we", "you", "they", "he", "she", "i", "me", "my", "our", "your",
    "their", "not", "no", "yes", "do", "does", "did", "done", "have", "has",
    "had", "will", "would", "can", "could", "should", "may", "might", "must",
    "about", "into", "over", "after", "before", "between", "through", "during",
    "there", "here", "what", "which", "who", "whom", "how", "why", "where",
    "so", "than", "too", "very", "just", "also", "only", "more", "most", "some",
    "any", "all", "each", "other", "such", "own", "same", "new", "old", "good",
    "bad", "well", "like", "get", "got", "make", "made", "go", "going", "come",
    "came", "see", "saw", "know", "think", "say", "said", "tell", "told", "use",
    "used", "using", "please", "thanks", "thank", "ok", "okay", "yeah", "yes",
    "hello", "hi", "today", "now", "next", "last", "first", "second", "time",
    "times", "one", "two", "three", "people", "thing", "things", "way", "ways",
    "again", "model", "models", "flexible", "reusable", "component", "components",
    "system", "data", "file", "files", "user", "users", "click", "open", "close",
    "start", "stop", "test", "demo", "example", "examples", "class", "session",
}

_STOP_ZH = {
    "的", "了", "是", "在", "我", "有", "和", "就", "不", "人", "都", "一", "一个",
    "上", "也", "很", "到", "说", "要", "去", "你", "会", "着", "没有", "看", "好",
    "自己", "这", "那", "他", "她", "它", "们", "我们", "你们", "他们", "什么",
    "怎么", "为什么", "可以", "因为", "所以", "但是", "如果", "或者", "以及",
    "这个", "那个", "这些", "那些", "现在", "已经", "还是", "比较", "非常", "一些",
    "一下", "然后", "开始", "进行", "使用", "通过", "关于", "对于", "之后", "之前",
}

_STOP_FR = {
    "le", "la", "les", "un", "une", "des", "de", "du", "et", "ou", "mais", "si",
    "que", "qui", "quoi", "dont", "où", "en", "dans", "sur", "sous", "avec",
    "sans", "pour", "par", "au", "aux", "ce", "cet", "cette", "ces", "je", "tu",
    "il", "elle", "on", "nous", "vous", "ils", "elles", "mon", "ton", "son",
    "ma", "ta", "sa", "mes", "tes", "ses", "est", "sont", "été", "être", "avoir",
    "a", "as", "avons", "avez", "ont", "pas", "plus", "moins", "très", "bien",
    "comme", "aussi", "alors", "donc", "car", "oui", "non", "merci", "bonjour",
}

# Multi-word English-like titles / product names
_RE_EN_PHRASE = re.compile(
    r"\b(?:[A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+){0,3}|[A-Z]{2,}(?:\s+[A-Z]{2,}){0,2})\b"
)
# Single technical tokens (API, OAuth, React, ...)
_RE_TECH = re.compile(r"\b[A-Za-z][A-Za-z0-9][A-Za-z0-9+./_-]{1,40}\b")
# Chinese / CJK chunks 2–8 chars (simple)
_RE_CJK = re.compile(r"[\u4e00-\u9fff]{2,8}")


def _norm_key(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip()).lower()


def _is_stop(token: str) -> bool:
    t = token.strip()
    if not t or len(t) < 2:
        return True
    low = t.lower()
    if low in _STOP_EN or low in _STOP_FR:
        return True
    if t in _STOP_ZH:
        return True
    if t.isdigit():
        return True
    if len(t) <= 2 and t.isalpha() and t.islower():
        return True
    return False


def _extract_from_text(text: str) -> list[str]:
    if not text:
        return []
    found: list[str] = []
    for match in _RE_EN_PHRASE.finditer(text):
        found.append(match.group(0).strip())
    for match in _RE_TECH.finditer(text):
        tok = match.group(0).strip()
        # Prefer tokens that look technical / proper
        if tok[:1].isupper() or any(c.isupper() for c in tok[1:]) or any(c in tok for c in "+./_-"):
            found.append(tok)
        elif len(tok) >= 5 and tok.lower() not in _STOP_EN:
            found.append(tok)
    for match in _RE_CJK.finditer(text):
        found.append(match.group(0).strip())
    # de-dupe preserve order
    out = []
    seen = set()
    for item in found:
        key = _norm_key(item)
        if key in seen or _is_stop(item):
            continue
        seen.add(key)
        out.append(item)
    return out


def extract_term_candidates(
    entries: Iterable,
    *,
    min_count: int = 2,
    limit: int = 30,
    scene: str | None = None,
) -> list[dict]:
    """
    Return candidates: {source, target, count, source_lang, target_lang, already_in_glossary}
    """
    existing = set()
    for t in glossary_manager.terms:
        if t.get("source"):
            existing.add(term_key(t["source"], t.get("sourceLang"), t.get("targetLang")))
        if t.get("bidirectional") and t.get("target"):
            existing.add(term_key(t["target"], t.get("targetLang"), t.get("sourceLang")))

    # key -> stats
    stats: dict[str, dict] = {}
    pair_counts: dict[tuple[str, str], int] = defaultdict(int)

    for entry in entries:
        if isinstance(entry, dict):
            src = (entry.get("source_text") or "").strip()
            tgt = (entry.get("translated_text") or "").strip()
            sl = (entry.get("source_lang") or "").strip()
            tl = (entry.get("target_lang") or "").strip()
        else:
            src = (getattr(entry, "source_text", "") or "").strip()
            tgt = (getattr(entry, "translated_text", "") or "").strip()
            sl = (getattr(entry, "source_lang", "") or "").strip()
            tl = (getattr(entry, "target_lang", "") or "").strip()

        tokens = _extract_from_text(src)
        # Also pull strong tokens from target if source is short
        if len(tokens) < 2:
            tokens.extend(_extract_from_text(tgt))

        for token in tokens:
            key = _norm_key(token)
            if not key:
                continue
            bucket = stats.setdefault(
                key,
                {
                    "source": token,
                    "count": 0,
                    "targets": defaultdict(int),
                    "source_lang": sl,
                    "target_lang": tl,
                },
            )
            bucket["count"] += 1
            # Prefer display form with more capitals / longer
            if len(token) > len(bucket["source"]) or (token[:1].isupper() and not bucket["source"][:1].isupper()):
                bucket["source"] = token
            if tgt and token.lower() in src.lower():
                # weak pairing: whole-sentence translation as soft suggestion only once
                pass
            if sl:
                bucket["source_lang"] = sl
            if tl:
                bucket["target_lang"] = tl

        # Short term-like source lines only (not full sentences)
        src_words = src.split()
        if src and tgt and 1 <= len(src_words) <= 3 and len(src) <= 40 and not _is_stop(src):
            if not src.endswith((".", "?", "!", "。", "？", "！")):
                pair_counts[(_norm_key(src), tgt)] += 1
                key = _norm_key(src)
                bucket = stats.setdefault(
                    key,
                    {
                        "source": src,
                        "count": 0,
                        "targets": defaultdict(int),
                        "source_lang": sl,
                        "target_lang": tl,
                    },
                )
                bucket["count"] += 1
                bucket["targets"][tgt] += 1

    # Scene-specific min_count: lectures tolerate singles for rare jargon if capitalized
    scene_id = normalize_scene(scene) if scene else ""
    effective_min = 1 if scene_id in {"lecture", "media", "customer"} else min_count

    results = []
    for key, bucket in stats.items():
        count = int(bucket["count"])
        source = bucket["source"]
        words = source.split()
        # Never promote long sentence fragments as glossary terms
        if len(words) > 4 or len(source) > 48:
            continue
        if _is_stop(source):
            continue
        looks_termish = (
            source[:1].isupper()
            or any(c in source for c in "+./_-")
            or bool(re.search(r"[\u4e00-\u9fff]", source))
            or (len(words) >= 2 and all(w[:1].isupper() for w in words if w))
        )
        if count < effective_min:
            if not (count == 1 and looks_termish):
                continue
            if scene_id not in {"lecture", "media", "customer", "meeting"}:
                continue
        # Lowercase single English words need repetition
        if source.isascii() and source.islower() and len(words) == 1 and count < max(effective_min, 2):
            continue

        target = ""
        if bucket["targets"]:
            target = max(bucket["targets"].items(), key=lambda kv: kv[1])[0]
        # Fallback pair map
        if not target:
            best_pair = None
            best_n = 0
            for (pk, pt), n in pair_counts.items():
                if pk == key and n > best_n:
                    best_pair, best_n = pt, n
            if best_pair:
                target = best_pair

        source_lang = bucket.get("source_lang") or ""
        target_lang = bucket.get("target_lang") or ""
        results.append(
            {
                "source": source,
                "target": target,
                "count": count,
                "source_lang": source_lang,
                "target_lang": target_lang,
                "already_in_glossary": term_key(source, source_lang, target_lang) in existing,
            }
        )

    results.sort(key=lambda r: (-r["count"], -len(r["source"]), r["source"].lower()))
    # Prefer not-yet-in-glossary first while keeping score order within groups
    results.sort(key=lambda r: (r["already_in_glossary"], -r["count"], r["source"].lower()))
    return results[: max(1, min(limit, 50))]
