"""Rebind the locked PyAV Windows extensions to our ABI-compatible audio-only DLLs."""

import base64
import csv
import hashlib
import importlib.metadata
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD_RECIPE = ROOT / "scripts/build-audio-ffmpeg.sh"
LIBRARIES = {"avcodec", "avdevice", "avfilter", "avformat", "avutil", "swresample", "swscale"}


def main(source, source_archive, build, target=ROOT / ".runtime/audio-ffmpeg-runtime"):
    wheel = importlib.metadata.distribution("av")
    installed = Path(wheel.locate_file(""))
    replacements = {}
    for dll in (installed / "av.libs").glob("*.dll"):
        match = re.fullmatch(r"([a-z]+)-([0-9]+)-[0-9a-f]{32}\.dll", dll.name)
        if match and match[1] in LIBRARIES:
            replacements[dll.name] = f"{match[1]}-{match[2]}.dll"
    if {name.split("-")[0] for name in replacements.values()} != LIBRARIES:
        raise RuntimeError("The locked PyAV wheel has an unexpected FFmpeg DLL layout")

    if not target.resolve().is_relative_to(ROOT) or target.is_symlink() or target.is_junction():
        raise RuntimeError("FFmpeg release staging path is outside the desktop workspace")
    with tempfile.TemporaryDirectory(dir=target.parent, prefix="audio-ffmpeg-stage-") as directory:
        stage = Path(directory) / "release"
        packages = stage / "site-packages"
        av_dir = packages / "av"
        dll_dir = packages / "av.libs"
        metadata = f"av-{wheel.version}.dist-info"
        shutil.copytree(installed / "av", av_dir, ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(installed / metadata, packages / metadata)
        dll_dir.mkdir()
        rebound = set()
        for extension in av_dir.rglob("*.pyd"):
            original = data = extension.read_bytes()
            for old, new in replacements.items():
                import_name = old.encode("ascii") + b"\0"
                if import_name in data:
                    # Preserve PE section offsets by shortening each DLL name in place.
                    data = data.replace(import_name, new.encode("ascii").ljust(len(import_name), b"\0"))
                    rebound.add(old)
            if data != original:
                extension.write_bytes(data)
        if rebound != replacements.keys():
            raise RuntimeError("Not all FFmpeg imports in PyAV were rebound")
        for name in replacements.values():
            shutil.copyfile(build / ("lib" + name.split("-")[0]) / name, dll_dir / name)

        record = packages / metadata / "RECORD"
        with record.open("w", encoding="utf-8", newline="") as output:
            writer = csv.writer(output)
            for file in sorted(packages.rglob("*")):
                if not file.is_file():
                    continue
                relative = file.relative_to(packages).as_posix()
                if file == record:
                    writer.writerow((relative, "", ""))
                else:
                    digest = base64.urlsafe_b64encode(hashlib.sha256(file.read_bytes()).digest()).decode().rstrip("=")
                    writer.writerow((relative, "sha256=" + digest, file.stat().st_size))

        subprocess.run(
            [sys.executable, "-I", "-B", str(ROOT / "scripts/verify-audio-ffmpeg.py"), str(packages)],
            check=True,
        )
        notices = stage / "licenses"
        notices.mkdir()
        for item in (source_archive, BUILD_RECIPE, source / "LICENSE.md",
                     source / "COPYING.LGPLv2.1", source / "COPYING.GPLv2"):
            shutil.copyfile(item, notices / item.name)
        (notices / "README.txt").write_text(
            f"FFmpeg {source_archive.name} (LGPL 2.1 or later) is dynamically linked through PyAV.\n"
            "The exact FFmpeg source archive and build recipe for these DLLs are in this folder.\n"
            "The binaries are in resources/python/Lib/site-packages/av.libs and can be replaced\n"
            "with interface-compatible DLLs. The PyAV extensions were relinked by changing\n"
            "their imported DLL names. PyAV's BSD license and attribution accompany the wheel.\n"
            "https://ffmpeg.org/legal.html\n",
            encoding="utf-8",
        )
        if target.exists():
            shutil.rmtree(target)
        # `Path.rename` between two directories on the same network share can
        # fail with WinError 5 even when both names live in one parent: the SMB
        # redirector refuses the directory rename while it still holds metadata
        # for the source. Copying the finished stage and removing it is slower
        # but works on local NTFS, SMB shares and cloud-synced folders alike.
        try:
            stage.rename(target)
        except OSError:
            shutil.copytree(stage, target)
            shutil.rmtree(stage, ignore_errors=True)


if __name__ == "__main__":
    main(*(Path(argument).resolve() for argument in sys.argv[1:]))
