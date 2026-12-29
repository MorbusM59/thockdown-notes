#include "keySoundStream.h"

#include <android/log.h>
#include <dlfcn.h>

#include <algorithm>
#include <cstdio>
#include <thread>

#define LOG(...) __android_log_print(ANDROID_LOG_INFO, "ThockdownKeys", __VA_ARGS__)

namespace {
/** -60 dB: a gap in anything quieter is not heard. */
constexpr float AUDIBLE = 0.001f;

bool audible(const float* out, int32_t samples) {
    return std::any_of(out, out + samples, [](float value) { return value > AUDIBLE || value < -AUDIBLE; });
}

/** One entry each: Android cuts a long one off. */
void logLines(const std::string& lines) {
    for (size_t from = 0, to; (to = lines.find('\n', from)) != std::string::npos; from = to + 1) LOG("%s", lines.substr(from, to - from).c_str());
}
}

aaudio_data_callback_result_t KeySoundStream::onData(AAudioStream* stream, void* self, void* out, int32_t frames) {
    auto& keys = *static_cast<KeySoundStream*>(self);
    const int64_t written = AAudioStream_getFramesWritten(stream);
    keys.streamStart.store(keys.engine.framesRendered() - written, std::memory_order_relaxed);
    keys.engine.render(static_cast<float*>(out), frames);

    // What ran dry is what was handed over before.
    const int32_t underruns = AAudioStream_getXRunCount(stream);
    const bool ranDry = underruns != keys.underrunsSeen;
    keys.underrunsSeen = underruns;
    if (keys.depth.played(written, frames, ranDry, keys.sounding)) {
        AAudioStream_setBufferSizeInFrames(stream, keys.depth.bursts() * AAudioStream_getFramesPerBurst(stream));
    }
    keys.sounding = audible(static_cast<float*>(out), 2 * frames);
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

void KeySoundStream::onError(AAudioStream* failed, void* self, aaudio_result_t error) {
    // The device went away. A stream may not be closed from its own callback.
    std::thread([failed, error, keys = static_cast<KeySoundStream*>(self)] {
        std::lock_guard<std::mutex> lock(keys->streamLock);
        if (keys->stream != failed) return;
        LOG("lost: %s", AAudio_convertResultToText(error));
        keys->closeLocked();
        // Fails where the device itself is gone: KeySounds names the next.
        keys->openLocked(keys->device);
    }).detach();
}

void KeySoundStream::open(int32_t id) {
    std::lock_guard<std::mutex> lock(streamLock);
    if (stream != nullptr && device == id) return;
    closeLocked();
    openLocked(id);
}

void KeySoundStream::close() {
    std::lock_guard<std::mutex> lock(streamLock);
    closeLocked();
}

void KeySoundStream::closeLocked() {
    if (stream == nullptr) return;
    const std::string presses = takePressesLocked();
    const int32_t underruns = AAudioStream_getXRunCount(stream);
    AAudioStream_requestStop(stream);
    // Its last callback may still be running, and the next stream renders the same engine.
    aaudio_stream_state_t state = AAUDIO_STREAM_STATE_UNINITIALIZED;
    AAudioStream_waitForStateChange(stream, AAUDIO_STREAM_STATE_STOPPING, &state, 500'000'000);
    AAudioStream_close(stream);
    stream = nullptr;
    LOG("closed after %d underruns, %d of them in silence, %d bursts deep", underruns, depth.dryInSilence(), depth.bursts());
    for (int32_t i = 0; i < depth.changeCount(); i++) {
        LOG("%d bursts from %.1f s", depth.changes()[i].bursts, double(depth.changes()[i].frame) / sampleRate);
    }
    logLines(presses);
}

void KeySoundStream::openLocked(int32_t id) {
    device = id;
    AAudioStreamBuilder* builder = nullptr;
    lastError = AAudio_createStreamBuilder(&builder);
    if (lastError != AAUDIO_OK) return;
    AAudioStreamBuilder_setDirection(builder, AAUDIO_DIRECTION_OUTPUT);
    AAudioStreamBuilder_setPerformanceMode(builder, AAUDIO_PERFORMANCE_MODE_LOW_LATENCY);
    // Past Android's mixer where the phone allows it; shared, which is what it falls back to, elsewhere.
    AAudioStreamBuilder_setSharingMode(builder, AAUDIO_SHARING_MODE_EXCLUSIVE);
    AAudioStreamBuilder_setDeviceId(builder, id);
    AAudioStreamBuilder_setSampleRate(builder, sampleRate);
    AAudioStreamBuilder_setChannelCount(builder, 2);
    AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_FLOAT);
    AAudioStreamBuilder_setDataCallback(builder, onData, this);
    AAudioStreamBuilder_setErrorCallback(builder, onError, this);
    AAudioStream* opened = nullptr;
    lastError = AAudioStreamBuilder_openStream(builder, &opened);
    AAudioStreamBuilder_delete(builder);
    if (lastError != AAUDIO_OK) {
        LOG("not opened: %s", AAudio_convertResultToText(lastError));
        return;
    }
    // What a stream that ended was still playing is not heard by the next, nor a press made while there was none.
    engine.silence();
    underrunsSeen = 0;
    sounding = false;
    depth.open();
    AAudioStream_setBufferSizeInFrames(opened, depth.bursts() * AAudioStream_getFramesPerBurst(opened));
    stream = opened;
    lastError = AAudioStream_requestStart(opened);
    if (lastError != AAUDIO_OK) closeLocked();
    LOG("opened: %s", describeLocked().c_str());
}

