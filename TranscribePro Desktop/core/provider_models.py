"""Fetch and normalize available model IDs from an OpenAI-compatible provider."""

import httpx

from core.errors import format_http_error
from core.provider_http import provider_url

MAX_DISCOVERED_MODELS = 200


def _extract_model_ids(payload: object) -> list[str]:
    """Extract unique model identifiers from OpenAI /models or fallback payloads."""
    if not isinstance(payload, dict):
        return []
    entries = payload.get("data")
    if not isinstance(entries, list):
        entries = payload.get("models")
    if not isinstance(entries, list):
        return []

    seen: set[str] = set()
    model_ids: list[str] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        raw_id = entry.get("id") or entry.get("name") or entry.get("slug") or ""
        model_id = str(raw_id).strip()
        if model_id and model_id not in seen:
            seen.add(model_id)
            model_ids.append(model_id)
    model_ids.sort(key=str.lower)
    return model_ids[:MAX_DISCOVERED_MODELS]


async def fetch_provider_models(profile: dict) -> list[str]:
    """Query {base_url}/models for a provider profile and return sorted model IDs."""
    raw_base = str(profile.get("base_url", "")).strip().rstrip("/")
    if not raw_base:
        raise ValueError("A Base URL is required.")
    validated_base = provider_url(raw_base).rstrip("/")
    api_key = str(profile.get("api_key") or "").strip()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}

    async with httpx.AsyncClient(
        timeout=10.0,
        trust_env=validated_base.startswith("https://"),
        follow_redirects=False,
    ) as client:
        response = await client.get(f"{validated_base}/models", headers=headers)

    if response.status_code >= 400:
        raise RuntimeError(format_http_error("Provider", response, "models"))
    try:
        payload = response.json()
    except ValueError:
        payload = None
    return _extract_model_ids(payload)
