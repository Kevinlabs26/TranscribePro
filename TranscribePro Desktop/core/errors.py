"""
TranscribePro - Error handling module
Uses exception type dispatch instead of fragile string matching.
"""
from enum import Enum
from typing import Optional
from dataclasses import dataclass, field
from datetime import datetime
from collections import deque
from loguru import logger
import re
import json
import sys


class ErrorSeverity(Enum):
    INFO = "info"
    WARNING = "warning"
    ERROR = "error"
    CRITICAL = "critical"


@dataclass
class ErrorInfo:
    severity: ErrorSeverity
    title: str
    message: str
    suggestion: str = ""
    recoverable: bool = True
    timestamp: datetime = None

    def __post_init__(self):
        if self.timestamp is None:
            self.timestamp = datetime.now()


# ---- Domain exception classes ----

class TranscribeError(Exception):
    """Base for app-specific errors."""
    error_type = "general"
    recoverable = True

class NetworkError(TranscribeError):
    error_type = "network"

class ApiKeyError(TranscribeError):
    error_type = "api_key"

class RateLimitError(TranscribeError):
    error_type = "rate_limit"
    recoverable = True

class AudioDeviceError(TranscribeError):
    error_type = "audio_device"

class VirtualCableUnavailable(AudioDeviceError):
    def __init__(self):
        if sys.platform == "darwin":
            super().__init__("BlackHole 2ch is unavailable. Install it to enable voice output.")
        else:
            super().__init__("VB-CABLE playback is unavailable. Enable CABLE Input in Windows.")

class ModelLoadError(TranscribeError):
    error_type = "model_load"
    recoverable = False

class PermissionError_(TranscribeError):
    error_type = "permission"


ERROR_SUGGESTIONS = {
    "network": "Please check network connection",
    "provider_blocked": "Provider blocked this network (often VPN exit). Switch VPN node, split-tunnel api.groq.com, or use another provider.",
    "provider_config": "Translation provider misconfigured. In Settings → Translation choose Groq, or set a Base URL for the compatible provider.",
    "api_key": "Please check API Key in Settings",
    "rate_limit": "Rate limit reached, retry later or switch API Key",
    "audio_device": "Audio device unavailable",
    "model_load": "Model failed to load, check memory",
    "permission": "Insufficient permissions",
    "ollama": "Start Ollama locally or switch translation engine",
    "quota": "Cloud quota exhausted",
    "backlog": "Speech processing backlog is full",
}


# -----------------------------------------------------------------------
# LLM output normalizers
#
# LLMs frequently wrap JSON in a Markdown code fence even when the system
# prompt forbids it ("Return JSON only"). The naive chain
# `.removeprefix("```json").removeprefix("```").removesuffix("```")` only
# strips ONE outer fence in each direction, so a double-wrapped response
# like `\`\`\`json\n\`\`\`json\n{...}\n\`\`\`\n\`\`\`` survives the first two
# strips and breaks json.loads, killing the brief. We need a regex that
# strips up to two leading and two trailing fences on any of
# ```` ``` ```` / ```` ```json ```` / ```` ```JSON ```` / similar variants.
#
# The helper tries the stripped text as JSON first; if that fails it
# falls back to a regex extraction of the first {...} / [...] block. This
# recovers cases where the model added a leading sentence like
# "Sure, here is the brief: {\"summary\": ...}" without any fence.
_FENCE_LINE = re.compile(r"^\s*```(?:json|JSON)?\s*$", re.M)
_JSON_OBJECT = re.compile(r"\{[\s\S]*\}")
_JSON_ARRAY = re.compile(r"\[[\s\S]*\]")


def strip_markdown_fence(text: str) -> str:
    """Strip up to two Markdown code fences (```/```json) from each end of
    a model response. Preserves any inner JSON. The previous single-shot
    removeprefix/removesuffix chain broke when models double-wrapped their
    output, which is common with local llama-3, qwen, and deepseek-chat
    when the system prompt asks for JSON-only.
    """
    if not text:
        return ""
    out = text.strip()
    # Strip up to two leading fence lines.
    for _ in range(2):
        if out.lstrip().startswith("```"):
            stripped = out.lstrip()
            newline = stripped.find("\n")
            if newline == -1:
                out = ""
                break
            out = stripped[newline + 1:]
    # Strip up to two trailing fence lines.
    for _ in range(2):
        if out.rstrip().endswith("```"):
            stripped = out.rstrip()
            newline = stripped.rfind("\n")
            if newline == -1:
                out = ""
                break
            out = stripped[:newline]
    return out.strip()


def parse_llm_json(text: str):
    """Robustly parse a JSON object/array from a model response.

    Tries, in order:
      1. the stripped text (no fences) as JSON;
      2. a regex extraction of the first {...} or [...] block;
      3. raises ValueError with a hint about what was tried.
    """
    if text is None:
        raise ValueError("LLM response was empty")
    candidate = strip_markdown_fence(text)
    if candidate:
        try:
            return json.loads(candidate)
        except Exception:
            pass
    # Last resort: find the first balanced-looking JSON block.
    for pattern in (_JSON_OBJECT, _JSON_ARRAY):
        match = pattern.search(candidate or text)
        if match:
            try:
                return json.loads(match.group(0))
            except Exception:
                continue
    raise ValueError(
        f"Could not extract JSON from LLM response (first 200 chars: {repr((text or '')[:200])})"
    )


