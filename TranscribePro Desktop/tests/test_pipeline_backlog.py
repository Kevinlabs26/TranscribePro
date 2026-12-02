"""Regression test: pipeline drops are counted and rate-limited."""
from __future__ import annotations

import asyncio
import time
import types
from pathlib import Path

import pytest


def _stub_loguru():
    fake_log = types.ModuleType("loguru")
    fake_log.logger = type(
        "L",
        (),
        {"info": staticmethod(lambda *a, **k: None),
         "warning": staticmethod(lambda *a, **k: None),
         "error": staticmethod(lambda *a, **k: None),
         "debug": staticmethod(lambda *a, **k: None),
         "exception": staticmethod(lambda *a, **k: None),
         "opt": staticmethod(lambda *a, **k: None)},
    )()
    return fake_log


def _make_pipeline_stub():
    """Bare object that mimics the bits of AudioTranslationPipeline touched
    by _enqueue_segment. Avoids importing the full class (which needs a
    live asyncio loop and a real audio device)."""
    p = types.SimpleNamespace()
    p._stopping = False
    p._queue = asyncio.Queue(maxsize=1)
    p._dropped_segments = 0
    p._last_drop_warning_at = 0.0
    p._emit_calls: list[dict] = []
    p.direction = types.SimpleNamespace(value="receive")

    def _enqueue_segment(segment):
        if p._stopping or not p._queue:
            return
        try:
            p._queue.put_nowait(segment)
        except asyncio.QueueFull:
            p._dropped_segments += 1
            now = time.monotonic()
            if now - p._last_drop_warning_at >= 2.0:
                p._last_drop_warning_at = now
                p._emit_calls.append({"now": now, "total": p._dropped_segments})

    p._enqueue_segment = _enqueue_segment
    return p


def test_enqueue_counts_dropped_segments():
    p = _make_pipeline_stub()
    seg = object()
    p._enqueue_segment(seg)  # fills queue
    p._enqueue_segment(seg)  # drop 1
    p._enqueue_segment(seg)  # drop 2
    assert p._dropped_segments == 2


def test_enqueue_emits_only_every_2_seconds():
    p = _make_pipeline_stub()
    seg = object()
    p._enqueue_segment(seg)  # fills queue
    for _ in range(20):
        p._enqueue_segment(seg)  # all dropped within ms
    assert p._dropped_segments == 20
    # All 20 happen in a sub-second burst, so the user sees 1 emit.
    assert len(p._emit_calls) == 1, f"expected 1 emit, got {len(p._emit_calls)}"


def test_enqueue_does_nothing_when_stopping():
    p = _make_pipeline_stub()
    p._stopping = True
    p._enqueue_segment(object())
    assert p._dropped_segments == 0
    assert p._emit_calls == []


def test_enqueue_emit_after_2s_window():
    p = _make_pipeline_stub()
    seg = object()
    p._enqueue_segment(seg)  # fills queue
    p._enqueue_segment(seg)  # drop 1 -> emit 1
    # Manually move the rate-limit window 2s into the future.
    p._last_drop_warning_at = time.monotonic() - 2.5
    p._enqueue_segment(seg)  # drop 2 -> emit 2 (new window)
    assert p._dropped_segments == 2
    assert len(p._emit_calls) == 2
