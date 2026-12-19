"""FastAPI router exposing isolated Phrasebook endpoints under /api/phrases."""

import asyncio
import re
import time
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response

from config import settings
from core.diagnostics import redact_text
from core.errors import AudioDeviceError, VirtualCableUnavailable
from core.gemini_live_protocol import resolve_gemini_api_key
from core.phrases.gemini_live_adapter import translate_phrase_via_gemini_live
from core.phrases.io_codec import (
    export_phrases_csv,
    export_phrases_json,
    import_phrases_into_store,
    parse_phrases_import,
)
from core.phrases.player import phrase_player
from core.phrases.store import MAX_PHRASE_TEXT_CHARS, phrase_store

router = APIRouter(prefix="/api/phrases", tags=["phrases"])


def _notify_phrases_changed() -> None:
    try:
        from core.pipeline import translation_manager

        translation_manager.emit("phrases_changed", {"ts": time.time()})
    except Exception:
        pass


def _is_live_call_active() -> bool:
    """Return True while receive or microphone-send live translation is running."""
    try:
        from core.pipeline import translation_manager

        return bool(
            translation_manager.receive_pipeline is not None
            or translation_manager.send_microphone_running
        )
    except Exception:
        return False


def _valid_output_device(device) -> bool:
    return isinstance(device, str) and bool(re.fullmatch(r"default|system|vb-cable|[0-9]{1,6}", device))


@router.get("/categories")
def list_categories():
    return {"categories": phrase_store.list_categories()}


@router.post("/categories")
def create_category(d: dict):
    try:
        cat = phrase_store.create_category((d or {}).get("name", ""))
        _notify_phrases_changed()
        return {"category": cat}
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)


@router.post("/categories/reorder")
def reorder_categories(d: dict):
    ids = (d or {}).get("ids")
    if not isinstance(ids, list):
        return JSONResponse({"error": "ids list required."}, status_code=422)
    if len(ids) > 2000:
        return JSONResponse({"error": "Too many ids (max 2000)."}, status_code=422)
    updated = phrase_store.reorder_categories(ids)
    _notify_phrases_changed()
    return {"status": "ok", "updated": updated}


@router.put("/categories/{category_id}")
def rename_category(category_id: int, d: dict):
    try:
        cat = phrase_store.rename_category(category_id, (d or {}).get("name", ""))
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    if cat is None:
        return JSONResponse({"error": "Category not found."}, status_code=404)
    _notify_phrases_changed()
    return {"category": cat}


@router.delete("/categories/{category_id}")
def delete_category(category_id: int):
    if not phrase_store.delete_category(category_id):
        return JSONResponse({"error": "Category not found."}, status_code=404)
    _notify_phrases_changed()
    return {"status": "ok"}


def _with_audio_cache_flag(phrase: dict) -> dict:
    return {**phrase, "audio_cached": phrase_player.has_cached_audio(phrase)}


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
    return {"phrases": [_with_audio_cache_flag(item) for item in phrases]}


@router.post("")
def create_phrase(d: dict):
    try:
        phrase = phrase_store.create_phrase(d or {})
        _notify_phrases_changed()
        return {"phrase": _with_audio_cache_flag(phrase)}
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)


@router.post("/reorder")
def reorder_phrases(d: dict):
    ids = (d or {}).get("ids")
    if not isinstance(ids, list):
        return JSONResponse({"error": "ids list required."}, status_code=422)
    if len(ids) > 2000:
        return JSONResponse({"error": "Too many ids (max 2000)."}, status_code=422)
    updated = phrase_store.reorder_phrases(ids)
    _notify_phrases_changed()
    return {"status": "ok", "updated": updated}


@router.put("/{phrase_id}")
def update_phrase(phrase_id: int, d: dict):
    try:
        phrase = phrase_store.update_phrase(phrase_id, d or {})
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    if phrase is None:
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    _notify_phrases_changed()
    return {"phrase": _with_audio_cache_flag(phrase)}


@router.delete("/{phrase_id}")
def delete_phrase(phrase_id: int):
    if not phrase_store.delete_phrase(phrase_id):
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    _notify_phrases_changed()
    return {"status": "ok"}


@router.post("/batch-delete")
def batch_delete_phrases(d: dict):
    ids = (d or {}).get("ids")
    if not isinstance(ids, list):
        return JSONResponse({"error": "ids list required."}, status_code=422)
    if len(ids) > 2000:
        return JSONResponse({"error": "Too many ids (max 2000)."}, status_code=422)
    deleted = phrase_store.batch_delete_phrases(ids)
    _notify_phrases_changed()
    return {"status": "ok", "deleted": deleted}


