import base64
import json
from fastapi.testclient import TestClient
import pytest

from config import settings
from core import phrases as phrases_pkg, server
from core.phrases.gemini_live_adapter import synthesize_phrase_via_gemini_live, translate_phrase_via_gemini_live
from core.phrases.io_codec import export_phrases_csv, export_phrases_json, import_phrases_into_store, parse_phrases_import
from core.phrases.player import PhrasePlayer
from core.phrases.store import PhraseStore


def test_phrase_store_crud_filters_and_cascade(tmp_path):
    store = PhraseStore(tmp_path / "phrases.db")
    try:
        c1 = store.create_category("开场白")
        c2 = store.create_category("邀请")
        assert [c["name"] for c in store.list_categories()] == ["开场白", "邀请"]

        p1 = store.create_phrase({
            "category_id": c1["id"], "step_group": "第1步",
            "source_text": "你好，我是亨利", "target_text": "Bonjour, je suis Henry.",
            "target_lang": "fr", "favorite": True,
        })
        store.create_phrase({
            "category_id": c2["id"], "step_group": "第2步",
            "source_text": "请问方便吗", "target_text": "Est-ce que cela vous convient ?",
            "target_lang": "fr", "favorite": False,
        })

        assert len(store.list_phrases()) == 2
        assert len(store.list_phrases(category_id=c1["id"])) == 1
        assert len(store.list_phrases(favorite_only=True)) == 1
        assert [p["id"] for p in store.list_phrases(query="亨利")] == [p1["id"]]

        renamed = store.rename_category(c1["id"], "常用开场")
        assert renamed["name"] == "常用开场"
        assert renamed["phrase_count"] == 1

        updated = store.update_phrase(p1["id"], {"favorite": False, "target_text": "Bonjour, Henry."})
        assert updated["favorite"] is False
        assert updated["target_text"] == "Bonjour, Henry."

        assert store.delete_category(c2["id"]) is True
        assert store.batch_delete_phrases([p1["id"]]) == 1
    finally:
        store.close_all()


def test_phrase_codec_csv_json_roundtrip(tmp_path):
    store = PhraseStore(tmp_path / "phrases.db")
    try:
        csv_text = "\ufeff分类 (category),步骤分组 (step_group),中文提示 (source_text),外语译文 (target_text),目标语言 (target_lang),收藏 (favorite)\n开场,第1步,你好,Bonjour,法语,true\n告别,第2步,再见,Au revoir,fr,false\n"
        items = parse_phrases_import(csv_text)
        res = import_phrases_into_store(store, items, mode="merge")
        assert res["added"] == 2

        cats = store.list_categories()
        all_rows = store.list_phrases()
        assert {c["name"] for c in cats} == {"开场", "告别"}
        assert all_rows[0]["target_lang"] == "fr"
        assert all_rows[0]["favorite"] is True

        exported_csv = export_phrases_csv(all_rows)
        assert "你好" in exported_csv and "Bonjour" in exported_csv
        exported_json = export_phrases_json(cats, all_rows)
        assert len(json.loads(exported_json)["phrases"]) == 2
    finally:
        store.close_all()


@pytest.mark.asyncio
async def test_phrase_player_caches_audio_and_ducks_mic_only_for_send(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "live_speech_mode", "pipeline")
    monkeypatch.setattr(settings, "tts_engine", "edge")

    synth_calls = []
    played = []
    emitted = []

    class FakePlayback:
        def __init__(self, device_id=None, *, role="send", isolated_stream=False):
            self.device_id = device_id
            self.role = role
            self.isolated_stream = isolated_stream

        def check_device(self):
            pass

        def abort(self):
            pass

        async def play_async(self, audio):
            played.append((self.role, self.device_id, audio, player.is_playing_to_call()))
            return True

    async def fake_synthesize(text, *, language="en", engine=None):
        synth_calls.append((text, language, engine))
        return b"FAKE_WAV_BYTES", "audio/wav"

    from core import pipeline as pipeline_mod
    from core.phrases import player as player_mod

    player = PhrasePlayer()
    monkeypatch.setattr(player_mod, "AudioPlayback", FakePlayback)
    monkeypatch.setattr(player_mod.tts_manager, "synthesize", fake_synthesize)
    monkeypatch.setattr(pipeline_mod.translation_manager, "emit", lambda ev, data: emitted.append((ev, data)))
    monkeypatch.setattr(pipeline_mod.translation_manager, "send_pipeline", None)

    phrase = {"source_text": "你好", "target_text": "Bonjour", "target_lang": "fr"}
    res1 = await player.play_phrase(phrase, mode="preview")
    assert res1["cached"] is False
    assert played[-1] == ("preview", "system", b"FAKE_WAV_BYTES", False)

    # 2nd play in send mode hits cache, ducks mic (True), and logs subtitle on send stream.
    res2 = await player.play_phrase(phrase, mode="send")
    assert res2["cached"] is True
    assert len(synth_calls) == 1
    assert played[-1][0] == "send" and played[-1][3] is True
    assert player.is_playing_to_call() is False
    assert any(ev == "translation" and data["direction"] == "send" and data["text"] == "Bonjour" for ev, data in emitted)
    sent_tr = next(data for ev, data in emitted if ev == "translation" and data["direction"] == "send")
    assert any(
        ev == "speech_output" and data["direction"] == "send"
        and data["status"] == "played" and data["sentence_id"] == sent_tr["sentence_id"]
        for ev, data in emitted
    )


