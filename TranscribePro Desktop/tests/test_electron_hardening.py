"""Regression tests for Electron-side hardening (round 19).

These tests run as source-level checks because the Electron main process
modules (daemon.ts, hotkeys.ts) need a Node + Electron runtime that is
not available in the test process. We assert on the source so a future
refactor cannot silently remove the guards.
"""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ELECTRON_DIR = REPO_ROOT / "electron" / "main"
SETTINGS_PAGE = REPO_ROOT / "src" / "pages" / "SettingsPage.tsx"
DAEMON_TS = ELECTRON_DIR / "daemon.ts"
HOTKEYS_TS = ELECTRON_DIR / "hotkeys.ts"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_preview_audio_blob_is_allowed_only_as_media():
    policy = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', _read(REPO_ROOT / "index.html"))
    assert policy
    directives = dict(clause.strip().split(maxsplit=1) for clause in policy[1].split(";") if clause.strip())
    assert directives["media-src"].split() == ["'self'", "blob:"]
    assert all("blob:" not in sources.split() for name, sources in directives.items() if name != "media-src")


# ============================================================
# Round 19 issue 96: start() must not leak the spawned daemon
# subprocess when waitForHealth() times out. Before the fix, a
# timeout left this.proc pointing at a live python process holding
# the port, and the next start() call early-returned on
# `if (this.proc)`, leaving the zombie alive indefinitely.
# ============================================================
def test_daemon_start_cleans_up_on_health_timeout():
    body = _read(DAEMON_TS)
    # start() must wrap waitForHealth in try/catch and kill the
    # spawned child on failure.
    start_idx = body.find("async start()")
    assert start_idx > 0, "start() not found in daemon.ts"
    snippet = body[start_idx:start_idx + 1500]
    assert "try {" in snippet, "start() must wrap waitForHealth in try"
    assert "waitForHealth()" in snippet
    assert "kill" in snippet, (
        "start() must call spawn.kill() when waitForHealth times out, "
        "otherwise the spawned python process leaks and holds the port."
    )
    # The cleanup must also null out this.proc so the next start()
    # is not blocked by the leaked reference.
    assert "this.proc = null" in snippet, (
        "start() must clear this.proc on health-timeout so the next "
        "start() can respawn from a clean state."
    )


# ============================================================
# Round 19 issue 97: startHealthCheck (15s tick) and
# handleCrash (exponential-backoff respawn) used to run in
# parallel without coordination. The health check would see a
# not-yet-healthy daemon, call restart() (which has its own
# mutex), and double-spawn the python child. The fix wraps
# handleCrash's setTimeout+spawn+waitForHealth in the same
# `restarting` mutex that restart() uses, so the health check
# observes `this.restarting` is truthy and skips the tick.
# ============================================================
def test_handle_crash_uses_restarting_mutex():
    body = _read(DAEMON_TS)
    handle_crash_idx = body.find("private handleCrash()")
    assert handle_crash_idx > 0, "handleCrash() not found"
    snippet = body[handle_crash_idx:handle_crash_idx + 2000]
    # The fix sets this.restarting to a Promise so the health check
    # tick (which guards on `this.restarting`) skips the call.
    assert "this.restarting = (async () => {" in snippet, (
        "handleCrash() must wrap its respawn in the this.restarting "
        "mutex so the 15s health check tick doesn't double-spawn."
    )
    assert "this.restarting = null" in snippet, (
        "handleCrash() must clear this.restarting in a finally block."
    )
    # The health check tick must guard on the mutex.
    health_idx = body.find("private startHealthCheck()")
    assert health_idx > 0
    health_snippet = body[health_idx:health_idx + 800]
    assert "this.restarting" in health_snippet, (
        "startHealthCheck() must check this.restarting to skip the "
        "tick while a respawn is in flight."
    )


