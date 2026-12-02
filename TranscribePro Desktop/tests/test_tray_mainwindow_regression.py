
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


def test_tray_click_uses_this_mainwindow():
    body = TRAY.read_text(encoding="utf-8")
    # Locate the tray click handler block.
    click_idx = body.find("this.tray.on('click'")
    assert click_idx > 0, "tray click handler not found"
    # Find the matching close of the click block (next standalone '})'
    # following the click handler).
    end_idx = body.find(chr(10) + "    })" + chr(10), click_idx)
    assert end_idx > click_idx, "could not find end of click handler"
    handler = body[click_idx:end_idx + len(chr(10) + "    })" + chr(10))]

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
    bare_uses = re.findall(r"(?<!\.)mainWindow\.", handler)
    assert not bare_uses, (
        f"tray click handler still references bare mainWindow (not"
        f" this.mainWindow): {bare_uses[:3]!r} — would throw"
        f" ReferenceError on click."
    )


def test_tray_click_guards_destroyed_window():
    body = TRAY.read_text(encoding="utf-8")
    click_idx = body.find("this.tray.on('click'")
    end_idx = body.find(chr(10) + "    })" + chr(10), click_idx)
    handler = body[click_idx:end_idx + len(chr(10) + "    })" + chr(10))]

    # When the main window is closed (e.g. user quit to tray and then
    # the window was destroyed via the X button), the click handler must
    # not call methods on a destroyed window. We require either an
    # isDestroyed() guard or an optional-chain (?.) on every method call.
    assert ("isDestroyed()" in handler) or ("?.isVisible" in handler), (
        "tray click handler does not guard against a destroyed main"
        " window — isVisible()/focus()/show() would throw."
    )
