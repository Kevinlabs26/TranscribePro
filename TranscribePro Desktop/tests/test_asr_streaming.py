'''Tests for the streaming partial-captions tap.'''
import sys
import types

import pytest

from core import model_fetch
from core.asr_streaming import PartialThrottle, StreamingASR


BUNDLE = "sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20"


def test_throttle_dedupes_and_paces():
    t = PartialThrottle(min_interval=0.5)
    assert t.allow("hello", now=0.0) is True
    assert t.allow("hello", now=0.1) is False      # identical text
    assert t.allow("hello world", now=0.2) is False  # too soon
    assert t.allow("hello world", now=0.6) is True   # interval passed
    t.reset()
    assert t.allow("hello", now=0.7) is True         # reset re-allows
    assert t.allow("", now=9.9) is False             # empty never emits


def test_unavailable_when_model_cannot_be_fetched(fake_sherpa, monkeypatch):
    # Use the fake sherpa module so the REAL onnxruntime DLL is never loaded
    # (its teardown can hard-crash the interpreter and swallow test output).
    def boom(*a, **k):
        raise RuntimeError("no network in CI")

    monkeypatch.setattr(model_fetch, "ensure_archive", boom)
    s = StreamingASR()
    # The recognizer is lazy-loaded on first feed, so before any chunk is
    # delivered both `available` and `last_error` are still in their
    # pre-load state. Drive a feed to trigger the load.
    assert s.feed(b"\x00" * 64) == ""  # never raises
    assert s.available is False
    assert "no network in CI" in s.last_error
    s.finalize_segment()               # no-op on unavailable backend
    s.close()


class FakeStream:
    def __init__(self, shared):
        self.shared = shared

    def accept_waveform(self, sample_rate, chunk):
        # Each accepted chunk becomes one pending frame for the recognizer.
        self.shared["pending"] += 1


class FakeRecognizer:
    def __init__(self, cfg, shared):
        self.cfg = cfg
        self.shared = shared
        self.decodes = 0
        self.resets = 0

    def create_stream(self):
        return FakeStream(self.shared)

    def is_ready(self, stream):
        return self.shared["pending"] > 0

    def decode_stream(self, stream):
        self.decodes += 1
        self.shared["pending"] -= 1

    def get_result(self, stream):
        return "draft %d" % self.decodes

    def is_endpoint(self, stream):
        return False

    def reset(self, stream):
        self.resets += 1
        self.decodes = 0


@pytest.fixture()
def fake_sherpa(monkeypatch, tmp_path):
    # bundle layout as shipped by k2-fsa
    base = tmp_path / BUNDLE
    base.mkdir(parents=True)
    (base / "tokens.txt").write_text("a 1\n", encoding="utf-8")
    for stem in ("encoder-epoch-99-avg-1", "decoder-epoch-99-avg-1",
                 "joiner-epoch-99-avg-1"):
        (base / (stem + ".int8.onnx")).write_bytes(b"x" * 16)

    monkeypatch.setattr(
        model_fetch, "ensure_archive", lambda *a, **k: tmp_path
    )

    captured = {}

    module = types.ModuleType('sherpa_onnx')
    shared = {'pending': 0}
    captured['shared'] = shared
    def from_transducer(**kwargs):
        captured['config'] = kwargs
        captured['recognizer'] = FakeRecognizer(kwargs, shared)
        return captured['recognizer']
    module.OnlineRecognizer = types.SimpleNamespace(from_transducer=from_transducer)

    from core import asr_streaming

    monkeypatch.setattr(asr_streaming.StreamingASR, "_load_sherpa_module",
                        staticmethod(lambda: module))
    yield captured


def test_feed_bridges_to_recognizer_and_finalizes(fake_sherpa):
    s = StreamingASR()
    # The recognizer is lazy-loaded; trigger the load via the public
    # ``_ensure_loaded`` method so we don't conflate load with feed.
    assert s._ensure_loaded() is True
    assert s.available is True, s.last_error
    rec = fake_sherpa["recognizer"]

    out1 = s.feed([0.01] * 480)
    assert out1 == "draft 1"
    assert fake_sherpa["config"]["encoder"].endswith("encoder-epoch-99-avg-1.int8.onnx")

    out2 = s.feed([0.02] * 480)
    assert out2 == "draft 2"

    s.finalize_segment()
    assert rec.resets == 1
    assert s.feed([0.03] * 480) == "draft 1"  # counter restarted after reset
