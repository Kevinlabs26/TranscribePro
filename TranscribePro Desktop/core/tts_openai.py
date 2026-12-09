"""Streaming PCM and buffered WAV synthesis for OpenAI-compatible TTS."""

import httpx
import numpy as np

from config import settings
from core.errors import format_http_error
from core.provider_http import provider_url

OPENAI_TTS_SAMPLE_RATE = 24000
OPENAI_TTS_BLOCK_BYTES = OPENAI_TTS_SAMPLE_RATE * 120 // 1000 * 2


class TTSUnavailable(RuntimeError):
    """Raised when the configured TTS backend cannot synthesize audio."""


def _supports_style_instructions(model_name: str) -> bool:
    normalized = model_name.strip().lower()
    return normalized.startswith("gpt-4o") or "mini-tts" in normalized


def _build_openai_tts_request(text: str, voice: str | None, response_format: str) -> tuple[str, dict, dict]:
    profile = settings.get_provider_profile(settings.tts_provider_profile)
    # Validate Base URL before wrapping into TTSUnavailable so SSRF guards raise ValueError directly.
    base_url = provider_url(profile.get("base_url") or "https://api.openai.com/v1").rstrip("/")
    api_key = str(profile.get("api_key") or "").strip()
    if not api_key and not base_url.startswith("http://127.0.0.1"):
        raise TTSUnavailable("OpenAI-compatible TTS requires an API key.")

    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    model_name = settings.get_provider_model(settings.tts_provider_profile, "tts") or settings.tts_openai_model or "tts-1"
    voice_name = voice or settings.tts_openai_voice or "alloy"
    payload = {
        "model": model_name,
        "voice": voice_name,
        "input": text or "TranscribePro voice preview.",
        "response_format": response_format,
    }
    style_instructions = str(settings.tts_openai_instructions or "").strip()
    if style_instructions and _supports_style_instructions(model_name):
        payload["instructions"] = style_instructions
    return base_url, headers, payload


async def synthesize_openai_wav(text: str, voice: str | None = None) -> tuple[bytes, str]:
    """Synthesize complete WAV audio via an OpenAI-compatible /audio/speech endpoint."""
    base_url, headers, payload = _build_openai_tts_request(text, voice, "wav")
    try:
        async with httpx.AsyncClient(
            timeout=30.0,
            trust_env=base_url.startswith("https://"),
            follow_redirects=False,
        ) as client:
            response = await client.post(f"{base_url}/audio/speech", headers=headers, json=payload)
    except httpx.HTTPError as exc:
        raise TTSUnavailable(f"OpenAI-compatible TTS failed: {exc}") from exc

    if response.status_code != 200:
        raise TTSUnavailable(format_http_error("OpenAI-compatible TTS", response))
    if not response.content:
        raise TTSUnavailable("OpenAI-compatible TTS returned no audio.")
    return response.content, "audio/wav"


def _pcm16_to_float32(raw_bytes: bytes):
    return np.frombuffer(raw_bytes, dtype="<i2").astype(np.float32) / 32768.0


async def stream_openai_pcm(text: str, voice: str | None = None):
    """Stream 24 kHz mono PCM16 audio blocks as float32 numpy chunks."""
    base_url, headers, payload = _build_openai_tts_request(text, voice, "pcm")
    pending = bytearray()
    sent_audio = False

    try:
        async with httpx.AsyncClient(
            timeout=30.0,
            trust_env=base_url.startswith("https://"),
            follow_redirects=False,
        ) as client:
            async with client.stream("POST", f"{base_url}/audio/speech", headers=headers, json=payload) as response:
                if response.status_code != 200:
                    await response.aread()
                    raise TTSUnavailable(format_http_error("OpenAI-compatible TTS", response))
                async for chunk in response.aiter_bytes():
                    if not chunk:
                        continue
                    pending.extend(chunk)
                    while len(pending) >= OPENAI_TTS_BLOCK_BYTES:
                        block = bytes(pending[:OPENAI_TTS_BLOCK_BYTES])
                        del pending[:OPENAI_TTS_BLOCK_BYTES]
                        sent_audio = True
                        yield _pcm16_to_float32(block)
    except TTSUnavailable:
        raise
    except httpx.HTTPError as exc:
        raise TTSUnavailable(f"OpenAI-compatible TTS streaming failed: {exc}") from exc

    aligned = len(pending) & ~1
    if aligned:
        sent_audio = True
        yield _pcm16_to_float32(bytes(pending[:aligned]))
    if len(pending) != aligned or not sent_audio:
        raise TTSUnavailable("OpenAI-compatible TTS returned incomplete or empty audio.")
