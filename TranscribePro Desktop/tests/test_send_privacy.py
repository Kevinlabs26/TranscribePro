"""Privacy guard: what this computer sends to the AI (and the other party)."""
import asyncio

import numpy as np
import pytest

from core.send_privacy import GuardLimits, SendPrivacyGuard, source_kind


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def make_guard(**limits):
    clock = Clock()
    guard = SendPrivacyGuard(clock=clock, limits=GuardLimits(**limits) if limits else None)
    notes = []
    guard.set_notifier(notes.append)
    return guard, clock, notes


def run_for(guard, clock, seconds, step=1.0):
    """Advance time tick by tick; returns 'prompt' when a countdown starts, 'stop' when it runs out."""
    elapsed = 0.0
    while elapsed < seconds:
        clock.t += step
        elapsed += step
        had_prompt = guard.prompt_reason is not None
        result = guard.tick()
        if result:
            return f"stop:{result[1]}"
        if guard.prompt_reason is not None and not had_prompt:
            return "prompt"
    return None


def both_on(guard):
    guard.started("send", "mic:default")
    guard.started("receive", None, "ms-teams")


def test_source_kind():
    assert source_kind("app:1234") == "app"
    assert source_kind("mic:default") == "mic"
    assert source_kind(None) == "mic"


@pytest.mark.parametrize("which", ["send", "receive", "both"])
def test_asks_after_five_minutes_whatever_is_on(which):
    guard, clock, notes = make_guard()
    if which == "both":
        both_on(guard)
    else:
        guard.started(which, "mic:default")
    assert run_for(guard, clock, 299) is None
    assert run_for(guard, clock, 1) == "prompt"
    state = notes[-1]
    assert state["prompt_reason"] == "check_in" and state["prompt_seconds"] == 60


def test_audio_keeps_flowing_during_the_countdown():
    guard, clock, _ = make_guard()
    both_on(guard)
    run_for(guard, clock, 300)
    assert guard.prompt_reason == "check_in"
    assert not guard.should_block("send") and not guard.should_block("receive")


def test_unanswered_countdown_stops_everything():
    guard, clock, _ = make_guard()
    both_on(guard)
    assert run_for(guard, clock, 300) == "prompt"
    assert run_for(guard, clock, 59) is None
    assert run_for(guard, clock, 1) == "stop:check_in"
    assert guard.stopped_reason == "check_in" and guard.prompt_reason is None


def test_answering_restarts_five_minutes():
    guard, clock, _ = make_guard()
    both_on(guard)
    run_for(guard, clock, 330)
    assert guard.confirm_presence()
    assert not guard.confirm_presence()                  # nothing left to answer
    assert run_for(guard, clock, 299) is None
    assert run_for(guard, clock, 1) == "prompt"


@pytest.mark.parametrize("action", ["pause", "resume", "start_other"])
def test_any_user_action_restarts_the_timer(action):
    guard, clock, _ = make_guard()
    guard.started("send", "mic:default")
    if action == "resume":
        guard.pause("locked")
    run_for(guard, clock, 200)
    if action == "pause":
        guard.pause("manual", "send")
        guard.started("receive", None, "")              # still something live
    elif action == "resume":
        assert guard.resume()
    else:
        guard.started("receive", None, "chrome")
    assert run_for(guard, clock, 299) is None
    assert run_for(guard, clock, 1) == "prompt"


def test_manual_pause_answers_the_check():
    guard, clock, _ = make_guard()
    both_on(guard)
    run_for(guard, clock, 300)
    assert guard.pause("manual", "send")
    assert guard.prompt_reason is None


def test_nothing_is_asked_while_everything_is_paused():
    guard, clock, _ = make_guard()
    both_on(guard)
    guard.pause("manual")
    assert run_for(guard, clock, 3600) is None
    assert guard.resume()
    assert run_for(guard, clock, 299) is None
    assert run_for(guard, clock, 1) == "prompt"


def test_lock_during_countdown_pauses_and_cancels_it():
    guard, clock, _ = make_guard()
    both_on(guard)
    run_for(guard, clock, 300)
    assert guard.pause("locked")
    assert guard.prompt_reason is None
    assert run_for(guard, clock, 120) is None and guard.any_active


