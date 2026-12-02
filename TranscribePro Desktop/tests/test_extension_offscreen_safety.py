"""Regression tests for offscreen.sendMessage and transcriptStore safety.

Two related classes of bugs that have shipped in the Live Extension:

1. offscreen/pumpQueue awaits chrome.runtime.sendMessage twice (on
   success for the chunk, and inside the catch block for the error).
   If either sendMessage rejects (background service worker gone, no
   receiver, port closed mid-stop), the rejection escapes the
   try/catch and the function never reaches
   `session.processing = false`. The next pumpQueue() call sees the
   stuck `processing = true` flag, returns immediately, and the queue
   is silently dropped on the floor.

2. transcriptStore.openTranscriptDb caches the dbPromise. If the open
   fails (quota exceeded, version mismatch, corrupted store) the
   promise rejects but stays cached. Every subsequent caller receives
   the same rejected promise forever, so the transcript archive is
   permanently dead even after a restart of the offending page.

The tests below assert on the structural fixes: the sendMessage call
sites in pumpQueue must each be wrapped in their own try/catch (so a
rejection cannot escape), and openTranscriptDb must clear its cache
on rejection so a future call can retry.
"""



from pathlib import Path
import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
LIVE_EXT = REPO_ROOT.parent / "TranscribePro Live Extension"

pytestmark = pytest.mark.skipif(
    not LIVE_EXT.exists(), reason="Live Extension is not included in the public tree"
)


def _read(relative):
    return (LIVE_EXT / relative).read_text(encoding="utf-8")


def test_pump_queue_chunks_in_local_try():
    body = _read("apps/extension/src/offscreen/index.ts")
    fn_idx = body.find("async function pumpQueue")
    assert fn_idx > 0, "pumpQueue not found"
    fn_end = body.find(chr(10) + chr(125) + chr(10), fn_idx)
    assert fn_end > fn_idx
    fn = body[fn_idx:fn_end]
    chunk_send_idx = fn.find("offscreen/chunk")
    assert chunk_send_idx > 0
    head = fn[max(0, chunk_send_idx - 400):chunk_send_idx]
    last_try = head.rfind("try {")
    assert last_try > 0, (
        "offscreen/chunk sendMessage is not inside a local try { ... } catch"
    )


def test_pump_queue_chunk_error_in_local_try():
    body = _read("apps/extension/src/offscreen/index.ts")
    fn_idx = body.find("async function pumpQueue")
    fn_end = body.find(chr(10) + chr(125) + chr(10), fn_idx)
    fn = body[fn_idx:fn_end]
    err_idx = fn.find("offscreen/chunk-error")
    assert err_idx > 0
    head = fn[max(0, err_idx - 400):err_idx]
    last_try = head.rfind("try {")
    assert last_try > 0, (
        "offscreen/chunk-error sendMessage is not inside a local try"
    )
    catch_idx = fn.find("} catch", last_try)
    assert catch_idx > 0
    next_close = fn.find("}", catch_idx + 1)
    catch_body = fn[catch_idx:next_close] if next_close > 0 else fn[catch_idx:]
    assert "throw" not in catch_body


def test_transcript_store_clears_cache_on_open_error():
    body = _read("apps/extension/src/background/transcriptStore.ts")
    fn_idx = body.find("function openTranscriptDb")
    assert fn_idx > 0
    fn_end = body.find(chr(10) + chr(125) + chr(10), fn_idx)
    fn = body[fn_idx:fn_end]
    err_idx = fn.find("onerror")
    assert err_idx > 0
    next_marker = fn.find("onsuccess", err_idx)
    if next_marker < 0: next_marker = len(fn)
    handler = fn[err_idx:next_marker]
    assert "dbPromise" in handler
    assert "= undefined" in handler


def test_transcript_store_cache_check_before_handler():
    body = _read("apps/extension/src/background/transcriptStore.ts")
    fn_idx = body.find("function openTranscriptDb")
    fn_end = body.find(chr(10) + chr(125) + chr(10), fn_idx)
    fn = body[fn_idx:fn_end]
    if_check = fn.find("if (dbPromise)")
    err_handler = fn.find("onerror")
    assert if_check > 0 and err_handler > if_check
    err_block = fn[err_handler:err_handler + 400]
    assert "= undefined" in err_block
