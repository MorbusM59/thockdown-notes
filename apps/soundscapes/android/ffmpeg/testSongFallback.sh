#!/usr/bin/env bash
# Checks the fallback decoder's seek property on the host, against the
# system's FFmpeg libraries (Debian/Ubuntu: libavformat-dev libavcodec-dev
# libswresample-dev, and the ffmpeg command to write the test files): for
# every format it can be given, reading from a seek equals the whole-file
# decode from the same frame. APE and Musepack have no encoder in FFmpeg and
# are not covered here; DSD is written by makeDsf.py.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cpp="$here/../app/src/main/cpp"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
gcc -O2 -I"$cpp" -o "$work/seekTest" "$here/songFallbackSeekTest.c" "$cpp/songFallback.c" \
  $(pkg-config --cflags --libs libavformat libavcodec libswresample libavutil)
ffmpeg -v error -f lavfi -i "sine=f=440:d=20,aformat=s16" -f lavfi -i "anoisesrc=d=20:a=0.3:r=44100" \
  -filter_complex "[0][1]amix=2,pan=stereo|c0=c0|c1=0.5*c0" -ar 44100 "$work/src.wav"
ffmpeg -v error -i "$work/src.wav" -c:a wmav2 -b:a 192k "$work/t.wma"
ffmpeg -v error -i "$work/src.wav" -c:a alac "$work/t.m4a"
ffmpeg -v error -i "$work/src.wav" -c:a pcm_s16be "$work/t.aiff"
ffmpeg -v error -i "$work/src.wav" -c:a wavpack "$work/t.wv"
ffmpeg -v error -i "$work/src.wav" -c:a tta "$work/t.tta"
python3 -I "$here/makeDsf.py" "$work/t.dsf" 6
status=0
for file in "$work"/t.*; do
  "$work/seekTest" "$file" 8 | tail -1 || status=1
done
exit $status
