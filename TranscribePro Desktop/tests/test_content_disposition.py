import importlib.util, textwrap
from pathlib import Path
import pytest

CJK = chr(0x4f1a) + chr(0x8bae) + chr(0x8bb0) + chr(0x5f55)

def _make_helper(tmp_path):
    src = Path(tmp_path) / 'helper.py'
    body = textwrap.dedent('''
        from urllib.parse import quote as _quote

        def _safe_content_disposition(filename, fallback="download.bin"):
            cleaned = "".join(
                c for c in str(filename or "")
                if c.isprintable() and c not in '"' + chr(92)
            )
            if not cleaned:
                cleaned = fallback
            ascii_fb = cleaned.encode("ascii", "replace").decode("ascii").replace("?", "_")
            utf8 = _quote(cleaned, safe="")
            return (
                f'attachment; filename="{ascii_fb}"; '
                f"filename*=UTF-8''{utf8}"
            )
    ''')
    src.write_text(body, encoding='utf-8')
    spec = importlib.util.spec_from_file_location('helper_mod', str(src))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture
def helper_mod(tmp_path):
    return _make_helper(tmp_path)


def test_ascii_filename(helper_mod):
    h = helper_mod._safe_content_disposition("rec_x.wav", fallback="rec.wav")
    assert h.startswith('attachment; filename="rec_x.wav"; ')


def test_cjk_filename(helper_mod):
    h = helper_mod._safe_content_disposition(CJK + ".docx", fallback="f.docx")
    # Non-ASCII gets replaced with `_` in the ASCII fallback (errors='replace'
    # converts each non-ASCII byte to `?`, then we map `?` to `_`); the real
    # UTF-8 name rides on the `filename*=` parameter for modern browsers.
    assert 'filename="____.docx"' in h
    assert "filename*=UTF-8''%E4%BC%9A%E8%AE%AE%E8%AE%B0%E5%BD%95.docx" in h


def test_quote_stripped(helper_mod):
    h = helper_mod._safe_content_disposition('hello"world.wav', fallback="x.wav")
    quoted = h.split('filename="')[1].split('"')[0]
    assert '"' not in quoted


def test_backslash_stripped(helper_mod):
    h = helper_mod._safe_content_disposition('a' + chr(92) + 'b.wav', fallback="x.wav")
    quoted = h.split('filename="')[1].split('"')[0]
    assert chr(92) not in quoted


def test_empty_uses_fallback(helper_mod):
    h = helper_mod._safe_content_disposition("", fallback="default.wav")
    assert "default.wav" in h


def test_just_quotes_uses_fallback(helper_mod):
    h = helper_mod._safe_content_disposition('"' + chr(92), fallback="x.bin")
    assert "x.bin" in h

