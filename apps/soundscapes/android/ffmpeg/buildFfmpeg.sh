#!/usr/bin/env bash
# Builds the app's FFmpeg: static libraries with ONLY the demuxers and
# decoders of the formats the phone's own decoders cannot read (WMA, ALAC,
# AIFF, APE, WavPack, Musepack, DSD as DSF and DFF, TTA), plus the sample
# converter, for each ABI the app ships. Linked into libsongfallback.so
# (app/src/main/cpp/CMakeLists.txt). Nothing else of FFmpeg is built: no
# programs, no filters, no network, no encoders, no video.
#
# Needs the Android NDK ($ANDROID_NDK_HOME, or $ANDROID_NDK_LATEST_HOME as
# on GitHub's runners). Writes apps/soundscapes/android/ffmpeg/out/<abi>/
# {include,lib}. CI caches that folder keyed on this file's hash, so a
# change here is a rebuild and nothing else is.
#
# FFmpeg is LGPL 2.1+ as configured here (no --enable-gpl): compatible with
# the app's GPL-3.0. Its licence goes into the app's third-party notices.
set -euo pipefail

FFMPEG_VERSION=7.1.1
# The source archive's sha256, checked before anything is built from it.
FFMPEG_SHA256=733984395e0dbbe5c046abda2dc49a5544e7e0e1e2366bba849222ae9e3a03b1
API=26
ABIS="${ABIS:-arm64-v8a armeabi-v7a x86_64}"

here="$(cd "$(dirname "$0")" && pwd)"
ndk="${ANDROID_NDK_HOME:-${ANDROID_NDK_LATEST_HOME:-}}"
[ -d "$ndk" ] || { echo "No Android NDK: set ANDROID_NDK_HOME" >&2; exit 1; }
toolchain="$ndk/toolchains/llvm/prebuilt/linux-x86_64"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
curl -fsSL "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" -o "$work/ffmpeg.tar.xz"
actual="$(sha256sum "$work/ffmpeg.tar.xz" | cut -d' ' -f1)"
if [ -z "$FFMPEG_SHA256" ]; then
  echo "::warning::ffmpeg-$FFMPEG_VERSION.tar.xz is not pinned yet: sha256 $actual"
elif [ "$actual" != "$FFMPEG_SHA256" ]; then
  echo "ffmpeg-$FFMPEG_VERSION.tar.xz: sha256 $actual, expected $FFMPEG_SHA256" >&2
  exit 1
fi
tar -xJf "$work/ffmpeg.tar.xz" -C "$work"
source="$work/ffmpeg-$FFMPEG_VERSION"

DECODERS="wmav1 wmav2 wmapro wmalossless alac ape wavpack mpc7 mpc8 tta \
  dsd_lsbf dsd_msbf dsd_lsbf_planar dsd_msbf_planar \
  pcm_s8 pcm_u8 pcm_s16be pcm_s16le pcm_s24be pcm_s24le pcm_s32be pcm_s32le pcm_f32be pcm_f32le pcm_f64be pcm_f64le \
  pcm_alaw pcm_mulaw"
DEMUXERS="asf mov aiff ape wv mpc mpc8 dsf iff tta"

for abi in $ABIS; do
  case "$abi" in
    arm64-v8a) arch=aarch64; cpu=armv8-a; triple=aarch64-linux-android ;;
    armeabi-v7a) arch=arm; cpu=armv7-a; triple=armv7a-linux-androideabi ;;
    x86_64) arch=x86_64; cpu=x86-64; triple=x86_64-linux-android ;;
    *) echo "Unknown ABI $abi" >&2; exit 1 ;;
  esac
  out="$here/out/$abi"
  rm -rf "$out"
  build="$work/build-$abi"
  mkdir -p "$build"
  flags=()
  for decoder in $DECODERS; do flags+=("--enable-decoder=$decoder"); done
  for demuxer in $DEMUXERS; do flags+=("--enable-demuxer=$demuxer"); done
  (
    cd "$build"
    "$source/configure" \
      --prefix="$out" \
      --target-os=android --arch="$arch" --cpu="$cpu" --enable-cross-compile \
      --cc="$toolchain/bin/$triple$API-clang" --cxx="$toolchain/bin/$triple$API-clang++" \
      --ar="$toolchain/bin/llvm-ar" --nm="$toolchain/bin/llvm-nm" --ranlib="$toolchain/bin/llvm-ranlib" \
      --strip="$toolchain/bin/llvm-strip" \
      --enable-static --disable-shared --enable-pic \
      --disable-programs --disable-doc --disable-avdevice --disable-avfilter --disable-swscale \
      --disable-network --disable-autodetect --disable-everything --disable-debug \
      --disable-x86asm \
      --enable-avcodec --enable-avformat --enable-swresample --enable-avutil \
      "${flags[@]}" \
      --extra-cflags="-O2 -ffunction-sections -fdata-sections" >/dev/null
    make -j"$(nproc)" >/dev/null
    make install >/dev/null
  )
  echo "$abi: $(du -sh "$out/lib" | cut -f1)"
done
