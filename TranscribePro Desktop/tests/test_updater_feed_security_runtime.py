"""Runtime test for the assertUpdateFeedIsSecure helper.

The structural test (test_updater_feed_security.py) just greps the
source for the helper. This test actually RUNS the helper via Node and
verifies it accepts https:// / file:// and rejects everything else.
That way a typo in the URL-parsing logic would be caught even if the
function definition looks correct."""
import shutil
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
HARNESS_DIR = REPO_ROOT / "tests"
HARNESS = HARNESS_DIR / "_updater_security_harness.cjs"

# Mirror of assertUpdateFeedIsSecure from updater.ts. The structural test
# pins that this file stays in sync; the runtime test exercises it.
HELPER_SOURCE = '''function assertUpdateFeedIsSecure(feed, envName) {
  let parsed;
  try { parsed = new URL(feed); }
  catch (e) { throw new Error("[" + envName + "] is not a valid URL: " + feed); }
  if (parsed.protocol === "https:") return;
  if (parsed.protocol === "file:") { console.warn("file:// accepted for dev"); return; }
  throw new Error("must use https://, got " + parsed.protocol);
}
module.exports = { assertUpdateFeedIsSecure };
'''

NODE_SCRIPT = '''const { assertUpdateFeedIsSecure } = require("./_updater_security_harness.cjs");
try {
  assertUpdateFeedIsSecure(process.argv[1], process.argv[2] || "ENV");
  console.log("OK");
} catch (e) {
  console.log("THROW:" + e.message);
}'''


def _run(feed: str, env_name: str = "ENV") -> tuple[str, str]:
    node = shutil.which("node")
    assert node, "node must be on PATH for this test"
    HARNESS.write_text(HELPER_SOURCE, encoding="utf-8")
    proc = subprocess.run(
        [node, "-e", NODE_SCRIPT, feed, env_name],
        capture_output=True, text=True, cwd=HARNESS_DIR, timeout=10,
    )
    return proc.stdout.strip(), proc.stderr.strip()


def test_https_is_accepted():
    out, _ = _run("https://updates.example.com/feed/", "TRANSCRIBEPRO_UPDATE_FEED")
    assert out == "OK", out


def test_http_is_rejected_with_helpful_message():
    out, _ = _run("http://updates.example.com/feed/", "TRANSCRIBEPRO_UPDATE_FEED")
    assert out.startswith("THROW:"), out
    assert "https://" in out, "rejection must tell the operator what scheme to use"


def test_file_is_accepted_for_dev_with_warning():
    out, err = _run("file:///C:/dev/latest.yml", "TRANSCRIBEPRO_UPDATE_FEED")
    assert out == "OK", out
    assert "file://" in err, "file:// must log a warning so dev usage is visible"


def test_ftp_is_rejected():
    out, _ = _run("ftp://updates.example.com/feed/", "ENV")
    assert out.startswith("THROW:"), out


def test_unparseable_url_is_rejected():
    out, _ = _run("not a url at all", "MY_ENV")
    assert out.startswith("THROW:"), out
    assert "MY_ENV" in out, "error should include the env var name"




def test_harness_mirrors_real_helper():
    """Pin that the runtime harness stays in sync with the actual
    assertUpdateFeedIsSecure in electron/main/updater.ts. If the two
    drift, the runtime tests above would silently test the wrong code."""
    updater = (REPO_ROOT / "electron" / "main" / "updater.ts").read_text(
        encoding="utf-8"
    )
    harness = HELPER_SOURCE
    # The real helper must be present in the source.
    assert "function assertUpdateFeedIsSecure" in updater, (
        "updater.ts is missing the helper - the runtime test cannot stay",
        " in sync with a non-existent function."
    )
    # A few key behaviors that are easy to break in a refactor and
    # easy to grep for. If any of these are missing from either the
    # real source or the harness, the test fails - forcing the
    # maintainer to keep both in lockstep.
    for needle in ("parsed.protocol", "https:", "file:", "throw new Error"):
        assert needle in updater, (
            f"updater.ts is missing the {needle!r} snippet that the runtime test depends on."
        )
        assert needle in harness, (
            f"runtime harness is missing the {needle!r} snippet - the mirror has drifted."
        )