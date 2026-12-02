"""Regression test: AudioRecorder uses unique filenames, never overwriting."""
from __future__ import annotations

import sys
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
         "exception": staticmethod(lambda *a, **k: None)},
    )()
    return fake_log


@pytest.fixture
def recorder(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    sys.modules.setdefault("loguru", _stub_loguru())
    import core.recorder as rec_mod
    class _FakeSF:
        class SoundFile:
            def __init__(self, path, mode, **kw):
                open(path, "wb").close()
            def write(self, data): pass
            def close(self): pass
        @staticmethod
        def info(path):
            class _I:
                duration = 0.0
                samplerate = 16000
            return _I()
    monkeypatch.setattr(rec_mod, "sf", _FakeSF, raising=False)
    return rec_mod


def test_unique_path_returns_base_when_free(recorder, tmp_path):
    p = recorder._unique_path(tmp_path, "rec_20251201_120000_send", ".wav")
    assert p == tmp_path / "rec_20251201_120000_send.wav"


def test_unique_path_appends_counter_on_collision(recorder, tmp_path):
    (tmp_path / "rec_x.wav").write_bytes(b"")
    p = recorder._unique_path(tmp_path, "rec_x", ".wav")
    assert p == tmp_path / "rec_x__2.wav"


def test_unique_path_increments_counter(recorder, tmp_path):
    for n in (1, 2, 3):
        suffix = "" if n == 1 else f"__{n}"
        (tmp_path / f"rec_y{suffix}.wav").write_bytes(b"")
    p = recorder._unique_path(tmp_path, "rec_y", ".wav")
    assert p == tmp_path / "rec_y__4.wav"


def test_unique_path_falls_back_to_timestamp_on_saturation(recorder, tmp_path):
    for n in range(1, 1000):
        suffix = "" if n == 1 else f"__{n}"
        (tmp_path / f"rec_z{suffix}.wav").write_bytes(b"")
    p = recorder._unique_path(tmp_path, "rec_z", ".wav")
    assert not p.exists()
    assert p.stem.startswith("rec_z__")


def test_unique_path_picks_distinct_paths_under_collision(recorder, tmp_path):
    (tmp_path / "rec_same-id_send.wav").write_bytes(b"FIRST")
    p1 = recorder._unique_path(tmp_path, "rec_same-id_send", ".wav")
    assert p1 != tmp_path / "rec_same-id_send.wav"
    assert p1 == tmp_path / "rec_same-id_send__2.wav"
    p1.write_bytes(b"SECOND")
    p2 = recorder._unique_path(tmp_path, "rec_same-id_send", ".wav")
    assert p2 == tmp_path / "rec_same-id_send__3.wav"
    assert (tmp_path / "rec_same-id_send.wav").read_bytes() == b"FIRST"
    assert p1.read_bytes() == b"SECOND"
