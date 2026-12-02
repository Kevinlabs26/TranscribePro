"""
Update check helpers.

Supports:
1) Custom JSON endpoint returning { version, url, changelog?, name? }
2) GitHub Releases API (…/repos/{owner}/{repo}/releases/latest)

Configure via config.UPDATE_CHECK_URL or env TRANSCRIBEPRO_UPDATE_URL.
When empty, returns a structured "not_configured" result (no network call).
"""
from __future__ import annotations

import os
from typing import Any, Dict, Optional
from urllib.parse import urlparse

import httpx
from loguru import logger
from packaging import version

from config import APP_NAME, APP_VERSION, UPDATE_CHECK_URL
from core.public_http import public_http_transport, validate_public_https_url


def _configured_url() -> str:
    env = (os.getenv("TRANSCRIBEPRO_UPDATE_URL") or "").strip()
    if env:
        return env
    return (UPDATE_CHECK_URL or "").strip()


def _validate_update_url(url: str) -> None:
    validate_public_https_url(url)


def _is_github_releases_api(url: str) -> bool:
    return "api.github.com/repos/" in url and "/releases" in url


def _pick_asset_url(assets: list) -> str:
    """Prefer Windows installer among release assets."""
    if not assets:
        return ""
    preferred = []
    others = []
    for a in assets:
        name = str(a.get("name") or "").lower()
        browser = str(a.get("browser_download_url") or "")
        if not browser:
            continue
        if name.endswith((".exe", ".msi")) or "setup" in name or "win" in name:
            preferred.append(browser)
        else:
            others.append(browser)
    return (preferred or others or [""])[0]


def _normalize_tag(tag: str) -> str:
    tag = (tag or "").strip()
    if tag.lower().startswith("v") and len(tag) > 1 and tag[1].isdigit():
        return tag[1:]
    return tag


async def check_for_update_async() -> Dict[str, Any]:
    """Async version of :func:`check_for_update`.

    The previous implementation called the synchronous ``requests.get``,
    which would block the event loop for up to 12 s on a slow network and
    stall the whole WS heartbeat path. This wrapper uses ``httpx.AsyncClient``
    and is fully awaitable. The legacy ``check_for_update()`` function is
    preserved for any background callers that do not have an event loop.
    """
    import httpx
    current = APP_VERSION
    base: Dict[str, Any] = {
        "status": "not_configured",
        "configured": False,
        "update_available": False,
        "current_version": current,
        "version": None,
        "url": "",
        "changelog": "",
        "name": APP_NAME,
        "message": "",
    }

    url = _configured_url()
    if not url:
        base["message"] = "Update check URL is not configured"
        return base

    base["configured"] = True
    # A configured URL is not evidence of a successful version check.
    base["status"] = "error"
    try:
        # Validate before HTTP setup; the transport also validates and pins
        # the actual connection IP to close the DNS rebinding window.
        _validate_update_url(url)
        headers = {"Accept": "application/json", "User-Agent": f"{APP_NAME}/{current}"}
        params = None
        if not _is_github_releases_api(url) and "api.github.com" not in url:
            params = {"api": "true", "app": APP_NAME, "version": current}

        # Do not follow redirects during metadata fetches.
        async with httpx.AsyncClient(timeout=12.0, follow_redirects=False, trust_env=False,
                                    transport=public_http_transport()) as client:
            response = await client.get(url, params=params, headers=headers)
        response.raise_for_status()
        try:
            data = response.json()
        except ValueError:
            base["message"] = "Invalid update response"
            return base
        if not isinstance(data, dict):
            base["message"] = "Invalid update response"
            return base

        if _is_github_releases_api(url) or "tag_name" in data:
            remote_version = _normalize_tag(str(data.get("tag_name") or data.get("name") or ""))
            assets = data.get("assets") if isinstance(data.get("assets"), list) else []
            download = _pick_asset_url(assets) or str(data.get("html_url") or "")
            changelog = str(data.get("body") or "")[:2000]
            name = str(data.get("name") or APP_NAME)
        else:
            remote_version = _normalize_tag(str(data.get("version") or ""))
            download = str(data.get("url") or data.get("download_url") or "")
            changelog = str(data.get("changelog") or data.get("notes") or "")[:2000]
            name = str(data.get("name") or APP_NAME)

        if not remote_version:
            base["message"] = "Remote version missing"
            return base

        try:
            newer = version.parse(remote_version) > version.parse(_normalize_tag(current))
        except version.InvalidVersion:
            base["message"] = "Invalid update version"
            return base

        if download:
            parsed_download = urlparse(download)
            if parsed_download.scheme != "https" or not parsed_download.hostname:
                raise ValueError("update download URL must use https:// and include a host")
        base["version"] = remote_version
        base["url"] = download
        base["changelog"] = changelog
        base["name"] = name

        if newer:
            base["status"] = "available"
            base["update_available"] = True
            base["message"] = f"Update available: {remote_version}"
        else:
            base["status"] = "up_to_date"
            base["message"] = "You are on the latest version"
        return base
    except httpx.TimeoutException:
        logger.warning("Update check timed out")
        base["message"] = "Update check timed out"
        return base
    except httpx.HTTPError as exc:
        logger.warning(f"Update check failed: {exc}")
        base["message"] = "Update check failed (network)"
        return base
    except ValueError as exc:
        # _validate_update_url raises ValueError on bad scheme or non-public
        # host. Surface it as a user-readable message instead of the
        # generic "Update check failed" — the user needs to know whether
        # to fix their config or the network.
        logger.warning(f"Update URL rejected: {exc}")
        base["message"] = f"Update URL is not allowed: {exc}"
        return base
    except Exception as exc:
        logger.warning(f"Update check error: {exc}")
        base["message"] = "Update check failed"
        return base


def check_for_update() -> Dict[str, Any]:
    """Synchronous wrapper around :func:`check_for_update_async`.

    Background callers that already have a running event loop should
    use ``check_for_update_async`` directly to avoid nested-loop
    deadlocks.
    """
    import asyncio
    import concurrent.futures
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
                return ex.submit(asyncio.run, check_for_update_async()).result()
        return loop.run_until_complete(check_for_update_async())
    except RuntimeError:
        return asyncio.run(check_for_update_async())


# Back-compat for any callers expecting Optional[dict] with only update info
def check_for_update_legacy() -> Optional[Dict[str, Any]]:
    result = check_for_update()
    if result.get("update_available"):
        return {
            "version": result.get("version"),
            "url": result.get("url", ""),
            "changelog": result.get("changelog", ""),
            "name": result.get("name", APP_NAME),
        }
    return None
