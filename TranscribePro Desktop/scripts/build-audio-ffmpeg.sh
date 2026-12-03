#!/bin/sh
set -eu

# Run from a build directory with GNU Make and the platform compiler on PATH.
source_dir=$1
jobs=$2
shift 2
if [ "$#" -eq 0 ]; then
    set -- --target-os=mingw32 --arch=x86_64
fi

"$source_dir/configure" \
    "$@" \
    --enable-shared --disable-static --disable-programs --disable-doc \
    --disable-everything --disable-autodetect --disable-network --disable-x86asm \
    --enable-protocol=file,pipe \
    --enable-demuxer=aac,aiff,asf,flac,matroska,mov,mp3,ogg,wav,wv \
    --enable-decoder=aac,aac_latm,ac3,alac,flac,mp2,mp3,mp3float,opus,pcm_alaw,pcm_mulaw,pcm_f32le,pcm_f64le,pcm_s16be,pcm_s16le,pcm_s24be,pcm_s24le,pcm_s32be,pcm_s32le,pcm_u8,vorbis,wavpack,wmav1,wmav2 \
    --enable-parser=aac,ac3,flac,mpegaudio,opus,vorbis \
    --enable-filter=abuffer,abuffersink,aformat,aresample

make -j"$jobs"
