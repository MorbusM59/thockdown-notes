# libsongfallback.so: songFallback.c over the app's own FFmpeg build
# (apps/soundscapes/android/ffmpeg/buildFfmpeg.sh, which must have run for
# this ABI first).
cmake_minimum_required(VERSION 3.22.1)
project(songfallback C)

set(FFMPEG ${CMAKE_CURRENT_SOURCE_DIR}/../../../../ffmpeg/out/${ANDROID_ABI})
if(NOT EXISTS ${FFMPEG}/lib/libavformat.a)
  message(FATAL_ERROR "No FFmpeg for ${ANDROID_ABI}: run apps/soundscapes/android/ffmpeg/buildFfmpeg.sh")
endif()

add_library(songfallback SHARED songFallback.c songFallbackJni.c)
target_include_directories(songfallback PRIVATE ${FFMPEG}/include)
target_compile_options(songfallback PRIVATE -O2 -Wall -ffunction-sections -fdata-sections)
# Static libraries in dependency order; unused sections dropped, symbols other than the JNI entry points hidden.
target_link_libraries(songfallback
  ${FFMPEG}/lib/libavformat.a
  ${FFMPEG}/lib/libavcodec.a
  ${FFMPEG}/lib/libswresample.a
  ${FFMPEG}/lib/libavutil.a
  m)
target_link_options(songfallback PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384)
