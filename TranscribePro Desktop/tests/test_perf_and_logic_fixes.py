import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
import pytest

from core import server
from core.audio_capture import decode_aligned_stereo_pcm16
from core.gemini_live_client import GeminiLiveClient
from core.stats import StatsManager


def test_decode_aligned_stereo_pcm16_preserves_alignment_across_partial_reads():
    # Two stereo PCM16 frames = 8 bytes: left=1000, right=3000; left=-2000, right=-4000
    full_bytes = np.array([1000, 3000, -2000, -4000], dtype="<i2").tobytes()
    first_chunk = full_bytes[:6]  # Unaligned partial read (6 bytes -> 1 frame + 2 leftover bytes)

    samples_1, consumed_1 = decode_aligned_stereo_pcm16(first_chunk)
    assert consumed_1 == 4
    assert len(samples_1) == 1
    assert samples_1[0] == pytest.approx(2000 / 32768.0)

    # Next read rewinds only by consumed bytes, recovering the second frame intact.
    second_chunk = full_bytes[consumed_1:]
    samples_2, consumed_2 = decode_aligned_stereo_pcm16(second_chunk)
    assert consumed_2 == 4
    assert len(samples_2) == 1
    assert samples_2[0] == pytest.approx(-3000 / 32768.0)


def test_ws_toggle_live_captions_dispatches_without_unknown_command_error(monkeypatch):
    toggled = []

    class FakePipe:
        def __init__(self, tag):
            self.tag = tag
            self._session_id = ""

        async def set_live_captions(self, enabled: bool):
            toggled.append((self.tag, enabled))

        async def stop(self):
            pass

    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")
    monkeypatch.setattr(server, "mgr", server.ConnectionManager())
    monkeypatch.setattr(server.translation_manager, "receive_pipeline", FakePipe("receive"))
    monkeypatch.setattr(server.translation_manager, "send_pipeline", FakePipe("send"))

    client = TestClient(server.app)
    with client.websocket_connect("/ws/stream") as ws:
        ws.send_json({"type": "auth", "token": "secret"})
        # Drain initial status frames.
        assert ws.receive_json()["type"] == "status"
        assert ws.receive_json()["type"] == "status"
        ws.send_json({"command": "toggle_live_captions", "enabled": True})
        ws.send_json({"command": "__probe__"})
        reply = ws.receive_json()
        assert reply["type"] == "error"
        assert "Unknown command: __probe__" in reply["data"]["message"]
        ws.close()

    assert toggled == [("receive", True), ("send", True)]
    monkeypatch.setattr(server.translation_manager, "receive_pipeline", None)
    monkeypatch.setattr(server.translation_manager, "send_pipeline", None)


@pytest.mark.asyncio
async def test_gemini_live_go_away_tracks_reconnect_task_and_prevents_duplicate_socket():
    sockets = []

    class FakeSocket:
        def __init__(self):
            self.sent_frames = []
            self.incoming = asyncio.Queue()
            self.closed = False

        async def send(self, payload: str):
            self.sent_frames.append(json.loads(payload))

        async def close(self):
            self.closed = True
            await self.incoming.put(None)

        def push(self, item):
            self.incoming.put_nowait(json.dumps(item) if isinstance(item, dict) else item)

        def __aiter__(self):
            return self

        async def __anext__(self):
            item = await self.incoming.get()
            if item is None:
                raise StopAsyncIteration
            return item

    async def fake_connect(_api_key):
        sock = FakeSocket()
        sockets.append(sock)
        asyncio.get_running_loop().call_soon(sock.push, {"setupComplete": {}})
        return sock

    client = GeminiLiveClient(
        api_key="test-key",
        model="gemini-4-live",
        source_lang="en",
        target_lang="zh",
        connect_fn=fake_connect,
    )
    await client.start()
    assert len(sockets) == 1

    # Simulate goAway arriving right before socket closes; must only open 1 new socket, not 2.
    sockets[0].push({"goAway": {"timeLeft": "5s"}})
    await asyncio.sleep(0.05)
    assert len(sockets) == 2

    await client.send_pcm16(b"\x01\x02" * 40)
    await asyncio.sleep(0.02)
    assert any("realtimeInput" in frame for frame in sockets[1].sent_frames)

    await client.close()
    assert client._flush_task is None
    assert client._reconnect_task is None


def test_stats_manager_concurrent_save_is_thread_safe(tmp_path):
    manager = StatsManager(data_dir=tmp_path)

    def worker(n: int):
        for i in range(10):
            manager.record_translation(f"src-{n}-{i}", f"tgt-{n}-{i}")
            manager.save()

    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(worker, idx) for idx in range(4)]
        for fut in futures:
            fut.result()

    saved = json.loads((tmp_path / "stats.json").read_text(encoding="utf-8"))
    assert saved["total_asr_calls"] == 40
    assert saved["total_mt_calls"] == 40
