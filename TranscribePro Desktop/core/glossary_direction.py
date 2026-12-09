"""Bidirectional term matching and parsing helpers for the glossary engine."""

from typing import Any, Callable, Dict, Iterable, Iterator, List, Tuple

_TRUTHY_DIRECTION_TOKENS = frozenset({
    "true", "1", "yes", "y", "on", "both", "bidirectional", "bi", "<->", "↔", "是", "双向", "互译",
})
_FALSY_DIRECTION_TOKENS = frozenset({
    "false", "0", "no", "n", "off", "oneway", "unidirectional", "->", "→", "否", "单向",
})


def parse_bidirectional_flag(raw_value: Any, *, default: bool = False) -> bool:
    """Parse boolean or text direction indicators into a strict bool."""
    if isinstance(raw_value, bool):
        return raw_value
    if raw_value is None:
        return default
    token = str(raw_value).strip().lower()
    if token in _TRUTHY_DIRECTION_TOKENS:
        return True
    if token in _FALSY_DIRECTION_TOKENS:
        return False
    return default


def reverse_term_view(term: Dict[str, Any]) -> Dict[str, Any]:
    """Return a swapped view of a bidirectional glossary term for reverse lookup."""
    return {
        "source": term["target"],
        "target": term["source"],
        "sourceLang": term.get("targetLang", ""),
        "targetLang": term.get("sourceLang", ""),
        "bidirectional": True,
    }


def iter_directed_terms(
    terms: Iterable[Dict[str, Any]],
    sl: str,
    tl: str,
    *,
    compatible_lang_fn: Callable[[str, str], bool],
    lang_fn: Callable[[str], str],
    fold_fn: Callable[[str], str],
) -> Iterator[Tuple[Dict[str, Any], bool]]:
    """Yield forward matches first, then synthesized reverse views for bidirectional entries."""
    req_sl = lang_fn(sl)
    req_tl = lang_fn(tl)
    term_list = list(terms)
    for term in term_list:
        if compatible_lang_fn(lang_fn(term.get("sourceLang")), req_sl) and compatible_lang_fn(
            lang_fn(term.get("targetLang")), req_tl
        ):
            yield term, False
    for term in term_list:
        if not term.get("bidirectional"):
            continue
        if fold_fn(term.get("source") or "") == fold_fn(term.get("target") or ""):
            continue
        if compatible_lang_fn(lang_fn(term.get("targetLang")), req_sl) and compatible_lang_fn(
            lang_fn(term.get("sourceLang")), req_tl
        ):
            yield reverse_term_view(term), True


def extract_text_terms(
    terms: Iterable[Dict[str, Any]],
    text: str,
    sl: str,
    tl: str,
    *,
    compatible_lang_fn: Callable[[str, str], bool],
    lang_fn: Callable[[str], str],
    fold_fn: Callable[[str], str],
    contains_term_fn: Callable[[str, str], bool],
) -> List[Dict[str, Any]]:
    """Find matching glossary terms in text, supporting reverse direction for bidirectional pairs."""
    haystack = fold_fn(text or "")
    req_sl, req_tl = lang_fn(sl), lang_fn(tl)
    if not haystack:
        return []
    matches: Dict[str, Tuple[Tuple[Any, ...], Dict[str, Any]]] = {}
    for directed, is_reverse in iter_directed_terms(
        terms, req_sl, req_tl, compatible_lang_fn=compatible_lang_fn, lang_fn=lang_fn, fold_fn=fold_fn
    ):
        source = fold_fn(directed.get("source") or "")
        if not source or not contains_term_fn(haystack, source):
            continue
        source_lang, target_lang = lang_fn(directed.get("sourceLang")), lang_fn(directed.get("targetLang"))
        # Prefer explicit language matches over generic entries, and forward entries over reversed ties.
        specificity = (
            int(bool(source_lang)) + int(source_lang == req_sl) if req_sl not in ("", "auto") else int(not source_lang),
            bool(target_lang) and target_lang == req_tl,
            bool(target_lang),
            not is_reverse,
        )
        if source not in matches or specificity > matches[source][0]:
            matches[source] = (specificity, directed)
    return [matches[source][1] for source in sorted(matches, key=len, reverse=True)]


def collect_asr_source_terms(
    terms: Iterable[Dict[str, Any]],
    source_lang: str,
    *,
    compatible_lang_fn: Callable[[str, str], bool],
    lang_fn: Callable[[str], str],
    fold_fn: Callable[[str], str],
) -> Iterator[Dict[str, Any]]:
    """Yield forward and bidirectional-reverse source terms applicable to ASR hints."""
    language = lang_fn(source_lang)
    for directed, _is_reverse in iter_directed_terms(
        terms, language, "", compatible_lang_fn=compatible_lang_fn, lang_fn=lang_fn, fold_fn=fold_fn
    ):
        if language not in ("", "auto") or not lang_fn(directed.get("sourceLang")):
            yield directed