def test_box_turned_off_asks_nothing_and_cancels_a_running_check():
    guard, clock, notes = make_guard()
    both_on(guard)
    clock.t += 300
    guard.tick()
    assert guard.prompt_reason == "check_in"
    assert guard.tick(check_in=False) is None
    assert guard.prompt_reason is None and notes[-1]["prompt_reason"] is None
    for _ in range(3600):
        clock.t += 1
        assert guard.tick(check_in=False) is None
    assert guard.any_active and guard.prompt_reason is None
    # turned back on: a full 5 minutes before the next question
    clock.t += 299
    guard.tick()
    assert guard.prompt_reason is None
    clock.t += 1
    guard.tick()
    assert guard.prompt_reason == "check_in"


def test_settings_defaults():
    from config import Settings

    s = Settings()
    assert s.privacy_box_enabled is True
    assert s.background_recording_indicator is False


def test_lock_pauses_both_directions():
    guard, clock, notes = make_guard()
    both_on(guard)
    assert guard.pause("locked")
    assert guard.should_block("send") and guard.should_block("receive")
    assert notes[-1]["send"]["pause_reason"] == "locked"
    assert not guard.pause("locked")                      # nothing more to pause


def test_pause_and_resume_one_direction():
    guard, clock, _ = make_guard()
    both_on(guard)
    assert guard.pause("manual", "receive")
    assert guard.should_block("receive") and not guard.should_block("send")
    assert guard.resume("receive")
    assert not guard.should_block("receive")


def test_unknown_reason_is_manual():
    guard, _, _ = make_guard()
    guard.started("send")
    guard.pause("idle")
    assert guard.reason == "manual"


def test_hotkey_toggle():
    guard, clock, _ = make_guard()
    both_on(guard)
    run_for(guard, clock, 300)
    assert guard.toggle() and guard.prompt_reason is None   # answers the check
    assert guard.toggle() and guard.should_block("send") and guard.should_block("receive")
    assert guard.toggle() and not guard.should_block("send")


def test_stop_clears_state_and_new_start_is_live():
    guard, clock, _ = make_guard()
    guard.started("send", "app:7", "chrome")
    guard.pause("locked")
    guard.stopped("send")
    assert not guard.any_active and not guard.should_block("send")
    assert run_for(guard, clock, 1000) is None
    guard.started("send", "mic:default")
    assert not guard.paused and guard.dirs["send"].kind == "mic"


def test_state_describes_both_directions():
    guard, _, _ = make_guard()
    guard.started("send", "app:7", "WhatsApp")
    guard.started("receive", None, "")
    state = guard.state()
    assert state["send"] == {"active": True, "paused": False, "pause_reason": None,
                             "source_kind": "app", "source_label": "WhatsApp"}
    assert state["receive"]["source_kind"] == "system"
    assert state["prompt_reason"] is None and state["prompt_seconds"] is None


# -- wiring -------------------------------------------------------------------

@pytest.fixture
def guard(monkeypatch):
    import core.send_privacy as mod

    g = SendPrivacyGuard()
    monkeypatch.setattr(mod, "send_privacy_guard", g)
    return g


def test_paused_send_is_silenced_for_every_source(guard):
    from core.audio_capture import ProcessAudioCapture
    from core.echo_guard import should_duck_pipeline_capture

    app_capture = object.__new__(ProcessAudioCapture)
    assert should_duck_pipeline_capture("send", app_capture, None) is False
    guard.send_started("app:1")
    guard.pause("manual")
    assert should_duck_pipeline_capture("send", app_capture, None) is True
    assert should_duck_pipeline_capture("send", None, None) is True
    guard.resume()
    assert should_duck_pipeline_capture("send", app_capture, None) is False


def test_manager_pause_interrupts_playing_translation(guard):
    from core.pipeline import TranslationManager

    class Pipe:
        text_only = False
        interrupted = 0

        async def interrupt_speech(self):
            self.interrupted += 1

    manager = TranslationManager()
    manager.send_pipeline = Pipe()
    guard.send_started("mic:default")
    assert asyncio.run(manager.pause_send("manual"))
    assert manager.send_pipeline.interrupted == 1
    assert not asyncio.run(manager.pause_send("manual"))     # already paused
    assert manager.resume_send() and not guard.paused


