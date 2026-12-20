"""Privacy guard for everything this computer sends to the AI translation service.

Both directions send audio to the AI: SEND (your microphone or an app, translated
for the other party) and RECEIVE (the call app / browser / system output,
translated for you). Forgetting either one running leaks audio, so both are
guarded the same way.

While a direction is paused its capture is replaced by silence at the same place
the echo guard ducks it (both pipelines), so nothing new is sent; the session
stays open and resumes instantly.

Rules (deliberately simple, no guessing from voices or keyboard activity):

1. screen locked / computer asleep (reported by the Electron shell): pause both
   directions; a click resumes them;
2. while any direction is on, every ``check_in`` the user is asked "still
   there?" with a ``countdown``; audio keeps flowing during the countdown, and
   without a click everything stops.

Any action of the user (start, pause, resume, "I'm here") restarts the
``check_in`` timer. Nothing is asked while every direction is paused, because
then nothing reaches the AI.
"""
from __future__ import annotations

from dataclasses import dataclass
import time
from typing import Callable

from loguru import logger

DIRECTIONS = ("send", "receive")
PAUSE_REASONS = ("manual", "locked")
PROMPT_REASONS = ("check_in",)


@dataclass(frozen=True)
class GuardLimits:
    check_in: float = 300.0      # ask "still there?" this often while anything is on
    countdown: float = 60.0      # time to click before everything stops


def source_kind(device_id) -> str:
    """'app' when SEND listens to a program's audio, else 'mic'."""
    return "app" if isinstance(device_id, str) and device_id.startswith("app:") else "mic"


@dataclass
class _Direction:
    active: bool = False
    paused: bool = False
    reason: str | None = None
    kind: str = "mic"
    label: str = ""

    def view(self) -> dict:
        return {"active": self.active, "paused": self.paused, "pause_reason": self.reason,
                "source_kind": self.kind, "source_label": self.label}


