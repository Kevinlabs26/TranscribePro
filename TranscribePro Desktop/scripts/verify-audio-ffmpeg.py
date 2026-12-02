"""Verify the shipped PyAV loads the independent audio-only FFmpeg DLLs."""

import ctypes
import importlib
import sys
from pathlib import Path

packages = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(packages))

import av
from faster_whisper import WhisperModel

assert Path(av.__file__).is_relative_to(packages), "PyAV loaded outside the checked runtime"
assert av.Codec("mp3", "r").type == "audio"
assert not ({"libx264", "libx265", "h264", "hevc"} & av.codecs_available)
for file in (packages / "av").rglob("*.pyd"):
    module, _, _ = file.name.partition(".")
    importlib.import_module(".".join((*file.parent.relative_to(packages).parts, module)))

dll_dir = packages / "av.libs"
libraries = sorted(dll_dir.glob("*.dll"))
assert len(libraries) == 7
codec = ctypes.CDLL(str(next(dll_dir.glob("avcodec-*.dll"))))
codec.avcodec_license.restype = ctypes.c_char_p
codec.avcodec_configuration.restype = ctypes.c_char_p
assert codec.avcodec_license().decode() == "LGPL version 2.1 or later"
flags = codec.avcodec_configuration().decode()
assert "--disable-everything" in flags and "--enable-shared" in flags
assert not any(flag in flags for flag in ("--enable-gpl", "--enable-nonfree", "--enable-libx"))
assert av.ffmpeg_version_info == "9.0.3"
print(f"Verified FFmpeg {av.ffmpeg_version_info}, LGPL 2.1+, shared audio DLLs and PyAV extensions.")
