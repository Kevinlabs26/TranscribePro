import pytest
from fastapi.testclient import TestClient

from core import server
from core.mt_engine import mt_manager


@pytest.mark.parametrize(("reply", "expected"), [
    ('```json\n{"summary":["询问是否能听到对方说话。","关心对方今天的情况。"]}\n```',
     "- 询问是否能听到对方说话。\n- 关心对方今天的情况。"),
    ('{"key_points":[{"text":"明天见。"}]}', "- 明天见。"),
    ('["周四碰面。"]', "- 周四碰面。"),
    ('```markdown\n## 要点\n- 周四开会。\n```', "## 要点\n- 周四开会。"),
    ("周四开会。", "周四开会。"),
    ('```json\n{"summary": [\n```', None),
    ('{"summary":[]}', None),
])
def test_selected_subtitles_return_markdown_for_display_and_copy(monkeypatch, reply, expected):
    async def complete(prompt, transcript, **_kwargs):
        assert transcript == "选中的字幕"
        assert "Markdown bullet points" in prompt
        assert "without JSON or code fences" in prompt
        assert "Keep JSON field names" not in prompt
        return reply, "mock"

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test-token")
    monkeypatch.setattr(mt_manager, "_complete_text_provider", complete)
    with TestClient(server.app) as client:
        response = client.post(
            "/api/subtitles/summarize-selection",
            headers={"X-TranscribePro-Token": "test-token"},
            json={"text": "  选中的字幕  "},
        )
    if expected is None:
        assert response.status_code == 503
        assert "readable summary" in response.json()["error"]
        assert reply not in response.json()["error"]
    else:
        assert response.status_code == 200
        assert response.json() == {"summary": expected}