class SendPrivacyGuard:
    def __init__(self, *, clock: Callable[[], float] = time.monotonic, limits: GuardLimits | None = None):
        self._clock = clock
        self.limits = limits or GuardLimits()
        self._notify: Callable[[dict], None] = lambda _state: None
        self.dirs: dict[str, _Direction] = {d: _Direction() for d in DIRECTIONS}
        self._since = 0.0
        self.prompt_reason: str | None = None
        self._prompt_deadline = 0.0
        self.stopped_reason: str | None = None

    def set_notifier(self, notify: Callable[[dict], None]) -> None:
        self._notify = notify

    # -- compatibility views (SEND) ------------------------------------------
    @property
    def active(self) -> bool:
        return self.dirs["send"].active

    @property
    def paused(self) -> bool:
        return self.dirs["send"].paused

    @property
    def reason(self) -> str | None:
        return self.dirs["send"].reason

    @property
    def any_active(self) -> bool:
        return any(d.active for d in self.dirs.values())

    def _restart_timer(self) -> None:
        self._since = self._clock()

    # -- lifecycle -------------------------------------------------------
    def started(self, direction: str, device_id=None, label: str = "") -> None:
        d = self.dirs[direction]
        d.active, d.paused, d.reason = True, False, None
        d.kind = source_kind(device_id) if direction == "send" else ("app" if label else "system")
        d.label = label or ""
        self.prompt_reason, self.stopped_reason = None, None
        self._restart_timer()

    def stopped(self, direction: str) -> None:
        d = self.dirs[direction]
        d.active, d.paused, d.reason = False, False, None
        if not self.any_active:
            self.prompt_reason = None

    # SEND-only helpers kept for existing callers
    def send_started(self, device_id=None, label: str = "") -> None:
        self.started("send", device_id, label)

    def send_stopped(self) -> None:
        self.stopped("send")

    # -- presence check ----------------------------------------------------
    def _start_prompt(self, reason: str) -> None:
        self.prompt_reason = reason
        self._prompt_deadline = self._clock() + self.limits.countdown
        logger.info("Presence check ({}), everything stops in {:.0f} s without a click", reason, self.limits.countdown)
        self._notify(self.state())

    def confirm_presence(self) -> bool:
        if not self.any_active or self.prompt_reason is None:
            return False
        self.prompt_reason = None
        self._restart_timer()
        logger.info("Presence confirmed by the user")
        self._notify(self.state())
        return True

    def prompt_seconds_left(self) -> float | None:
        if self.prompt_reason is None:
            return None
        return max(0.0, self._prompt_deadline - self._clock())

    # -- control ---------------------------------------------------------
    def pause(self, reason: str = "manual", direction: str | None = None) -> bool:
        """Pause one direction (or every active one); True if anything changed."""
        names = [direction] if direction in DIRECTIONS else list(DIRECTIONS)
        changed = []
        for name in names:
            d = self.dirs[name]
            if d.active and not d.paused:
                d.paused, d.reason = True, reason if reason in PAUSE_REASONS else "manual"
                changed.append(name)
        if not changed:
            return False
        if reason == "manual":
            # A click on pause also answers "still there?".
            self.prompt_reason = None
            self._restart_timer()
        elif not any(d.active and not d.paused for d in self.dirs.values()):
            self.prompt_reason = None  # nothing reaches the AI any more: nothing to ask
        logger.info("Paused {} ({})", "+".join(changed), reason)
        self._notify(self.state())
        return True

    def resume(self, direction: str | None = None) -> bool:
        names = [direction] if direction in DIRECTIONS else list(DIRECTIONS)
        changed = False
        for name in names:
            d = self.dirs[name]
            if d.active and d.paused:
                d.paused, d.reason, changed = False, None, True
        if not changed:
            return False
        self.prompt_reason = None
        self._restart_timer()
        logger.info("Resumed by the user")
        self._notify(self.state())
        return True

    def toggle(self) -> bool:
        """Hotkey: answer a presence check, else pause everything live, else resume everything."""
        if self.prompt_reason is not None:
            return self.confirm_presence()
        if any(d.active and not d.paused for d in self.dirs.values()):
            return self.pause("manual")
        return self.resume()

    def should_block(self, direction: str = "send") -> bool:
        d = self.dirs.get(direction)
        return bool(d and d.active and d.paused)

    def state(self) -> dict:
        left = self.prompt_seconds_left()
        send = self.dirs["send"]
        return {
            # SEND fields at the top level (status / older clients)
            "paused": send.paused,
            "pause_reason": send.reason,
            "source_kind": send.kind,
            "source_label": send.label,
            "send": send.view(),
            "receive": self.dirs["receive"].view(),
            "prompt_reason": self.prompt_reason,
            "prompt_seconds": None if left is None else round(left),
            "stopped_reason": self.stopped_reason,
        }

    # -- automatic rule ----------------------------------------------------
    def tick(self, check_in: bool = True) -> tuple | None:
        """Apply the check-in rule: ("stop", reason) or None.

        check_in False (the privacy box is turned off in Settings) asks nothing:
        without the box the countdown could not be seen.
        """
        if not self.any_active:
            return None
        if not check_in:
            self._restart_timer()
            if self.prompt_reason is not None:
                self.prompt_reason = None
                self._notify(self.state())
            return None
        now = self._clock()
        if self.prompt_reason is not None:
            if now >= self._prompt_deadline:
                reason = self.prompt_reason
                self.stopped_reason, self.prompt_reason = reason, None
                logger.info("Stopping everything: presence check ({}) not answered", reason)
                return ("stop", reason)
            return None
        if not any(d.active and not d.paused for d in self.dirs.values()):
            self._restart_timer()  # all paused: the clock starts again on resume
            return None
        if now - self._since >= self.limits.check_in:
            self._start_prompt("check_in")
        return None


send_privacy_guard = SendPrivacyGuard()