@router.post("/batch-update")
def batch_update_phrases(d: dict):
    payload = d or {}
    ids = payload.get("ids")
    if not isinstance(ids, list):
        return JSONResponse({"error": "ids list required."}, status_code=422)
    if len(ids) > 2000:
        return JSONResponse({"error": "Too many ids (max 2000)."}, status_code=422)
    has_category = "category_id" in payload
    has_favorite = "favorite" in payload
    if not has_category and not has_favorite:
        return JSONResponse({"error": "category_id or favorite required."}, status_code=422)

    category_id = None
    if has_category:
        raw_cat = payload.get("category_id")
        if raw_cat not in (None, "", 0):
            if isinstance(raw_cat, bool) or not isinstance(raw_cat, int) or raw_cat < 0:
                return JSONResponse({"error": "category_id must be a positive integer or null."}, status_code=422)
            category_id = raw_cat

    favorite = bool(payload.get("favorite")) if has_favorite else None
    try:
        updated = phrase_store.batch_update_phrases(
            ids,
            update_category=has_category,
            category_id=category_id,
            favorite=favorite,
        )
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
    _notify_phrases_changed()
    return {"status": "ok", "updated": updated}


@router.post("/translate")
async def translate_phrase(d: dict):
    from core.mt_engine import mt_manager
    from core.zh_normalize import normalize_chinese_text

    source_text = str((d or {}).get("source_text") or "").strip()
    source_lang = str((d or {}).get("source_lang") or "auto").strip() or "auto"
    target_lang = str((d or {}).get("target_lang") or "fr").strip() or "fr"
    if not source_text:
        return JSONResponse({"error": "source_text is required."}, status_code=422)
    if len(source_text) > MAX_PHRASE_TEXT_CHARS:
        return JSONResponse({"error": f"source_text exceeds {MAX_PHRASE_TEXT_CHARS} characters."}, status_code=422)
    try:
        if not settings.offline_mode and settings.live_speech_mode == "gemini_live":
            api_key = resolve_gemini_api_key(settings)
            if not api_key:
                return JSONResponse({"error": "Gemini API key is required for Gemini Live."}, status_code=422)
            translated, wav_bytes = await translate_phrase_via_gemini_live(
                api_key, source_text, source_lang, target_lang, voice_name=settings.gemini_live_voice
            )
            translated = normalize_chinese_text(translated, target_lang).strip()
            if not translated:
                return JSONResponse({"error": "Translation returned empty text."}, status_code=502)
            if wav_bytes:
                await asyncio.to_thread(
                    phrase_player.store_cached_audio,
                    "gemini_live",
                    settings.gemini_live_voice or "default",
                    target_lang,
                    translated,
                    wav_bytes,
                )
            return {"translated_text": translated, "provider": "gemini_live"}

        mt_source = "zh" if source_lang == "auto" else source_lang
        translated, provider = await mt_manager.translate(source_text, mt_source, target_lang)
        translated = normalize_chinese_text(translated, target_lang).strip()
        if not translated:
            return JSONResponse({"error": "Translation returned empty text."}, status_code=502)
        return {"translated_text": translated, "provider": provider}
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=503)


@router.post("/{phrase_id}/play")
async def play_phrase(phrase_id: int, d: Optional[dict] = None):
    phrase = await asyncio.to_thread(phrase_store.get_phrase, phrase_id)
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
    force_refresh = bool(body.get("force_refresh", False))
    try:
        res = await phrase_player.play_phrase(
            phrase, mode=mode, output_device=output_device, interrupt=interrupt, force_refresh=force_refresh
        )
        if mode == "send" and res.get("status") == "ok":
            await asyncio.to_thread(phrase_store.increment_use_count, phrase_id)
        return res
    except (AudioDeviceError, VirtualCableUnavailable) as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=409)
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=503)


@router.post("/{phrase_id}/prewarm")
async def prewarm_phrase(phrase_id: int, d: Optional[dict] = None):
    phrase = await asyncio.to_thread(phrase_store.get_phrase, phrase_id)
    if phrase is None:
        return JSONResponse({"error": "Phrase not found."}, status_code=404)
    force_refresh = bool((d or {}).get("force_refresh", False))
    if not force_refresh and await asyncio.to_thread(phrase_player.has_cached_audio, phrase):
        return {"status": "ok", "cached": True, "audio_cached": True}
    # Pause background TTS synthesis during active calls to protect live quota.
    if _is_live_call_active():
        return JSONResponse(
            {
                "error": "Background audio pre-generation is paused during an active call.",
                "code": "call_active",
            },
            status_code=409,
        )
    try:
        res = await phrase_player.prewarm_phrase(phrase, force_refresh=force_refresh)
        _notify_phrases_changed()
        return res
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=422)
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
            headers={
                "Content-Disposition": 'attachment; filename="phrases.csv"',
                "X-Content-Type-Options": "nosniff",
            },
        )
    return Response(
        content=export_phrases_json(cats, phrases),
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="phrases.json"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/import")
def import_phrases(d: dict):
    content = str((d or {}).get("content") or "")
    if len(content) > 2_000_000:
        return JSONResponse({"error": "Import payload exceeds 2 MB limit."}, status_code=413)
    fmt = str((d or {}).get("format") or "auto").strip().lower()
    mode = str((d or {}).get("mode") or "merge").strip().lower()
    try:
        items = parse_phrases_import(content, fmt=fmt)
        if len(items) > 2000:
            return JSONResponse({"error": "Too many phrases in single import (max 2000)."}, status_code=422)
        res = import_phrases_into_store(phrase_store, items, mode=mode)
        _notify_phrases_changed()
        return res
    except Exception as exc:
        return JSONResponse({"error": redact_text(str(exc))}, status_code=422)
