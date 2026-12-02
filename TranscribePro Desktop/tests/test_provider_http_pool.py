from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from core.provider_http import provider_http_pool, provider_post


@pytest.mark.asyncio
async def test_provider_reuses_connections_without_sharing_cookies():
    requests = []

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            requests.append((self.client_address, self.headers.get("Authorization"), self.headers.get("Cookie")))
            self.send_response(200)
            self.send_header("Content-Length", "2")
            self.send_header("Set-Cookie", "session=profile-specific")
            self.end_headers()
            self.wfile.write(b"{}")

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            url = f"http://127.0.0.1:{server.server_port}"
            for i in range(6):
                await provider_post(f"{url}/vendor-{i % 2}", timeout=3, json={"text": "明天开会。"})
            assert len({address for address, _, _ in requests}) == 6
            requests.clear()
            async with provider_http_pool():
                for i in range(6):
                    response = await provider_post(
                        f"{url}/vendor-{i % 2}", timeout=3,
                        headers={"Authorization": f"Bearer profile-{i % 2}"},
                        json={"text": "明天开会。"},
                    )
                    assert response.status_code == 200
            assert len({address for address, _, _ in requests}) == 1
            assert [auth for _, auth, _ in requests] == ["Bearer profile-0", "Bearer profile-1"] * 3
            assert all(cookie is None for _, _, cookie in requests)
        finally:
            server.shutdown()
            worker.join(timeout=3)
