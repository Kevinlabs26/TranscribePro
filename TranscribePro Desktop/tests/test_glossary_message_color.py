"""Sanity tests for the GlossaryPage message-color fix.

The user reported that the Glossary page's inline status banner always
showed in green, even when the action had failed. The fix adds a
``messageKind`` state that switches between ``ok``, ``info`` and
``err`` so the banner color reflects reality. This test asserts the
expected pieces are present in the source so a future refactor cannot
silently drop the colour distinction.
"""

import re
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parent.parent
GLOSSARY_PAGE = REPO_ROOT / "src" / "pages" / "GlossaryPage.tsx"


def _read() -> str:
    return GLOSSARY_PAGE.read_text(encoding="utf-8")


def test_glossary_defines_message_kind_state():
    text = _read()
    assert "useState<'ok' | 'err' | 'info'>('ok')" in text, (
        "GlossaryPage must track the message kind so the banner can be "
        "coloured correctly. The previous code painted every message "
        "green, which made error messages look like successes."
    )


def test_glossary_message_state_is_set_on_errors():
    text = _read()
    # The error path of every CRUD handler must set the kind to 'err'.
    # We require at least three occurrences (add/edit/delete + import).
    err_count = len(re.findall(r"setMessageKind\('err'\)", text))
    assert err_count >= 3, (
        f"Expected at least 3 setMessageKind('err') calls, found {err_count}. "
        "Errors must visibly switch the banner out of green."
    )


def test_glossary_message_state_is_set_on_successes():
    text = _read()
    ok_count = len(re.findall(r"setMessageKind\('ok'\)", text))
    assert ok_count >= 3, (
        f"Expected at least 3 setMessageKind('ok') calls, found {ok_count}. "
        "Success paths must also record their kind so the banner shows "
        "green consistently."
    )


def test_glossary_banner_switches_color_by_kind():
    text = _read()
    assert "messageKind === 'err'" in text, (
        "The banner must branch on messageKind to choose its colour. "
        "Inline-styled banners with a single fixed color regress this fix."
    )