std::string KeySoundStream::describe() {
    std::lock_guard<std::mutex> lock(streamLock);
    return describeLocked();
}

std::string KeySoundStream::describeLocked() {
    if (stream == nullptr) return lastError == AAUDIO_OK ? "closed" : AAudio_convertResultToText(lastError);
    // Not among the functions an app is offered, but there wherever such a stream is.
    using IsMMap = bool (*)(AAudioStream*);
    static const IsMMap isMMap = reinterpret_cast<IsMMap>(dlsym(RTLD_DEFAULT, "AAudioStream_isMMapUsed"));
    char text[256];
    std::snprintf(text, sizeof text, "device %d, %s, %s, %s, burst %d, buffer %d, %d Hz, %d underruns",
        AAudioStream_getDeviceId(stream),
        isMMap == nullptr ? "direct unknown" : isMMap(stream) ? "direct" : "mixed by Android",
        AAudioStream_getSharingMode(stream) == AAUDIO_SHARING_MODE_EXCLUSIVE ? "exclusive" : "shared",
        AAudioStream_getPerformanceMode(stream) == AAUDIO_PERFORMANCE_MODE_LOW_LATENCY ? "low latency" : "NOT low latency",
        AAudioStream_getFramesPerBurst(stream), AAudioStream_getBufferSizeInFrames(stream),
        AAudioStream_getSampleRate(stream), AAudioStream_getXRunCount(stream));
    return text;
}

std::string KeySoundStream::takePresses() {
    std::lock_guard<std::mutex> lock(streamLock);
    return takePressesLocked();
}

std::string KeySoundStream::takePressesLocked() {
    std::string lines;
    int64_t frame = 0, nanos = 0;
    const bool timed = stream != nullptr && AAudioStream_getTimestamp(stream, CLOCK_MONOTONIC, &frame, &nanos) == AAUDIO_OK;
    KeyVoiceStart start;
    while (engine.takeStart(&start)) {
        char line[96];
        const double handed = double(start.playedNanos - start.pressedNanos) / 1e6;
        if (timed) {
            const int64_t at = start.frame - streamStart.load(std::memory_order_relaxed);
            const double heard = (double(nanos - start.pressedNanos) + double(at - frame) * 1e9 / sampleRate) / 1e6;
            std::snprintf(line, sizeof line, "touch, player %.1f ms, heard %.1f ms\n", handed, heard);
        } else {
            std::snprintf(line, sizeof line, "touch, player %.1f ms, not heard\n", handed);
        }
        lines += line;
    }
    return lines;
}
