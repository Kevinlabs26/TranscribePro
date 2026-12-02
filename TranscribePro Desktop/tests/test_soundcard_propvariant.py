import os
from types import SimpleNamespace

import pytest


@pytest.mark.skipif(os.name != "nt", reason="Windows COM allocation")
def test_propvariant_allocates_and_releases_full_windows_layout(monkeypatch):
    from core import audio_capture
    from soundcard import mediafoundation as mf

    if mf._ffi.sizeof("PROPVARIANT") >= 8 + 2 * mf._ffi.sizeof("void *"):
        pytest.skip("SoundCard already has the correct layout")
    calls = []
    buffers = []

    def allocate(size):
        calls.append(size)
        buffer = mf._ffi.new("char[]", size)
        buffers.append(buffer)
        return mf._ffi.cast("void *", buffer)

    monkeypatch.setattr(mf, "_ole32", SimpleNamespace(
        CoTaskMemAlloc=allocate,
        PropVariantClear=lambda ptr: calls.append("clear"),
        CoTaskMemFree=lambda ptr: calls.append("free"),
    ))
    variant = mf._PropVariant()
    size = 8 + 2 * mf._ffi.sizeof("void *")
    assert calls == [size]
    assert bytes(mf._ffi.buffer(variant.ptr, size)) == bytes(size)
    variant.__del__()
    variant.__del__()
    assert calls == [size, "clear", "free"]
