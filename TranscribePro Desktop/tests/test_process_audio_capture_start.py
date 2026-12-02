"""Regression test: ProcessAudioCapture.start() guards against double-start."""
from __future__ import annotations

import sys
import threading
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
         "exception": staticmethod(lambda *a, **k: None)},
    )()
    return fake_log


class _FakePopen:
    instances: list = []

    def __init__(self, *args, **kwargs):
        self.args = args
        self.kwargs = kwargs
        self.returncode = None
        self._alive = True
        type(self).instances.append(self)

    def poll(self):
        return None if self._alive else 0

    def terminate(self):
        self._alive = False

    def kill(self):
        self._alive = False


@pytest.fixture
def fake_capture(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    sys.modules.setdefault("loguru", _stub_loguru())
    import core.audio_capture as ac
    # Keep the dummy helper inside the test directory, never truncate the shipped EXE.
    monkeypatch.setattr(ac, "__file__", str(tmp_path / "core" / "audio_capture.py"))
    helper = ac.os.path.join(
        ac.os.path.dirname(ac.os.path.dirname(ac.__file__)),
        "native", "bin", "ApplicationLoopback.exe",
    )
    Path(helper).parent.mkdir(parents=True, exist_ok=True)
    Path(helper).write_bytes(b"")
    _FakePopen.instances = []
    monkeypatch.setattr(ac.subprocess, "Popen", _FakePopen)
    yield ac, _FakePopen


def test_start_spawns_exactly_one_subprocess(fake_capture):
    ac, fake = fake_capture
    cap = ac.ProcessAudioCapture(process_id=1, sample_rate=16000)
    try:
        cap.start()
        for _ in range(200):
            if cap._process is not None:
                break
            time.sleep(0.01)
        assert len(fake.instances) == 1, (
            f"expected 1 subprocess after start, got {len(fake.instances)}"
        )
    finally:
        cap.stop()


def test_double_start_does_not_leak_subprocess(fake_capture):
    ac, fake = fake_capture
    cap = ac.ProcessAudioCapture(process_id=1, sample_rate=16000)
    try:
        cap.start()
        for _ in range(200):
            if cap._process is not None:
                break
            time.sleep(0.01)
        assert len(fake.instances) == 1

        cap.start()
        for _ in range(200):
            if len(fake.instances) >= 2:
                break
            time.sleep(0.01)
        assert len(fake.instances) == 2, (
            f"expected 2 subprocesses total, got {len(fake.instances)}"
        )
    finally:
        cap.stop()


def test_capture_waits_for_helper_to_release_wav(fake_capture, monkeypatch):
    ac, _ = fake_capture
    state = {}
    original_unlink = ac.os.unlink
    class Helper(_FakePopen):
        def __init__(self, args, **kwargs):
            super().__init__(args, **kwargs)
            state['wav'] = args[-1]
            Path(state['wav']).write_bytes(b'locked WAV')
        def wait(self, timeout):
            assert timeout > 0
            state['released'] = True
            self._alive = False
            return 0
    def unlink(path, *args, **kwargs):
        if path == state.get('wav'):
            assert state.get('released'), 'WAV removed before helper exited'
        return original_unlink(path, *args, **kwargs)
    monkeypatch.setattr(ac.subprocess, 'Popen', Helper)
    monkeypatch.setattr(ac.os, 'unlink', unlink)
    cap = ac.ProcessAudioCapture(process_id=1, sample_rate=16000)
    cap._run()
    assert state.get('released')
    assert not Path(state['wav']).exists()