def http_error_detail(response) -> str:
    """Extract a short provider error message from an HTTP response body."""
    from core.diagnostics import redact_text
    try:
        payload = response.json()
    except Exception:
        return redact_text((getattr(response, "text", None) or "").strip())[:300]
    if not isinstance(payload, dict):
        return redact_text(str(payload))[:300]
    error = payload.get("error")
    detail = (error.get("message") or error.get("code") or "") if isinstance(error, dict) else (
        error if isinstance(error, str) else payload.get("message") or ""
    )
    return redact_text(str(detail).strip())[:300]


def format_http_error(provider: str, response, action: str = "request") -> str:
    detail = http_error_detail(response)
    suffix = f": {detail}" if detail else ""
    return f"{provider} {action} failed with HTTP {response.status_code}{suffix}."


def is_retryable_provider_error(exc: Exception) -> bool:
    """Whether another explicitly selected provider may recover the request."""
    text = str(exc).lower()
    return any(
        marker in text
        for marker in (
            "api key",
            "unauthorized",
            "authentication",
            "http 401",
            "http 403",
            "http 429",
            "rate limit",
            "too many requests",
            "quota",
            "balance",
            "http 500",
            "http 502",
            "http 503",
            "http 504",
            "timeout",
            "timed out",
            "connection",
            "connecterror",
            "network",
            "dns",
            "temporarily unavailable",
        )
    )


def classify_exception(exc: Exception) -> str:
    """Map exception types / message text to error_type strings."""
    if isinstance(exc, TranscribeError):
        return exc.error_type
    # Fallback: check common exception types
    if isinstance(exc, (ConnectionError, TimeoutError)):
        return "network"
    if isinstance(exc, PermissionError):
        return "permission"
    if isinstance(exc, MemoryError):
        return "model_load"

    text = str(exc).lower()
    # Cloudflare / geo / VPN blocks often surface as 403 + this message (even without a key).
    if any(
        k in text
        for k in (
            "access denied. please check your network settings",
            "check your network settings",
            "http 403",
            "failed with http 403",
        )
    ) or ("403" in text and any(k in text for k in ("access denied", "network settings", "cloudflare", "forbidden"))):
        return "provider_blocked"
    if any(k in text for k in ("base url", "provider is openai-compatible", "provider_config", "switch to groq")):
        return "provider_config"
    if any(k in text for k in ("api key", "unauthorized", "401", "invalid key", "authentication", "invalid_api_key", "not configured")):
        # "not configured" without Base URL wording still maps here for missing keys
        if "base url" in text:
            return "provider_config"
        return "api_key"
    if any(k in text for k in ("rate limit", "429", "too many requests")):
        return "rate_limit"
    if "ollama" in text or "11434" in text:
        return "ollama"
    if any(k in text for k in ("quota", "balance", "minutes")):
        return "quota"
    if any(k in text for k in ("audio device", "wasapi", "loopback", "microphone", "device unavailable")):
        return "audio_device"
    if "backlog" in text or "segment was skipped" in text:
        return "backlog"
    # Generic "access denied" without 403 → permission; 403 already handled above.
    if any(k in text for k in ("permission", "not allowed")):
        return "permission"
    if any(k in text for k in ("timeout", "timed out", "connection refused", "connection failed", "network", "dns")):
        return "network"
    if isinstance(exc, OSError):
        return "network"
    return "general"


def error_payload(exc: Exception, direction: str = "receive", context: str = "") -> dict:
    """Build WebSocket/API error payload with stable code for the UI."""
    from core.diagnostics import redact_text
    code = classify_exception(exc)
    # Normalize model_load → model for frontend
    ui_code = "model" if code == "model_load" else code
    if ui_code == "general":
        ui_code = "unknown"
    message = redact_text(f"{context}: {exc}" if context else str(exc))
    return {
        "direction": direction,
        "message": message,
        "code": ui_code,
        "suggestion": ERROR_SUGGESTIONS.get(code, ""),
    }


class ErrorHandler:
    def __init__(self):
        self._error_history: deque[ErrorInfo] = deque(maxlen=100)

    def handle(self, severity, title, message, error_type=None, recoverable=True):
        from core.diagnostics import redact_text
        title, message = redact_text(str(title)), redact_text(str(message))
        suggestion = ERROR_SUGGESTIONS.get(error_type, "")
        error = ErrorInfo(
            severity=severity, title=title, message=message,
            suggestion=suggestion, recoverable=recoverable,
        )
        self._error_history.append(error)
        log_msg = f"[{severity.value.upper()}] {title}: {message}"
        getattr(logger, severity.value.lower(), logger.info)(log_msg)
        return error

    def info(self, title, message, **kwargs):
        return self.handle(ErrorSeverity.INFO, title, message, **kwargs)

    def warning(self, title, message, **kwargs):
        return self.handle(ErrorSeverity.WARNING, title, message, **kwargs)

    def error(self, title, message, **kwargs):
        return self.handle(ErrorSeverity.ERROR, title, message, **kwargs)

    def critical(self, title, message, **kwargs):
        return self.handle(ErrorSeverity.CRITICAL, title, message, recoverable=False, **kwargs)

    def get_history(self, count=10):
        return list(self._error_history)[-count:][::-1]

    def clear_history(self):
        self._error_history.clear()


error_handler = ErrorHandler()


def handle_exception(exc: Exception, context=""):
    """Classify exception by type and dispatch to error_handler."""
    error_type = classify_exception(exc)
    title = ERROR_SUGGESTIONS.get(error_type, "An error occurred")
    recoverable = getattr(exc, "recoverable", True)
    message = f"{context}: {exc}" if context else str(exc)
    return error_handler.error(title, message, error_type=error_type, recoverable=recoverable)
