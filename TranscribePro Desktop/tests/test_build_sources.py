"""Run real preparation scripts with corrupted cached artifacts; fail before install/build."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Windows build scripts")


def copy_file(root, relative):
    destination = root / relative
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes((ROOT / relative).read_bytes())


def run_script(root, name):
    env = os.environ.copy()
    # Windows PowerShell must discover its own modules, not inherit PS7's.
    env.pop("PSMODULEPATH", None)
    powershell = Path(env["SYSTEMROOT"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    return subprocess.run([str(powershell), "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                           str(root / "scripts" / name)], capture_output=True, text=True,
                          errors="replace", timeout=15, env=env)


def test_python_bad_archive_hash_preserves_previous_runtime(tmp_path):
    for file in ("requirements.txt", "requirements-windows-py314.lock", "requirements-bootstrap.lock",
                 "scripts/prepare-python-314.ps1"):
        copy_file(tmp_path, file)
    runtime = tmp_path / ".runtime"
    (runtime / "_tmp").mkdir(parents=True)
    (runtime / "_tmp/python-3.14.10-embed-amd64.zip").write_bytes(b"tampered archive")
    (runtime / "python314").mkdir()
    sentinel = runtime / "python314/keep.txt"
    sentinel.write_text("previous runtime")
    result = run_script(tmp_path, "prepare-python-314.ps1")
    assert result.returncode != 0 and "SHA256" in result.stdout + result.stderr
    assert sentinel.read_text() == "previous runtime"


def test_native_bad_source_hash_prevents_compilation(tmp_path):
    for file in ("native/AudioSessions.cpp", "native/sources.lock.json", "scripts/build-native-helpers.ps1"):
        copy_file(tmp_path, file)
    manifest = json.loads((tmp_path / "native/sources.lock.json").read_text(encoding="utf-8-sig"))
    sample = tmp_path / ".runtime/native-sources" / ("samples-" + manifest["samples"]["commit"])
    sample.mkdir(parents=True)
    (sample / manifest["samples"]["files"][0]["name"]).write_bytes(b"tampered source")
    result = run_script(tmp_path, "build-native-helpers.ps1")
    assert result.returncode != 0 and "SHA256" in result.stdout + result.stderr
    assert not list((tmp_path / "native/bin").glob("*.exe"))
