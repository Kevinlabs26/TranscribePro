import asyncio
from unittest.mock import AsyncMock, Mock

import httpx
import numpy as np
import pytest

from config import settings
from core import asr_engine, pipeline
from core.vad import SpeechSegment


@pytest.mark.parametrize(("text", "segments", "expected"), [
    ("优优独播剧场——YoYo Television Series Exclusive", None, ""),
    ("優優獨播劇場　ＹｏＹｏ Television Series Exclusive！", None, ""),
    ("YoYo Television Series Exclusive.", None, ""),
    ("请使用简体中文字幕。使用简体中文字幕。", None, ""),
    ("明天上午见。优优独播剧场——YoYo Television Series Exclusive", None, "明天上午见。"),
    ("我们去剧场。", [], "我们去剧场。"),
    ("我在优优独播剧场看过这部剧。", None, "我在优优独播剧场看过这部剧。"),
    ("我想请你使用简体中文字幕。", None, "我想请你使用简体中文字幕。"),
    ("是。", [{"text": "是。", "no_speech_prob": 0.9, "avg_logprob": -0.3}], "是。"),
    ("再见。", [{"text": "再见。", "no_speech_prob": 0.91, "avg_logprob": -1.2}], ""),
    ("再见。", [{"text": "再见。", "no_speech_prob": 0.20, "avg_logprob": -1.2}], "再见。"),
    ("再见。", [{"text": "再见。", "no_speech_prob": 0.95}], "再见。"),
    ("明天再见。", [{"text": "再见。", "no_speech_prob": 0.95, "avg_logprob": -1.2}], "明天再见。"),
    ("明天见。优优独播剧场。", [{"text": "明天见。"}, {"text": " 优优独播剧场。"}], "明天见。"),
    ("明天见。谢谢。", [
        {"text": "明天见。"},
        {"text": " 谢谢。", "no_speech_prob": 0.85, "avg_logprob": -1.5},
    ], "明天见。"),
])
def test_groq_transcript_filters_only_recognized_noise(text, segments, expected):
    assert asr_engine._groq_transcript(text, segments) == expected


@pytest.mark.asyncio
async def test_groq_silence_never_reaches_history_translation_or_playback(monkeypatch):
    normal = "其实我在用翻译软件跟你说话。"
    replies = iter([
        {"text": "优优独播剧场——YoYo Television Series Exclusive"},
        {"text": ""},
        {"text": "谢谢。", "segments": [{"text": "谢谢。", "no_speech_prob": 0.98, "avg_logprob": -1.5}]},
        {"text": normal, "segments": [{"text": normal, "no_speech_prob": 0.01, "avg_logprob": -0.1}]},
    ])
    requests = []

    class Client:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def post(self, url, *, data, **kwargs):
            requests.append((url, data))
            return httpx.Response(200, json=next(replies))

    monkeypatch.setattr(httpx, "AsyncClient", Client)
    monkeypatch.setattr(settings, "offline_mode", False)
    monkeypatch.setattr(settings, "asr_engine", "custom_openai")
    monkeypatch.setattr(settings, "asr_provider_profile", "groq")
    monkeypatch.setattr(settings, "provider_profiles", [{
        "id": "groq", "name": "Groq", "api_key": "test-key",
        "base_url": "https://api.groq.com/openai/v1", "asr_model": "whisper-large-v3-turbo",
    }])
    monkeypatch.setattr(settings, "tts_mute", False)
    monkeypatch.setattr(settings, "tts_volume", 100)

    emitted = Mock()
    add_history = Mock(return_value=4)
    translate = AsyncMock(return_value=("Je vous parle avec un logiciel de traduction.", "test"))
    monkeypatch.setattr(pipeline.translation_manager, "emit", emitted)
    monkeypatch.setattr(pipeline.history_manager, "add", add_history)
    monkeypatch.setattr(pipeline.history_manager, "update_translation", Mock(return_value=True))
    monkeypatch.setattr(pipeline.mt_manager, "translate", translate)
    monkeypatch.setattr(pipeline.stats_manager, "record_translation", Mock())
    sender = pipeline.AudioTranslationPipeline(pipeline.PipelineDirection.SEND, "zh", "fr")
    sender._speech_queue = asyncio.Queue()
    segment = SpeechSegment(np.zeros(16000, dtype=np.float32), 0.0, 1.0, 16000)

    for _ in range(3):
        await sender._process_segment_async(segment)
    assert sender._speech_queue.empty()
    add_history.assert_not_called()
    translate.assert_not_awaited()
    emitted.assert_not_called()

    await sender._process_segment_async(segment)
    assert all(url == "https://api.groq.com/openai/v1/audio/transcriptions" for url, _ in requests)
    assert all(data["response_format"] == "verbose_json" and data["language"] == "zh" for _, data in requests)
    assert add_history.call_args.kwargs["source_text"] == normal
    translate.assert_awaited_once_with(normal, "zh", "fr")
    sentence_id, translation, queued_at = sender._speech_queue.get_nowait()
    assert (sentence_id, translation) == (1, "Je vous parle avec un logiciel de traduction.")
    assert queued_at > 0


@pytest.mark.asyncio
async def test_cloud_asr_opt_in_only_sends_bounded_source_hints(monkeypatch):
    from core.glossary import glossary_manager

    monkeypatch.setattr(glossary_manager, "terms", [
        {"source": "cloudHint", "target": "privateTranslation"},
        {"source": "frenchHint", "target": "privateFrenchTranslation", "sourceLang": "fr"},
    ])
    requests = []

    async def post(_url, **kwargs):
        requests.append(kwargs["data"])
        return httpx.Response(200, json={"text": "bonjour", "language": "French"})

    monkeypatch.setattr(asr_engine, "provider_post", post)
    engine = asr_engine.ASRManager()
    audio = np.zeros(16000, dtype=np.float32)
    args = ("https://api.groq.com/openai/v1/audio/transcriptions", "key", "model", audio, 16000, "auto", "groq")
    monkeypatch.setattr(settings, "asr_cloud_glossary_hints", False)
    assert await engine._transcribe_compatible(*args) == ("bonjour", "fr", "groq")
    assert "prompt" not in requests[-1]
    monkeypatch.setattr(settings, "asr_cloud_glossary_hints", True)
    await engine._transcribe_compatible(*args)
    assert requests[-1]["prompt"] == "cloudHint"
    await engine._transcribe_compatible(*args[:-2], "fr", "groq")
    assert requests[-1]["prompt"] == "cloudHint, frenchHint"
