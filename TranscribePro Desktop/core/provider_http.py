"""Validate inference endpoints and reuse connections during the daemon's lifetime."""
import asyncio
from contextlib import asynccontextmanager
from http.cookiejar import CookieJar, DefaultCookiePolicy
from ipaddress import ip_address

import httpx

_pools = {}


@asynccontextmanager
async def provider_http_pool():
    loop = asyncio.get_running_loop()
    pool = {}
    _pools[loop] = pool
    try:
        yield
    finally:
        _pools.pop(loop, None)
        await asyncio.gather(*(client.aclose() for client in pool.values()))


async def provider_post(url, *, timeout, **kwargs):
    trust_env = url.startswith("https://")
    pool = _pools.get(asyncio.get_running_loop())
    if pool is None:
        async with httpx.AsyncClient(timeout=timeout, trust_env=trust_env, follow_redirects=False) as client:
            return await client.post(url, **kwargs)
    if trust_env not in pool:
        pool[trust_env] = httpx.AsyncClient(
            trust_env=trust_env, follow_redirects=False,
            cookies=CookieJar(policy=DefaultCookiePolicy(allowed_domains=())),
        )
    return await pool[trust_env].post(url, timeout=timeout, **kwargs)


def provider_url(value):
    try:
        url = httpx.URL(value)
        if url.userinfo or url.fragment or not url.host:
            raise ValueError
        if url.scheme == "https":
            return str(url)
        if url.scheme == "http":
            # Pin localhost so a DNS/hosts override cannot send plaintext remotely.
            host = "127.0.0.1" if url.host == "localhost" else url.host
            if ip_address(host).is_loopback:
                return str(url.copy_with(host=host))
    except (httpx.InvalidURL, ValueError):
        pass
    raise ValueError("API Base URL must use HTTPS or loopback HTTP, without embedded credentials or fragments.")
