
"""Regression test for the tray click handler capturing `mainWindow`.

The tray menu manager had:

    this.tray.on('click', () => {
        if (mainWindow.isVisible()) {   // <-- bare `mainWindow`
            mainWindow.focus()
        } else {
            mainWindow.show()
        }
    })

The `init(mainWindow)` parameter on the class method shadowed the
class field of the same name, and was NOT in scope inside the arrow
function (arrows capture their lexical scope, not the call site). The
click handler therefore threw `ReferenceError: mainWindow is not
defined` on every tray click on Windows / Linux (macOS uses the
context menu, not the click event, so the bug was invisible there).

The fix is to reference `this.mainWindow` and to guard against
destroyed windows. This test pins both behaviors."""
from pathlib import Path

TRAY = Path(__file__).resolve().parent.parent / "electron" / "main" / "tray.ts"


def _click_handler():
    body = TRAY.read_text(encoding="utf-8")
    assert "this.tray.on('click', () => this.showMainWindow())" in body
    start = body.index("  private showMainWindow(): void {")
    end = body.index("\n  }", start)
    return body[start:end]


def test_tray_click_uses_this_mainwindow():
    handler = _click_handler()
    # 1. The handler MUST reference this.mainWindow, not the bare
    # `mainWindow` parameter. The bare name would throw
    # ReferenceError when the user clicked the tray icon.
    assert "this.mainWindow" in handler, (
        "tray click handler does not reference this.mainWindow — a"
        " bare `mainWindow` reference is a ReferenceError on click."
    )
    # 2. It MUST NOT contain a bare `mainWindow` token (i.e. unprefixed
    # `mainWindow.something`). This is the actual bug we are
    # guarding against.
    import re
    bare_uses = re.findall(r"(?<!\.)\bmainWindow\.", handler)
    assert not bare_uses, (
        f"tray click handler still references bare mainWindow (not"
        f" this.mainWindow): {bare_uses[:3]!r} — would throw"
        f" ReferenceError on click."
    )


def test_tray_click_guards_destroyed_window():
    handler = _click_handler()
    guard = "if (!this.mainWindow || this.mainWindow.isDestroyed()) return"
    assert handler.split("{", 1)[1].lstrip().startswith(guard)
    assert "this.mainWindow.focus()" in handler
