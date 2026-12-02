"""Regression tests for markdown injection in the Live Extension history export."""

import json, subprocess
from pathlib import Path
import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
LIVE_EXT = REPO_ROOT.parent / "TranscribePro Live Extension"

pytestmark = pytest.mark.skipif(
    not LIVE_EXT.exists(), reason="Live Extension is not included in the public tree"
)


def _read(relative):
    return (LIVE_EXT / relative).read_text(encoding="utf-8")


def test_escape_markdown_inline_helper_exists():
    body = _read("apps/extension/src/background/session.ts")
    assert "function escapeMarkdownInline" in body, (
        "escapeMarkdownInline helper is missing. exportMarkdown embeds user-"
        "controlled strings into a downloaded .md file without sanitization."
    )


def test_export_markdown_sanitizes_history_title():
    body = _read("apps/extension/src/background/session.ts")
    start = body.find("export function exportMarkdown")
    assert start > 0
    end = body.find(chr(10) + chr(125) + chr(10), start)
    assert end > start
    fn = body[start:end]
    title_idx = fn.find("historyTitle")
    assert title_idx > 0
    line_start = fn.rfind(chr(10), 0, title_idx) + 1
    line_end = fn.find(chr(10), title_idx)
    line = fn[line_start:line_end]
    assert "escapeMarkdownInline" in line, (
        f"exportMarkdown interpolates historyTitle without sanitization: {line!r}"
    )


def test_export_markdown_sanitizes_warning_and_error():
    body = _read("apps/extension/src/background/session.ts")
    start = body.find("export function exportMarkdown")
    end = body.find(chr(10) + chr(125) + chr(10), start)
    fn = body[start:end]
    for field in ("snapshot.warning", "userFacingError(snapshot.error"):
        idx = fn.find(field)
        assert idx > 0, f"{field} not referenced in exportMarkdown"
        line_start = fn.rfind(chr(10), 0, idx) + 1
        line_end = fn.find(chr(10), idx)
        line = fn[line_start:line_end]
        assert "escapeMarkdownInline" in line, (
            f"exportMarkdown does not sanitize {field}: {line!r}"
        )


def test_export_markdown_sanitizes_transcript_lines():
    body = _read("apps/extension/src/background/session.ts")
    start = body.find("export function exportMarkdown")
    end = body.find(chr(10) + chr(125) + chr(10), start)
    fn = body[start:end]
    for ident in ("line.sourceText", "entry.text"):
        idx = fn.find(ident)
        assert idx > 0, f"{ident} not in exportMarkdown"
        line_start = fn.rfind(chr(10), 0, idx) + 1
        line_end = fn.find(chr(10), idx)
        line = fn[line_start:line_end]
        assert "escapeMarkdownInline" in line, (
            f"exportMarkdown does not sanitize {ident}: {line!r}"
        )


def test_export_markdown_sanitizes_summary_lists():
    body = _read("apps/extension/src/background/session.ts")
    assert "function listMarkdown" in body
    list_idx = body.find("function listMarkdown")
    list_end = body.find(chr(10) + chr(125) + chr(10), list_idx)
    fn = body[list_idx:list_end]
    assert "escapeMarkdownInline" in fn, (
        "listMarkdown does not sanitize items - LLM could inject fake bullets."
    )


def test_export_markdown_sanitizes_action_details():
    body = _read("apps/extension/src/background/session.ts")
    assert "function actionDetailMarkdown" in body
    idx = body.find("function actionDetailMarkdown")
    end = body.find(chr(10) + chr(125) + chr(10), idx)
    fn = body[idx:end]
    assert fn.count("escapeMarkdownInline") >= 5, (
        f"actionDetailMarkdown sanitizes fewer than 5 fields. Got:\n{fn}"
    )


def _js_string_literal(s):
    out = '"'
    for ch in s:
        if ch == chr(92):  # backslash
            out += chr(92) + chr(92)
        elif ch == chr(34):  # double quote
            out += chr(92) + '"'
        elif ch == chr(10):
            out += chr(92) + 'n'
        elif ch == chr(13):
            out += chr(92) + 'r'
        elif ch == chr(9):
            out += chr(92) + 't'
        elif ch == chr(11):
            out += chr(92) + 'v'
        elif ch == chr(12):
            out += chr(92) + 'f'
        elif ch == chr(0):
            out += chr(92) + '0'
        else:
            out += ch
    return out + '"'


def _js_pair_array(pairs):
    return '[' + ','.join('[' + _js_string_literal(i) + ',' + _js_string_literal(w) + ']' for i, w in pairs) + ']'


