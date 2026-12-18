#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ "$(uname -s):$(uname -m)" != "Darwin:x86_64" ]]; then
    echo "The Intel runtime must be built on an x86_64 Mac." >&2
    exit 1
fi

export MACOSX_DEPLOYMENT_TARGET=14.0
root=$PWD
cache="$root/.runtime/mac-x64"
mkdir -p "$cache"
work=$(mktemp -d /tmp/transcribepro-mac.XXXXXX)
trap 'rm -rf -- "$work"' EXIT

download() {
    local url="$1" file="$2" digest="$3"
    curl --fail --silent --show-error --location --retry 2 "$url" -o "$file"
    printf '%s  %s\n' "$digest" "$file" | shasum -a 256 -c -
}

python_archive=cpython-3.13.18+20261201-x86_64-apple-darwin-install_only_stripped.tar.gz
download "https://github.com/astral-sh/python-build-standalone/releases/download/20261201/$python_archive" \
    "$work/$python_archive" da5273ffab2c8ea9dcade58c3f9fbf9df8cc43c7838b7d1e65b0a00b8c2e4e06
tar -xzf "$work/$python_archive" -C "$work"
python="$work/python/bin/python3"

ffmpeg_archive=ffmpeg-9.0.3.tar.xz
download "https://ffmpeg.org/releases/$ffmpeg_archive" "$work/$ffmpeg_archive" \
    ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da
tar -xf "$work/$ffmpeg_archive" -C "$work"
mkdir "$work/ffmpeg-build"
(
    cd "$work/ffmpeg-build"
    sh "$root/scripts/build-audio-ffmpeg.sh" "$work/ffmpeg-9.0.3" "$(sysctl -n hw.ncpu)" \
        --arch=x86_64 --prefix="$work/ffmpeg"
    make install
)

av_archive="$work/av-19.0.2.tar.gz"
download 'https://files.pythonhosted.org/packages/23/01/76b6bf563fe907597cf58f10d10168e93fe588b6db9f2658db87e87efa7e/av-19.0.2.tar.gz' \
    "$av_archive" bebbc52598886480f4d861c575dc2b020785d6c04e1308680ddcc545e1b94c66
"$python" -I -m venv "$work/build-venv"
build_python="$work/build-venv/bin/python"
"$build_python" -I -m pip --isolated install 'delocate==0.13.0'
PKG_CONFIG_PATH="$work/ffmpeg/lib/pkgconfig" "$build_python" -I -m pip --isolated wheel \
    --no-deps --wheel-dir "$work/raw-wheel" "$av_archive"
(
    # delocate uses the installed library paths to copy and rebind the shared libraries.
    "$work/build-venv/bin/delocate-wheel" --require-archs x86_64 -w "$work/wheel" "$work"/raw-wheel/*.whl
)

# Apply the reviewed Windows version pins where they also resolve on macOS.
# ONNX Runtime 1.23.2 is the last upstream Intel macOS wheel and supports
# CPython 3.13. Keep this platform-specific constraint isolated to Intel.
sed -E 's/ --hash=sha256:[0-9a-f]{64}$//; s/^onnxruntime==1\.30\.0$/onnxruntime==1.23.2/' requirements-windows-py314.lock > "$work/constraints.txt"
# cryptography 51 does not publish an Intel macOS wheel. Build the pinned
# source distribution against the runner's OpenSSL installation.
export OPENSSL_DIR="$(brew --prefix openssl@3)"
command -v rustc >/dev/null
test -d "$OPENSSL_DIR"
"$python" -I -m pip --isolated install --only-binary=:all: --no-binary=zhconv,cryptography \
    -c "$work/constraints.txt" -r requirements.txt "$work"/wheel/*.whl
"$python" -I -m pip check
"$python" -I -B -c '
import av, faster_whisper, sounddevice, sherpa_onnx
from google.cloud import texttospeech
assert av.ffmpeg_version_info == "9.0.3" and av.Codec("mp3", "r").type == "audio"
assert not ({"libx264", "libx265", "h264", "hevc"} & av.codecs_available)
'

mkdir "$work/licenses"
cp "$work/$ffmpeg_archive" "$root/scripts/build-audio-ffmpeg.sh" "$work/licenses/"
cp "$work/ffmpeg-9.0.3/"{COPYING.LGPLv2.1,COPYING.GPLv2,LICENSE.md} "$work/licenses/"
printf '%s\n' 'FFmpeg 9.0.3 is dynamically linked through PyAV under LGPL 2.1 or later.' \
    'This directory contains the matching source and shared-library build recipe.' > "$work/licenses/README.txt"
cp "$work/ffmpeg-build/ffbuild/config.mak" "$work/licenses/FFmpeg-build-config.txt"

for item in python licenses; do
    if [ -e "$cache/$item" ]; then mv "$cache/$item" "$work/previous-$item"; fi
    mv "$work/$item" "$cache/$item"
done
echo "Intel runtime prepared at $cache/python"
