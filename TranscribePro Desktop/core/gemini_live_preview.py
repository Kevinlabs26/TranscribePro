"""Short live voice sample synthesizer for Gemini Live Settings preview."""

import asyncio
import base64
from contextlib import suppress
import io
import json
import wave

from websockets.exceptions import ConnectionClosed

from core.diagnostics import redact_text
from core.gemini_live_protocol import (
    GEMINI_LIVE_OUTPUT_RATE,
    build_setup_message,
    build_text_input_message,
)
from core.gemini_live_turn import (
    GeminiLiveError,
    decode_live_frame,
    default_ws_connect,
    is_auth_failure,
)

_PREVIEW_PROMPTS = {
    "zh": ("en", "zh-Hans", "Hello, this is a preview of the selected live interpreter voice."),
    "en": ("zh-Hans", "en", "你好，这是当前实时同传音色的试听效果。"),
    "fr": ("en", "fr", "Hello, this is a preview of the selected live interpreter voice."),
    "es": ("en", "es", "Hello, this is a preview of the selected live interpreter voice."),
    "ja": ("en", "ja", "Hello, this is a preview of the selected live interpreter voice."),
    "ko": ("en", "ko", "Hello, this is a preview of the selected live interpreter voice."),
}


def pcm16_to_wav_bytes(pcm_bytes: bytes, sample_rate: int = GEMINI_LIVE_OUTPUT_RATE) -> bytes:
    """Wrap 24 kHz mono PCM16LE bytes in a standard RIFF/WAVE container."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(pcm_bytes)
    return buf.getvalue()


async def preview_gemini_live_voice(
    api_key: str,
    voice_name: str = "",
    language: str = "zh",
    connect_fn=None,
) -> bytes:
    """Fetch a short spoken sample for the selected Gemini Live voice and return WAV bytes."""
    trimmed_key = str(api_key or "").strip()
    if not trimmed_key:
        raise GeminiLiveError("auth", "Gemini API key is required.")
    connector = connect_fn or default_ws_connect
    lang_key = str(language or "zh").strip().lower().split("-")[0]
    src_lang, tgt_lang, sample_text = _PREVIEW_PROMPTS.get(lang_key, _PREVIEW_PROMPTS["zh"])

    try:
        socket = await connector(trimmed_key)
    except Exception as exc:
        detail = redact_text(str(exc) or type(exc).__name__)
        raise GeminiLiveError("auth" if is_auth_failure(detail) else "network", f"Gemini Live connection failed: {detail}") from exc

    pcm_chunks: list[bytes] = []
    total_pcm_bytes = 0
    prompt_sent = False
    try:
        await socket.send(json.dumps(build_setup_message("gemini-4-live", src_lang, tgt_lang, voice_name=voice_name)))
        async with asyncio.timeout(15.0):
            async for raw_frame in socket:
                payload = decode_live_frame(raw_frame)
                if not payload:
                    continue
                if "setupComplete" in payload and not prompt_sent:
                    prompt_sent = True
                    await socket.send(json.dumps(build_text_input_message(sample_text)))
                    continue
                content = payload.get("serverContent")
                if not isinstance(content, dict):
                    continue
                for part in (content.get("modelTurn") or {}).get("parts") or []:
                    inline = part.get("inlineData") if isinstance(part, dict) else None
                    if isinstance(inline, dict) and str(inline.get("mimeType") or "").startswith("audio/pcm"):
                        decoded = base64.b64decode(inline.get("data") or "")
                        total_pcm_bytes += len(decoded)
                        if total_pcm_bytes > 10 * 1024 * 1024:
                            raise GeminiLiveError("protocol", "Gemini Live audio response exceeded size limit.")
                        pcm_chunks.append(decoded)
                if content.get("turnComplete") or (content.get("generationComplete") and pcm_chunks):
                    break
    except asyncio.TimeoutError as exc:
        raise GeminiLiveError("network", "Gemini Live voice preview timed out.") from exc
    except ConnectionClosed as exc:
        code = exc.rcvd.code if exc.rcvd is not None else None
        detail = redact_text((exc.rcvd.reason if exc.rcvd is not None else "") or str(code or ""))
        raise GeminiLiveError("auth" if is_auth_failure(detail, code) else "network", f"Gemini Live rejected connection ({code}): {detail}") from exc
    finally:
        with suppress(Exception):
            await socket.close()

    if not pcm_chunks:
        raise GeminiLiveError("protocol", "Gemini Live returned no preview audio.")
    return pcm16_to_wav_bytes(b"".join(pcm_chunks))