def _run_helper_subprocess(cases_js, label):
    BS = chr(92)
    header = (
        'const ts = require("typescript");' + chr(10) +
        'const fs = require("fs");' + chr(10) +
        'const path = require("path");' + chr(10) +
        'const src = fs.readFileSync(process.argv[2], "utf8");' + chr(10) +
        'const m = src.match(/export function escapeMarkdownInline[\\s\\S]+?^\\}/m);' + chr(10) +
        'if (!m) { console.error("helper not found"); process.exit(1); }' + chr(10) +
        'const js = ts.transpileModule(m[0], {' + chr(10) +
        '  compilerOptions: { module: ts.ModuleKind.CommonJS,' + chr(10) +
        '                     target: ts.ScriptTarget.ES2020 }' + chr(10) +
        '}).outputText;' + chr(10) +
        'const tmp = path.join(require("os").tmpdir(), "' + label + '_" + Date.now() + ".js");' + chr(10) +
        'fs.writeFileSync(tmp, js);' + chr(10) +
        'const mod = require(tmp);' + chr(10) +
        'const fn = mod.escapeMarkdownInline;' + chr(10)
    )
    # Build reporter with escaped quote for the empty string check.
    q = chr(34)  # double quote
    bs_q = BS + q  # backslash + quote (JS escaped quote)
    reporter = (
        'let pass = 0, fail = 0;' + chr(10) +
        'for (const [input, want] of cases) {' + chr(10) +
        '  const got = fn(input);' + chr(10) +
        '  if (got === want) { pass++; }' + chr(10) +
        '  else { fail++; console.error(' + q + 'FAIL: in=' + q + ' + JSON.stringify(input) + ' + q + ' want=' + q + ' + JSON.stringify(want) + ' + q + ' got=' + q + ' + JSON.stringify(got)); }' + chr(10) +
        '}' + chr(10) +
        'for (const input of [null, undefined]) {' + chr(10) +
        '  const got = fn(input);' + chr(10) +
        '  if (got === ' + q + q + ') { pass++; }' + chr(10) +
        '  else { fail++; console.error(' + q + 'FAIL: in=' + q + ' + String(input) + ' + q + ' want=' + bs_q + bs_q + ' got=' + q + ' + JSON.stringify(got)); }' + chr(10) +
        '}' + chr(10) +
        'console.log(JSON.stringify({ pass, fail }));' + chr(10)
    )
    script = header + 'const cases = ' + cases_js + ';' + chr(10) + reporter
    session_ts = LIVE_EXT / 'apps/extension/src/background/session.ts'
    ext_dir = LIVE_EXT / 'apps' / 'extension'
    # Copy the helper script into the extension dir so Node can find
    # its node_modules (typescript) through normal resolution. Use .cjs
    # because the extension's package.json sets type: module.
    run_path = ext_dir / ('__test_' + label + '.cjs')
    run_path.write_text(script, encoding='utf-8')
    try:
        result = subprocess.run(
            ['node', str(run_path), str(session_ts)],
            capture_output=True, text=True, timeout=30
        )
    finally:
        try:
            run_path.unlink()
        except OSError:
            pass
    assert result.returncode == 0, (
        f'helper extraction failed ({label}): {result.stderr[:500]}'
    )
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_escape_markdown_inline_collapses_newlines():
    NL = chr(10); CR = chr(13); TAB = chr(9); VT = chr(11); FF = chr(12); NUL = chr(0)
    pairs = [
        ('a' + NL + 'b', 'ab'),
        ('a' + CR + NL + 'b', 'ab'),
        ('a' + TAB + 'b', 'ab'),
        ('a' + VT + 'b', 'ab'),
        ('a' + FF + 'b', 'ab'),
        (NUL + 'a', 'a'),
        ('plain', 'plain'),
        ('', ''),
    ]
    summary = _run_helper_subprocess(_js_pair_array(pairs), 'esc_check')
    assert summary['fail'] == 0, (
        f'escapeMarkdownInline did not collapse newlines: {summary}'
    )
    assert summary['pass'] >= 8


def test_escape_markdown_inline_escapes_metachars():
    BS = chr(92)
    pairs = [
        ('a*b', 'a' + BS + '*b'),
        ('a_b', 'a' + BS + '_b'),
        ('`code`', BS + '`code' + BS + '`'),
        ('# heading', BS + '# heading'),
        ('> quote', BS + '> quote'),
        ('a|b', 'a' + BS + '|b'),
        ('a~b', 'a' + BS + '~b'),
        ('[a](b)', BS + '[a' + BS + ']' + BS + '(' + 'b' + BS + ')'),
        ('plain', 'plain'),
    ]
    summary = _run_helper_subprocess(_js_pair_array(pairs), 'esc_meta')
    assert summary['fail'] == 0, (
        f'escapeMarkdownInline did not escape metachars: {summary}'
    )
    assert summary['pass'] >= 9