def test_gemini_pipeline_sends_silence_while_paused(guard):
    from core.gemini_live_pipeline import GeminiLivePipeline
    from core.pipeline import PipelineDirection

    pipe = object.__new__(GeminiLivePipeline)
    pipe.direction = PipelineDirection.SEND
    pipe.capture = pipe.playback = None
    pipe._stopping = False
    pipe._strict_send = None
    sent = []

    class Loop:
        def call_soon_threadsafe(self, fn, *args):
            sent.append(args[0])

    from core.gemini_live_capture import GeminiNoiseGate
    pipe._loop = Loop()
    pipe._noise_gate = GeminiNoiseGate(enabled=False)
    pipe._pcm_accumulator = np.zeros(0, dtype=np.float32)
    speech = (0.3 * np.sin(np.arange(16000) / 5)).astype(np.float32)
    guard.send_started("mic:default")
    guard.pause("locked")
    pipe._on_capture_chunk(speech)
    assert sent and all(frame == bytes(len(frame)) for frame in sent)


def test_privacy_api_and_status(guard, monkeypatch):
    from fastapi.testclient import TestClient
    import core.server as server

    class Pipe:
        text_only = False
        _stopping = False
        device_id = "mic:default"
        playback = None

        async def interrupt_speech(self):
            pass

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test")
    monkeypatch.setattr(server.translation_manager, "send_pipeline", Pipe())
    guard.send_started("mic:default")
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "test"})
    assert client.post("/api/send/privacy", json={"action": "bogus"}).status_code == 400
    body = client.post("/api/send/privacy", json={"action": "pause", "reason": "locked"}).json()
    assert body["changed"] and body["paused"] and body["pause_reason"] == "locked"
    status = server.pipeline_status("send")
    assert status["send"]["paused"] is True
    assert status["paused"] and status["pause_reason"] == "locked" and status["source_kind"] == "mic"
    body = client.post("/api/send/privacy", json={"action": "toggle"}).json()
    assert body["changed"] and not body["paused"]


def test_paused_receive_is_silenced(guard):
    from core.echo_guard import should_duck_pipeline_capture

    guard.started("receive", None, "chrome")
    assert should_duck_pipeline_capture("receive", None, None) is False
    guard.pause("manual", "receive")
    assert should_duck_pipeline_capture("receive", None, None) is True


def test_manager_stops_both_when_presence_check_runs_out(guard):
    from core.pipeline import TranslationManager

    class Pipe:
        text_only = False
        stopped = False

        async def stop(self):
            self.stopped = True

    clock = Clock()
    guard._clock = clock
    manager = TranslationManager()
    events = []
    manager.set_event_sink(lambda t, d: events.append((t, d)))
    manager.send_pipeline = send = Pipe()
    manager.receive_pipeline = recv = Pipe()
    guard.started("send", "mic:default")
    guard.started("receive", None, "")
    clock.t += 300
    asyncio.run(manager.privacy_tick())          # starts the countdown
    assert send.stopped is False and guard.prompt_reason == "check_in"
    clock.t += 60
    asyncio.run(manager.privacy_tick())
    assert send.stopped and manager.send_pipeline is None
    assert recv.stopped and manager.receive_pipeline is None and not guard.any_active
    assert [d for t, d in events if t == "send_privacy"][-1]["stopped_reason"] == "check_in"


def test_privacy_api_directions_and_presence(guard, monkeypatch):
    from fastapi.testclient import TestClient
    import core.server as server

    class Pipe:
        text_only = False

        async def interrupt_speech(self):
            pass

        async def stop(self):
            pass

    monkeypatch.setattr(server, "DAEMON_TOKEN", "test")
    monkeypatch.setattr(server.translation_manager, "send_pipeline", Pipe())
    monkeypatch.setattr(server.translation_manager, "receive_pipeline", Pipe())
    client = TestClient(server.app, headers={"X-TranscribePro-Token": "test"})
    guard.started("send", "mic:default")
    guard.started("receive", None, "chrome")
    body = client.post("/api/send/privacy", json={"action": "pause", "direction": "receive"}).json()
    assert body["receive"]["paused"] and not body["send"]["paused"]
    assert server.pipeline_status("receive")["paused"] is True
    assert client.post("/api/send/privacy", json={"action": "input_idle", "seconds": 360}).status_code == 400
    guard._start_prompt("check_in")
    assert server.pipeline_status("receive")["prompt_reason"] == "check_in"
    body = client.post("/api/send/privacy", json={"action": "toggle"}).json()   # hotkey = "I'm here"
    assert body["changed"] and body["prompt_reason"] is None
    body = client.post("/api/send/privacy", json={"action": "stop_all"}).json()
    assert not body["send"]["active"] and not body["receive"]["active"]
