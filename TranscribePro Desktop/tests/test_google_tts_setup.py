import os
from pathlib import Path
import subprocess
import sys

import pytest


pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Windows PowerShell setup")
SCRIPT = Path(__file__).resolve().parents[1] / "src/components/google-tts-setup.ps1"


@pytest.mark.parametrize(("scenario", "project_id", "login_code", "quota_code", "calls", "message"), [
    ("path", "example-project", 0, 0, 2, ""),
    ("default_install", "example-project", 0, 0, 2, ""),
    ("missing", "example-project", 0, 0, 0, "gcloud.cmd not found"),
    ("invalid_project", "Example Project", 0, 0, 0, "Enter the Project ID"),
    ("login_failed", "example-project", 1, 0, 1, "Google sign-in failed"),
    ("quota_failed", "example-project", 0, 1, 2, "Could not set the quota project"),
])
def test_pasted_setup_script(tmp_path, scenario, project_id, login_code, quota_code, calls, message):
    log = tmp_path / "gcloud.log"
    local_app_data = tmp_path / "Local AppData"
    sdk_bin = local_app_data / "Google/Cloud SDK/google-cloud-sdk/bin"
    fake_program_files = tmp_path / "Program Files"
    windows = Path(os.environ["SystemRoot"])
    shell = windows / "System32/WindowsPowerShell/v1.0/powershell.exe"
    env = dict(os.environ, LOCALAPPDATA=str(local_app_data), ProgramFiles=str(fake_program_files))
    env["ProgramFiles(x86)"] = str(fake_program_files)
    env["PATH"] = str(windows / "System32")
    env.update(PROJECT_FOR_TEST=project_id, GCLOUD_LOG=str(log),
               LOGIN_FOR_TEST=str(login_code), QUOTA_FOR_TEST=str(quota_code))
    if scenario != "missing":
        sdk_bin.mkdir(parents=True)
        (sdk_bin / "gcloud.cmd").write_text(
            '@echo off\n'
            'echo %*>>"%GCLOUD_LOG%"\n'
            'if "%3"=="login" exit /b %LOGIN_FOR_TEST%\n'
            'exit /b %QUOTA_FOR_TEST%\n',
            encoding="ascii",
        )
    if scenario == "path":
        env["PATH"] = f'{sdk_bin};{env["PATH"]}'
        env["LOCALAPPDATA"] = str(tmp_path / "Unused")

    script = "function Read-Host { $env:PROJECT_FOR_TEST }\n" + SCRIPT.read_text(encoding="ascii")
    result = subprocess.run(
        [str(shell), "-NoProfile", "-NonInteractive", "-Command", script],
        env=env, capture_output=True, text=True, timeout=10,
    )
    assert (result.returncode != 0) == bool(message), result.stderr
    assert message in result.stderr
    actual = log.read_text(encoding="ascii").splitlines() if log.exists() else []
    assert actual == [
        "auth application-default login",
        f"auth application-default set-quota-project {project_id}",
    ][:calls]
