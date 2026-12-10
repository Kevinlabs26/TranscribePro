from fastapi.testclient import TestClient
import pytest

from config import settings
from core import phrases as phrases_pkg, server
from core.phrases.player import PhrasePlayer


@pytest.mark.asyncio
async def test_phrase_translate_router_and_player_use_gemini_live_mode(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(settings, "gemini_live_voice", "Charon")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [
        {"id": "g1", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-test"},
    ])
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    from core.phrases import player as player_mod, router as router_mod

    async def forbid_mt(*_args, **_kwargs):
        raise AssertionError("OpenAI MT engine should not be called in gemini_live mode")

    async def fake_live_translate(api_key, source_text, source_lang, target_lang, *, voice_name="", connect_fn=None):
        assert api_key == "AIza-test" and voice_name == "Charon"
        return "Bonjour, comment allez-vous ?", b"RIFF_WARM_WAV"

    async def fake_live_tts(api_key, text, target_lang, *, voice_name="", connect_fn=None):
        assert api_key == "AIza-test" and voice_name == "Charon"
        return b"RIFF_SYNTH_WAV"

    class FakePlayback:
        def __init__(self, device_id=None, *, role="send", isolated_stream=False):
            self.device_id = device_id
            self.role = role
            self.isolated_stream = isolated_stream

        def check_device(self):
            pass

        def abort(self):
            pass

        async def play_async(self, _audio):
            return True

    from core import mt_engine

    monkeypatch.setattr(mt_engine.mt_manager, "translate", forbid_mt)
    monkeypatch.setattr(router_mod, "translate_phrase_via_gemini_live", fake_live_translate)
    monkeypatch.setattr(player_mod, "synthesize_phrase_via_gemini_live", fake_live_tts)
    monkeypatch.setattr(player_mod, "AudioPlayback", FakePlayback)

    local_player = PhrasePlayer()
    monkeypatch.setattr(router_mod, "phrase_player", local_player)

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    resp = client.post("/api/phrases/translate", json={"source_text": "你好最近怎么样", "target_lang": "fr"})
    assert resp.status_code == 200
    assert resp.json() == {"translated_text": "Bonjour, comment allez-vous ?", "provider": "gemini_live"}

    play_warm = await local_player.play_phrase(
        {"source_text": "你好最近怎么样", "target_text": "Bonjour, comment allez-vous ?", "target_lang": "fr"},
        mode="preview",
    )
    assert play_warm["cached"] is True

    play_miss = await local_player.play_phrase(
        {"source_text": "再见", "target_text": "Au revoir", "target_lang": "fr"},
        mode="preview",
    )
    assert play_miss["cached"] is False


def test_preview_playback_is_not_muted_when_receive_tts_disabled(monkeypatch):
    from core.audio_capture import AudioPlayback

    monkeypatch.setattr(settings, "receive_tts_enabled", False)
    monkeypatch.setattr(settings, "tts_mute", True)
    monkeypatch.setattr(settings, "receive_tts_volume", 100)
    monkeypatch.setattr(settings, "tts_volume", 100)

    preview = AudioPlayback("system", role="preview")
    receive = AudioPlayback("system", role="receive")
    assert preview.is_muted() is False
    assert receive.is_muted() is True
    assert preview.volume_percent() == 100


def test_phrases_drag_drop_move_and_reorder_endpoints(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    try:
        c1 = client.post("/api/phrases/categories", json={"name": "A"}).json()["category"]["id"]
        c2 = client.post("/api/phrases/categories", json={"name": "B"}).json()["category"]["id"]
        p1 = client.post("/api/phrases", json={"category_id": c1, "source_text": "一", "target_text": "Un"}).json()["phrase"]["id"]
        p2 = client.post("/api/phrases", json={"category_id": c1, "source_text": "二", "target_text": "Deux"}).json()["phrase"]["id"]

        assert client.post("/api/phrases/categories/reorder", json={"ids": [c2, c1]}).json()["updated"] == 2
        assert [c["id"] for c in client.get("/api/phrases/categories").json()["categories"]] == [c2, c1]

        assert client.post("/api/phrases/reorder", json={"ids": [p2, p1]}).json()["updated"] == 2
        assert [p["id"] for p in client.get("/api/phrases").json()["phrases"]] == [p2, p1]

        assert client.put(f"/api/phrases/{p1}", json={"category_id": c2}).json()["phrase"]["category_id"] == c2
        counts = {c["id"]: c["phrase_count"] for c in client.get("/api/phrases/categories").json()["categories"]}
        assert counts == {c1: 1, c2: 1}
    finally:
        phrases_pkg.phrase_store.close_all()


@pytest.mark.asyncio
async def test_interrupt_speech_does_not_lock_future_turns(monkeypatch):
    from core.gemini_live_pipeline import GeminiLivePipeline
    from core.pipeline import PipelineDirection

    played_turns = []

    class FakeRelayPlayback:
        def __init__(self):
            self.aborted = False
            self.on_started = None

        def is_muted(self):
            return False

        def abort(self):
            self.aborted = True

        def reset_abort(self):
            self.aborted = False

        async def play_pcm_async(self, frames, _rate):
            async for chunk in frames:
                played_turns.append(chunk)
            return True

    pipe = GeminiLivePipeline(PipelineDirection.SEND)
    pipe.playback = FakeRelayPlayback()
    from core.gemini_live_playback import GeminiLivePlaybackRelay
    pipe._relay = GeminiLivePlaybackRelay(pipe.playback, direction="send")

    await pipe.interrupt_speech()
    assert pipe._relay.speech_cancelled is False
    pipe._relay.enqueue_audio(b"\x10\x00" * 160, "turn-after", 1)
    pipe._relay.finish_turn("turn-after")
    await pipe.cancel_speech()
    assert pipe._relay.speech_cancelled is True


@pytest.mark.asyncio
async def test_phrase_force_refresh_and_verbatim_boundary(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "live_speech_mode", "gemini_live")
    monkeypatch.setattr(settings, "gemini_live_voice", "Aoede")
    monkeypatch.setattr(settings, "gemini_live_provider_profile", "g1")
    monkeypatch.setattr(settings, "provider_profiles", [
        {"id": "g1", "name": "Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai", "api_key": "AIza-test"},
    ])
    from core.phrases import player as player_mod

    synth_calls = []

    async def fake_synth(api_key, text, target_lang, *, voice_name="", connect_fn=None):
        synth_calls.append(text)
        return f"WAV_{len(synth_calls)}".encode("utf-8")

    class FakePlayback:
        def __init__(self, device_id=None, *, role="send", isolated_stream=False):
            self.played = []
            self.isolated_stream = isolated_stream

        def check_device(self): pass
        def abort(self): pass

        async def play_async(self, audio):
            self.played.append(audio)
            return True

    monkeypatch.setattr(player_mod, "synthesize_phrase_via_gemini_live", fake_synth)
    monkeypatch.setattr(player_mod, "AudioPlayback", FakePlayback)

    player = PhrasePlayer()
    phrase = {"source_text": "你好吗", "target_text": "Comment allez-vous ?", "target_lang": "fr"}
    assert (await player.play_phrase(phrase, mode="send"))["cached"] is False
    assert (await player.play_phrase(phrase, mode="send"))["cached"] is True
    refreshed = await player.play_phrase(phrase, mode="preview", force_refresh=True)
    assert refreshed["cached"] is False and len(synth_calls) == 2

