"""A headset's identical input/output names must not select its microphone."""
from contextlib import nullcontext
from types import SimpleNamespace


def test_system_capture_selects_output_endpoint_id(monkeypatch):
    import ctypes
    from core import audio_capture as ac

    monkeypatch.setattr(ctypes, "OleDLL", lambda _: SimpleNamespace(
        CoInitializeEx=lambda *_: 0, CoUninitialize=lambda: None,
    ))
    speaker = SimpleNamespace(name="USB Headset", id="output-endpoint")
    monkeypatch.setattr(ac.sc, "default_speaker", lambda: speaker)
    selected = []

    def get_microphone(device_id, include_loopback):
        selected.append((device_id, include_loopback))
        assert device_id == speaker.id, "Name lookup can select the headset microphone"
        return SimpleNamespace(recorder=lambda **_: nullcontext())

    monkeypatch.setattr(ac.sc, "get_microphone", get_microphone)
    capture = ac.SystemAudioCapture()
    capture._run()  # Initialize and close without recording audio.
    assert capture._error is None
    assert capture._ready.is_set()
    assert selected == [("output-endpoint", True)]