# ============================================================
# Round 19 issue 98: toElectronAccelerator used to accept any
# string. Inputs like `+a`, `ctrl++`, `super+r`, `ctrl+shft+r`,
# or `ctrl+` would produce malformed accelerators that Electron
# silently fails to register. The fix validates the input,
# filters empty parts, enforces a recognized key regex, and
# rejects modifier-only chords. Returns null on invalid input
# so the caller can skip the binding.
# ============================================================
def test_hotkey_accelerator_validates_input():
    body = _read(HOTKEYS_TS)
    fn_idx = body.find("function toElectronAccelerator")
    assert fn_idx > 0, "toElectronAccelerator not found"
    snippet = body[fn_idx:fn_idx + 2000]
    # Return type must allow null on invalid input.
    assert ": string | null" in snippet, (
        "toElectronAccelerator must return string | null so the "
        "caller can skip invalid bindings."
    )
    # The function must filter empty parts (so '+a' and 'ctrl++'
    # do not produce malformed accelerators).
    assert ".filter(" in snippet and "length > 0" in snippet, (
        "toElectronAccelerator must filter empty '+' parts."
    )
    # A KEY_RE regex must be used to validate the key name.
    assert "KEY_RE" in snippet, (
        "toElectronAccelerator must use a KEY_RE regex to reject "
        "typos like 'shft' or 'ctr'."
    )
    # The last segment must be a non-modifier key. The full
    # function body is roughly 90 lines, so a 4000-char window is
    # needed to include the trailing-modifier check.
    full_body = body[fn_idx:fn_idx + 4000]
    assert "const last" in full_body or "last =" in full_body, (
        "toElectronAccelerator must look up the last mapped segment."
    )
    assert "last === 'CommandOrControl'" in full_body or "last === \"CommandOrControl\"" in full_body, (
        "toElectronAccelerator must reject a trailing CommandOrControl."
    )
    # The function must explicitly reject unsupported modifiers.
    assert "super" in snippet, (
        "toElectronAccelerator must reject the 'super' modifier."
    )


def test_hotkey_build_bindings_skips_invalid():
    body = _read(HOTKEYS_TS)
    fn_idx = body.find("buildBindingsFromSettings")
    assert fn_idx > 0, "buildBindingsFromSettings not found"
    snippet = body[fn_idx:fn_idx + 1500]
    # Must call toElectronAccelerator and skip the binding on null.
    assert "toElectronAccelerator" in snippet
    assert "if (accelerator)" in snippet, (
        "buildBindingsFromSettings must skip the binding when "
        "toElectronAccelerator returns null."
    )


def test_settings_page_hotkey_conversion_validates():
    """The renderer-side toElectron mirror must also validate, so
    the renderer doesn't push a malformed accelerator to the main
    process via the IPC bridge."""
    body = _read(SETTINGS_PAGE)
    fn_idx = body.find("const toElectron = (pythonKey")
    assert fn_idx > 0, "renderer toElectron not found"
    snippet = body[fn_idx:fn_idx + 2000]
    assert ": string | null" in snippet, (
        "renderer toElectron must return string | null on invalid input."
    )
    assert "KEY_RE" in snippet, (
        "renderer toElectron must use the same KEY_RE validation as "
        "the main process."
    )
    # The call site must skip the binding on null.
    call_idx = body.find("if (!accelerator) return null")
    assert call_idx > 0, (
        "The applyHotkeysFromSettings call site must skip bindings "
        "where toElectron returns null."
    )


def test_daemon_token_not_passed_in_renderer_argv():
    main_source = _read(ELECTRON_DIR / "index.ts")
    subtitle_source = _read(ELECTRON_DIR / "subtitle-window.ts")
    preload_source = _read(REPO_ROOT / "electron" / "preload" / "index.ts")

    assert "transcribepro-daemon-token" not in main_source
    assert "transcribepro-daemon-token" not in subtitle_source
    assert "process.argv" not in preload_source
    assert "get-daemon-token" in main_source
    assert "isTrustedWindowSender(event)" in main_source
    assert "sendSync('get-daemon-token')" in preload_source
    ready_block = main_source[main_source.index("app.whenReady()"):]
    assert ready_block.find("setupIPC()") < ready_block.find("createMainWindow()")
