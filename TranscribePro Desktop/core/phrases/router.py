"""FastAPI router exposing isolated Phrasebook endpoints under /api/phrases."""

import re
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

from core.diagnostics import redact_text
from core.errors import AudioDeviceError, VirtualCableUnavailable
from core.phrases.io_codec import (
    export_phrases_csv,
    export_phrases_json,
    import_phrases_into_store,
    parse_phrases_import,
)
from core.phrases.player import phrase_player
from core.phrases.store import phrase_store

router = APIRouter(prefix="/api/phrases", tags=["phrases"])


def _valid_output_device(device) -> bool:
    return isinstance(device, str) and bool(re.fullmatch(r"default|system|vb-cable|[0-9]{1,6}", device))


@router.get("/categories")
def list_categories():
    return {"categories": phrase_store.list_categories()}


@router.post("/categories")
def create_category(d: dict):
    try:
        cat = phrase_store.create_category((d or {}).get("name", ""))
        return {"category": cat}
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)


@router.put("/categories/{category_id}")
def rename_category(category_id: int, d: dict):
    try:
        cat = phrase_store.rename_category(category_id, (d or {}).get("name", ""))
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    if cat is None:
        return JSONResponse({"error": "Category not found."}, status_code=404)
    return {"category": cat}


@router.delete("/categories/{category_id}")
def delete_category(category_id: int):
    if not phrase_store.delete_category(category_id):
        return JSONResponse({"error": "Category not found."}, status_code=404)
    return {"status": "ok"}


@router.get("")
def list_phrases(
    category_id: Optional[int] = None,
    target_lang: str = "",
    favorite_only: bool = False,
    q: str = "",
):
    phrases = phrase_store.list_phrases(
        category_id=category_id,
        target_lang=target_lang,
        favorite_only=favorite_only,
        query=q,
    )
    return {"phrases": phrases}


@router.post("")
def create_phrase(d: dict):
    try:
        phrase = phrase_store.create_phrase(d or {})
        return {"phrase": phrase}
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)


@router.put("/{phrase_id}")
def update_phrase(phrase_id: int, d: dict):
    try:
        phrase = phrase_store.update_phrase(phrase_id, d or {})
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    if phrase is None:
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    return {"phrase": phrase}


@router.delete("/{phrase_id}")
def delete_phrase(phrase_id: int):
    if not phrase_store.delete_phrase(phrase_id):
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    return {"status": "ok"}


@router.post("/batch-delete")
def batch_delete_phrases(d: dict):
    ids = (d or {}).get("ids")
    if not isinstance(ids, list):
        return JSONResponse({"error": "ids list required."}, status_code=422)
    deleted = phrase_store.batch_delete_phrases(ids)
    return {"status": "ok", "deleted": deleted}


@router.post("/translate")
async def translate_phrase(d: dict):
    from core.mt_engine import mt_manager
    from core.zh_normalize import normalize_chinese_text

    source_text = str((d or {}).get("source_text") or "").strip()
    source_lang = str((d or {}).get("source_lang") or "zh").strip() or "zh"
    target_lang = str((d or {}).get("target_lang") or "fr").strip() or "fr"
    if not source_text:
        return JSONResponse({"error": "source_text is required."}, status_code=422)
    try:
        translated, _provider = await mt_manager.translate(source_text, source_lang, target_lang)
        translated = normalize_chinese_text(translated, target_lang).strip()
        if not translated:
            return JSONResponse({"error": "Translation returned empty text."}, status_code=502)
        return {"translated_text": translated}
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=503)


@router.post("/{phrase_id}/play")
async def play_phrase(phrase_id: int, d: Optional[dict] = None):
    phrase = phrase_store.get_phrase(phrase_id)
    if phrase is None:
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    body = d or {}
    mode = str(body.get("mode") or "send").strip().lower()
    if mode not in ("send", "preview"):
        return JSONResponse({"error": "mode must be send or preview."}, status_code=422)
    output_device = body.get("output_device")
    if output_device is not None and not _valid_output_device(output_device):
        return JSONResponse({"error": "Select an available playback device."}, status_code=422)
    interrupt = bool(body.get("interrupt", True))
    try:
        res = await phrase_player.play_phrase(
            phrase, mode=mode, output_device=output_device, interrupt=interrupt
        )
        if mode == "send":
            phrase_store.increment_use_count(phrase_id)
        return res
    except (AudioDeviceError, VirtualCableUnavailable) as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=409)
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=503)


@router.post("/stop")
async def stop_phrase_playback():
    await phrase_player.stop()
    return {"status": "ok"}


@router.get("/export")
def export_phrases(format: str = "json"):
    cats = phrase_store.list_categories()
    phrases = phrase_store.list_phrases()
    if format.strip().lower() == "csv":
        return Response(
            content=export_phrases_csv(phrases),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="phrases.csv"'},
        )
    return Response(
        content=export_phrases_json(cats, phrases),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="phrases.json"'},
    )


@router.post("/import")
def import_phrases(d: dict):
    content = str((d or {}).get("content") or "")
    fmt = str((d or {}).get("format") or "auto").strip().lower()
    mode = str((d or {}).get("mode") or "merge").strip().lower()
    try:
        items = parse_phrases_import(content, fmt=fmt)
        return import_phrases_into_store(phrase_store, items, mode=mode)
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=422)
