"""Exercise the actual HTTP transport against DNS rebinding and TLS regressions."""
import socket
import ssl

import httpcore
import httpx
import pytest

from core import public_http


def answer(ip):
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 443))]


@pytest.mark.asyncio
async def test_rebinding_is_rejected_before_connect(monkeypatch):
    responses = iter([answer("8.8.8.8"), answer("127.0.0.1")])
    monkeypatch.setattr(public_http.socket, "getaddrinfo", lambda *a, **kw: next(responses))
    public_http.validate_public_https_url("https://rebinding.invalid/hook")

    async def forbidden(*args, **kwargs):
        pytest.fail("Private connection reached the network backend")

    monkeypatch.setattr(httpcore.AnyIOBackend, "connect_tcp", forbidden)
    async with httpx.AsyncClient(transport=public_http.public_http_transport(), trust_env=False) as client:
        with pytest.raises(ValueError, match="non-public address"):
            await client.post("https://rebinding.invalid/hook", json={"synthetic": True})


@pytest.mark.asyncio
async def test_public_connection_pins_ip_preserves_tls_hostname_and_ignores_proxy(monkeypatch):
    seen = {}
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    monkeypatch.setattr(public_http.socket, "getaddrinfo", lambda *a, **kw: answer("8.8.8.8"))

    class Stream(httpcore.AsyncMockStream):
        async def start_tls(self, ssl_context, server_hostname=None, timeout=None):
            assert ssl_context.verify_mode == ssl.CERT_REQUIRED and ssl_context.check_hostname
            seen["sni"] = server_hostname
            return self

        async def write(self, buffer, timeout=None):
            seen["request"] = seen.get("request", b"") + buffer

    async def connect(self, host, port, timeout=None, local_address=None, socket_options=None):
        assert host == "8.8.8.8" and port == 443
        seen["connected"] = True
        return Stream([b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK"])

    monkeypatch.setattr(httpcore.AnyIOBackend, "connect_tcp", connect)
    async with httpx.AsyncClient(transport=public_http.public_http_transport(), trust_env=False) as client:
        response = await client.get("https://public.invalid/status")
    assert response.text == "OK" and seen["connected"]
    assert seen["sni"] == "public.invalid"
    assert b"Host: public.invalid\r\n" in seen["request"]


@pytest.mark.parametrize("addresses", [[], answer("8.8.8.8") + answer("10.0.0.1")])
def test_empty_or_mixed_dns_answers_fail_closed(monkeypatch, addresses):
    monkeypatch.setattr(public_http.socket, "getaddrinfo", lambda *a, **kw: addresses)
    with pytest.raises(ValueError):
        public_http.validate_public_https_url("https://mixed.invalid/hook")
