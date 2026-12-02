"""HTTPS transport for public-only webhooks and update metadata."""
import asyncio
import socket
from ipaddress import ip_address
from urllib.parse import urlparse

import httpcore
import httpx


def public_addresses(host, port=None):
    try:
        addresses = [ip_address(host)]
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError("hostname could not be resolved") from exc
        addresses = list(dict.fromkeys(ip_address(info[4][0]) for info in infos))
    if not addresses:
        raise ValueError("hostname did not resolve to any public address")
    for address in addresses:
        if not address.is_global or address.is_multicast:
            raise ValueError(f"URL points to a non-public address: {address}")
    return [str(address) for address in addresses]


def validate_public_https_url(url):
    parsed = urlparse(url)
    if parsed.scheme != "https":
        raise ValueError("URL scheme must use HTTPS")
    if parsed.username or parsed.password or not parsed.hostname:
        raise ValueError("URL requires a host without embedded credentials")
    public_addresses(parsed.hostname, parsed.port)


class _PublicBackend(httpcore.AnyIOBackend):
    async def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        try:
            async with asyncio.timeout(timeout):
                # Resolve again at connection time, then connect to a checked
                # literal IP. HTTPCore retains the original TLS SNI and Host.
                addresses = await asyncio.to_thread(public_addresses, host, port)
                last_error = None
                for address in addresses:
                    try:
                        return await super().connect_tcp(address, port, timeout, local_address, socket_options)
                    except (httpcore.ConnectError, httpcore.ConnectTimeout) as exc:
                        last_error = exc
                raise last_error
        except TimeoutError as exc:
            raise httpcore.ConnectTimeout("Public endpoint connection timed out") from exc


def public_http_transport():
    transport = httpx.AsyncHTTPTransport(trust_env=False)
    # HTTPX 0.28.1 has no public backend argument. Keep this single integration
    # point covered by the TLS/Host regression and the exact dependency lock.
    transport._pool._network_backend = _PublicBackend()
    return transport