def test_phrases_http_router_end_to_end(monkeypatch, tmp_path):
    monkeypatch.setenv("TRANSCRIBEPRO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(server, "DAEMON_TOKEN", "secret")

    client = TestClient(server.app, headers={"X-TranscribePro-Token": "secret"})
    try:
        cat_resp = client.post("/api/phrases/categories", json={"name": "问候"})
        assert cat_resp.status_code == 200
        cat_id = cat_resp.json()["category"]["id"]

        create_resp = client.post("/api/phrases", json={
            "category_id": cat_id,
            "step_group": "Step 1",
            "source_text": "早上好",
            "target_text": "Bonjour",
            "target_lang": "fr",
        })
        assert create_resp.status_code == 200
        phrase_id = create_resp.json()["phrase"]["id"]

        list_resp = client.get("/api/phrases", params={"category_id": cat_id, "q": "早上"})
        assert list_resp.status_code == 200 and len(list_resp.json()["phrases"]) == 1

        export_resp = client.get("/api/phrases/export", params={"format": "csv"})
        assert export_resp.status_code == 200 and "Bonjour" in export_resp.text

        del_resp = client.delete(f"/api/phrases/{phrase_id}")
        assert del_resp.status_code == 200 and client.get("/api/phrases").json()["phrases"] == []
    finally:
        phrases_pkg.phrase_store.close_all()


@pytest.mark.asyncio
async def test_gemini_live_phrase_translate_and_verbatim_tts_adapter():
    sent_frames = []
    pcm_b64 = base64.b64encode(b"\x01\x00" * 480).decode("ascii")
    responses = [
        json.dumps({"setupComplete": {}}),
        json.dumps({"serverContent": {"outputTranscription": {"text": "Bonjour, comment"}}}),
        json.dumps({
            "serverContent": {
                "outputTranscription": {"text": " ça va ?"},
                "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": pcm_b64}}]},
                "turnComplete": True,
            }
        }),
    ]

    class FakeSocket:
        def __init__(self, frames):
            self._frames = iter(frames)

        async def send(self, raw):
            sent_frames.append(json.loads(raw))

        async def close(self):
            pass

        def __aiter__(self):
            return self

        async def __anext__(self):
            try:
                return next(self._frames)
            except StopIteration as exc:
                raise StopAsyncIteration from exc

    async def fake_connect(_api_key):
        return FakeSocket(responses)

    text, wav_bytes = await translate_phrase_via_gemini_live(
        "AIza-test", "你好，最近怎么样", "auto", "fr", voice_name="Kore", connect_fn=fake_connect
    )
    assert text == "Bonjour, comment ça va ?"
    assert wav_bytes[:4] == b"RIFF"
    assert sent_frames[0]["setup"]["model"] == "models/gemini-4-live"
    assert sent_frames[1]["clientContent"]["turns"][0]["parts"][0]["text"] == "你好，最近怎么样"

    sent_frames.clear()
    tts_wav = await synthesize_phrase_via_gemini_live(
        "AIza-test", "Bonjour", "fr", voice_name="Kore", connect_fn=fake_connect
    )
    assert tts_wav[:4] == b"RIFF"
    assert "Verbatim speech narrator" in sent_frames[0]["setup"]["systemInstruction"]["parts"][0]["text"]
    assert "READ ALOUD VERBATIM ONLY" in sent_frames[1]["clientContent"]["turns"][0]["parts"][0]["text"]

