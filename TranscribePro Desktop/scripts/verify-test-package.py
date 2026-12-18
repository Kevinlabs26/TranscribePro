"""Validate a local NSIS package, bundled hashes and an isolated authenticated daemon."""
import base64
import hashlib
import json
import os
import secrets
import socket
import struct
import subprocess
import sys
import time
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parents[1]


def digest(path, algorithm="sha256"):
    with path.open("rb") as file:
        return hashlib.file_digest(file, algorithm).digest()


def verify_core_sources(source, bundled):
    """Compare the whole Python payload, including newly added modules."""
    expected = {p.relative_to(source) for p in source.rglob("*.py")}
    actual = {p.relative_to(bundled) for p in bundled.rglob("*.py")}
    if not expected or actual != expected:
        raise ValueError(f"Core file set mismatch: missing={expected - actual}, extra={actual - expected}")
    for path in sorted(expected):
        if digest(source / path) != digest(bundled / path):
            raise ValueError(f"Core source mismatch: {path}")


def main():
    if not __debug__:
        raise RuntimeError("Package verification requires Python assertions enabled")
    folder = Path(sys.argv[1]).resolve()
    if not folder.is_relative_to(ROOT / "release"):
        raise ValueError("Package verification output must stay under the project's release directory")
    version = json.loads((ROOT / "package.json").read_text())["version"]
    installer = folder / f"TranscribePro-Setup-{version}.exe"
    resources = folder / "win-unpacked/resources"
    python = resources / "python/python.exe"
    assert installer.is_file() and python.is_file()
    metadata = yaml.safe_load((folder / "latest.yml").read_text(encoding="utf-8"))
    expected_sha512 = base64.b64encode(digest(installer, "sha512")).decode()
    asset = next(item for item in metadata["files"] if item["url"] == installer.name)
    assert str(metadata["version"]) == version and asset["sha512"] == expected_sha512
    assert metadata["path"] == installer.name and metadata["sha512"] == expected_sha512
    if any(resources.rglob(".env*", case_sensitive=False)):
        raise ValueError("Unexpected environment file in package resources")
    assert not list((resources / "config").glob("*.json*"))
    assert not (resources / "config").exists()
    assert not (resources / "core/auth.py").exists()
    assert not (resources / "python/Scripts").exists()
    for name in ("LICENSE", "NOTICE"):
        assert digest(resources / name) == digest(ROOT.parent / name), name
    ffmpeg_notice = resources / "licenses/ffmpeg"
    assert (ffmpeg_notice / "COPYING.LGPLv2.1").is_file()
    assert digest(ffmpeg_notice / "ffmpeg-9.0.3.tar.xz").hex() == (
        "ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da"
    )
    assert digest(ffmpeg_notice / "build-audio-ffmpeg.sh") == digest(ROOT / "scripts/build-audio-ffmpeg.sh")
    subprocess.run(
        [str(python), "-I", "-B", str(ROOT / "scripts/verify-audio-ffmpeg.py"),
         str(resources / "python/Lib/site-packages")],
        check=True,
    )
    verify_core_sources(ROOT / "core", resources / "core")
    for name in ("requirements-windows-py314.lock", "requirements-bootstrap.lock", "requirements.txt", "config.py",
                 "build/icon.ico", "build/tray-icon.ico", "build/icon-256.png"):
        assert digest(resources / name) == digest(ROOT / name), name
    icon = (resources / "build/icon.ico").read_bytes()
    executable = (folder / "win-unpacked/TranscribePro.exe").read_bytes()
    _, kind, count = struct.unpack_from("<HHH", icon)
    assert kind == 1 and count == 7
    for index in range(count):
        _, _, _, _, _, _, length, offset = struct.unpack_from("<BBBBHHII", icon, 6 + 16 * index)
        assert icon[offset:offset + length] in executable, "App EXE icon does not match bundled artwork"
    provenance = json.loads((resources / "native/bin/build-provenance.json").read_text(encoding="utf-8-sig"))
    for name in ("ApplicationLoopback", "AudioSessions"):
        assert digest(resources / f"native/bin/{name}.exe").hex().upper() == provenance["binaries"][name]

    asar_check = r"""
const a = require('@electron/asar');
const fs = require('node:fs');
const path = require('node:path');
const archive = process.argv[1];
const entries = a.listPackage(archive).map(p => p.replaceAll('\\', '/'));
if (entries.some(p => /(^|\/)\.env($|\.)/i.test(p))) throw Error('Bundled env file');
if (JSON.parse(a.extractFile(archive, 'package.json')).version !== process.argv[2]) throw Error('Version mismatch');
for (const dir of ['dist', 'dist-electron']) {
  for (const name of fs.readdirSync(path.join(process.argv[3], dir), { recursive: true })) {
    const local = path.join(process.argv[3], dir, name);
    if (fs.statSync(local).isFile() && !a.extractFile(archive, path.join(dir, name)).equals(fs.readFileSync(local))) throw Error(`Stale bundle: ${local}`);
  }
}
for (const entry of entries.filter(p => /^\/dist\/assets\/.*\.js$/.test(p))) {
  const source = a.extractFile(archive, path.normalize(entry.replace(/^\//, ''))).toString();
  if (/\/api\/(billing|auth)\/|lemonsqueezy\.com|VITE_CLOUD_BILLING_LIVE/.test(source)) throw Error('Bundled account or payment code');
}
"""
    subprocess.run(["node", "-e", asar_check, str(resources / "app.asar"), version, str(ROOT)], cwd=ROOT, check=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    profile = folder / "verification-profile"
    profile.mkdir(exist_ok=True)
    token = secrets.token_hex(32)
    env = {key: value for key, value in os.environ.items()
           if key.upper() in {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"}}
    env.update(TRANSCRIBEPRO_DATA_DIR=str(profile), TRANSCRIBEPRO_DAEMON_TOKEN=token,
               TRANSCRIBEPRO_DAEMON_PORT=str(port), PYTHON_DOTENV_DISABLED="1", PYTHONUNBUFFERED="1",
               PYTHON_KEYRING_BACKEND="keyring.backends.null.Keyring",
               CLOUDSDK_CONFIG=str(profile / "gcloud"))
    code = "import sys, runpy; sys.path.insert(0, sys.argv[1]); runpy.run_module('core.server', run_name='__main__')"
    headers = {"X-TranscribePro-Token": token}
    with (folder / "verification-daemon.log").open("wb") as log:
        process = subprocess.Popen([str(python), "-I", "-c", code, str(resources)], cwd=resources, env=env,
                                   stdout=log, stderr=log, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            with httpx.Client(base_url=f"http://127.0.0.1:{port}", timeout=2, trust_env=False) as client:
                deadline = time.monotonic() + 25
                while True:
                    if process.poll() is not None:
                        raise RuntimeError("Bundled daemon exited; see verification-daemon.log")
                    try:
                        response = client.get("/api/settings", headers=headers)
                        if response.status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                    if time.monotonic() >= deadline:
                        raise RuntimeError("Bundled daemon did not become ready")
                    time.sleep(0.2)
                assert client.get("/api/settings").status_code == 401
                for method, path in (("get", "/api/auth/profile"), ("post", "/api/auth/login"),
                                     ("post", "/api/billing/checkout"), ("get", "/api/billing/subscription")):
                    assert getattr(client, method)(path, headers=headers).status_code == 404, path
                assert client.get("/api/asr/local-status", headers=headers).status_code == 200
                usage = client.get("/api/tts/google-usage", headers=headers)
                assert usage.status_code == 200 and usage.json()["limit"] == 990_000
                preview = client.post("/api/tts/preview", headers=headers,
                                      json={"engine": "google", "language": "fr", "text": "Bonjour."})
                assert preview.status_code == 503 and "gcloud auth" in preview.json()["error"]
                assert client.post("/api/shutdown", headers=headers).status_code == 200
            assert process.wait(timeout=10) == 0
        finally:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=5)
    sha256 = digest(installer).hex()
    (folder / "SHA256SUMS.txt").write_text(f"{sha256}  {installer.name}\n", encoding="ascii")
    result = {"version": version, "installer": installer.name, "bytes": installer.stat().st_size,
              "sha256": sha256, "updater_metadata": "passed", "bundled_sources_and_native_hashes": "passed",
              "bundled_icon_assets_and_executable_frames": "passed",
              "authenticated_daemon_startup_and_shutdown": "passed", "signature": "not verified by this script"}
    result["byo_only_no_account_or_billing"] = "passed"
    result["google_tts_sdk_and_usage_api"] = "passed"
    result["project_license_notice_and_audio_ffmpeg"] = "passed"
    (folder / "verification.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
