"""Regression test for TRANSCRIBEPRO_UPDATE_FEED scheme validation.

The Electron autoUpdater downloads the next installer from whatever URL
we hand it via setFeedURL({ provider: 'generic', url: feed }). If the
env var is set to an http:// URL (or a typo'd scheme), the download
happens in clear text. A network attacker (corporate proxy, hotel WiFi,
compromised DNS) could substitute a tampered .exe / .msi, and the user
would install it with full privileges on the next quit.

The fix is a small assertUpdateFeedIsSecure() helper that REJECTS
http:// (or anything other than https:// / file://) before the URL
ever reaches setFeedURL. This test pins the contract:

  * https://  -> accepted silently
  * file://   -> accepted with a warning (dev workflow only)
  * http://   -> REJECTED with an explanatory error
  * any other scheme (ftp://, javascript:, raw hostname, etc) -> REJECTED
  * unparseable URL -> REJECTED
"""


from pathlib import Path
import re

REPO_ROOT = Path(__file__).resolve().parent.parent
UPDATER = REPO_ROOT / "electron" / "main" / "updater.ts"


def _read() -> str:
    return UPDATER.read_text(encoding="utf-8")


def _helper_block(source: str) -> str:
    """Extract the body of the assertUpdateFeedIsSecure function. We use a
    brace-balanced slice so the assertion is robust to comments growing."""
    idx = source.find("function assertUpdateFeedIsSecure")
    assert idx > 0, "assertUpdateFeedIsSecure helper is missing from updater.ts"
    brace = source.find("{", idx)
    depth = 0
    i = brace
    while i < len(source):
        ch = source[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return source[brace:i + 1]
        i += 1
    raise AssertionError("could not locate end of assertUpdateFeedIsSecure")


def test_helper_function_is_defined():
    """The helper must exist so setFeedURL is guarded by a scheme check."""
    assert "function assertUpdateFeedIsSecure" in _read(), (
        "assertUpdateFeedIsSecure helper is missing — without it, an "
        "operator who mistypes the env var could push a plain-http update "
        "feed, and the autoUpdater would download a tampered binary."
    )


def test_helper_accepts_https():
    body = _helper_block(_read())
    assert 'parsed.protocol === ' + chr(39) + 'https:' + chr(39) in body, (
        "https:// must be the accepted default (the only safe choice in prod)."
    )


def test_helper_accepts_file_with_warning():
    body = _helper_block(_read())
    assert 'parsed.protocol === ' + chr(39) + 'file:' + chr(39) in body, (
        "file:// must be allowed (for local dev pointing at a latest.yml)"
    )
    assert 'logger.warn' in body, (
        "file:// path must log a warning — silent acceptance of file:// "
        "could end up in a production build by copy-paste accident."
    )


def test_helper_rejects_http():
    body = _helper_block(_read())
    assert "throw new Error" in body, (
        "helper must throw on insecure schemes — silent acceptance "
        "defeats the whole point of the guard."
    )
    assert "http://" in body, (
        "error message should mention http:// so an operator reading the "
        "log immediately understands why the updater refused to start."
    )


def test_helper_validates_url_syntax():
    body = _helper_block(_read())
    assert "new URL(feed)" in body, (
        "helper must validate URL syntax — a typo'd env var should fail "
        "fast with a clear error, not be passed verbatim to setFeedURL."
    )
    assert "is not a valid URL" in body, (
        "unparseable URL must produce a 'not a valid URL' error string."
    )


def test_set_feed_url_call_sites_are_guarded():
    """Every setFeedURL call site must be guarded, including future additions."""
    source = _read()
    feed_calls = list(re.finditer(r"autoUpdater\.setFeedURL\(", source))
    assert len(feed_calls) >= 1, (
        f"expected a guarded setFeedURL call site, found {len(feed_calls)}"
    )
    for m in feed_calls:
        window = source[max(0, m.start() - 200):m.start()]
        assert "assertUpdateFeedIsSecure" in window, (
            "setFeedURL call site is missing the assertUpdateFeedIsSecure "
            "guard. Every call that takes a user-controlled feed URL must "
            "validate the scheme first."
        )
