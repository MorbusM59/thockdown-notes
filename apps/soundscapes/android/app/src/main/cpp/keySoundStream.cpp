#include "keySoundStream.h"

#include <android/log.h>
#include <dlfcn.h>
#include <sched.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <iterator>
#include <thread>

#define LOG(...) __android_log_print(ANDROID_LOG_INFO, "ThockdownKeys", __VA_ARGS__)

namespace {
/** -60 dB: a gap in anything quieter is not heard. */
constexpr float AUDIBLE = 0.001f;

bool audible(const float* out, int32_t samples) {
    return std::any_of(out, out + samples, [](float value) { return value > AUDIBLE || value < -AUDIBLE; });
}

int64_t nowNanos() {
    // CLOCK_MONOTONIC, as the timestamps are.
    return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

/** One entry each: Android cuts a long one off. */
void logLines(const std::string& lines) {
    for (size_t from = 0, to; (to = lines.find('\n', from)) != std::string::npos; from = to + 1) LOG("%s", lines.substr(from, to - from).c_str());
}
}

aaudio_data_callback_result_t KeySoundStream::onData(AAudioStream* stream, void* self, void* out, int32_t frames) {
    auto& keys = *static_cast<KeySoundStream*>(self);
    const int64_t called = nowNanos();
    const int64_t written = AAudioStream_getFramesWritten(stream);
    // What ran dry is what was handed over before.
    const int32_t underruns = AAudioStream_getXRunCount(stream);
    const bool ranDry = underruns != keys.underrunsSeen;
    keys.underrunsSeen = underruns;
    const bool changed = keys.depth.played(frames, ranDry, keys.sounding);
    if (changed) AAudioStream_setBufferSizeInFrames(stream, keys.depth.bursts() * AAudioStream_getFramesPerBurst(stream));
    if (ranDry && !keys.sounding) {
        keys.dryInSilence++;
    } else if (ranDry || changed) {
        if (keys.momentCount < MOST_MOMENTS) keys.moments[keys.momentCount] = {written, ranDry, keys.lastWorkMillis, double(called - keys.lastCalledNanos) / 1e6, keys.depth.bursts()};
        keys.momentCount++;
    }

    // The engine counts on through every stream, a stream from 0.
    const int64_t streamStart = keys.engine.framesRendered() - written;
    keys.engine.render(static_cast<float*>(out), frames);
    keys.sounding = audible(static_cast<float*>(out), 2 * frames);
    KeyVoiceStart start;
    while (keys.waitingTo - keys.waitingFrom < PRESSES && keys.engine.takeStart(&start)) {
        start.frame -= streamStart;
        keys.waiting[keys.waitingTo++ % PRESSES] = start;
    }
    keys.timePresses(stream);

    keys.lastCalledNanos = called;
    keys.lastWorkMillis = double(nowNanos() - called) / 1e6;
    keys.workTenths[std::min(size_t(keys.lastWorkMillis * 10), std::size(keys.workTenths) - 1)]++;
    keys.mostWorkMillis = std::max(keys.mostWorkMillis, keys.lastWorkMillis);
    if (keys.lastWorkMillis * keys.sampleRate > frames * 1000.0) keys.tooSlow++;
    if (keys.scheduling < 0) keys.scheduling = sched_getscheduler(0);
    return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

/** By what the device says as it plays them: an output that ran dry since would put them later than they were. */
void KeySoundStream::timePresses(AAudioStream* stream) {
    if (waitingFrom == waitingTo) return;
    int64_t frame = 0, nanos = 0;
    if (AAudioStream_getTimestamp(stream, CLOCK_MONOTONIC, &frame, &nanos) != AAUDIO_OK) return;
    for (; waitingFrom != waitingTo && waiting[waitingFrom % PRESSES].frame <= frame; waitingFrom++) {
        const KeyVoiceStart& start = waiting[waitingFrom % PRESSES];
        const uint32_t at = pressesWritten.load(std::memory_order_relaxed);
        if (at - pressesRead.load(std::memory_order_acquire) == PRESSES) continue;
        const double heard = double(nanos - start.pressedNanos) - double(frame - start.frame) * 1e9 / sampleRate;
        presses[at % PRESSES] = {double(start.playedNanos - start.pressedNanos) / 1e6, heard / 1e6};
        pressesWritten.store(at + 1, std::memory_order_release);
    }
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
    const int32_t underruns = AAudioStream_getXRunCount(stream);
    AAudioStream_requestStop(stream);
    // Its last callback may still be running, and the next stream renders the same engine.
    aaudio_stream_state_t state = AAUDIO_STREAM_STATE_UNINITIALIZED;
    AAudioStream_waitForStateChange(stream, AAUDIO_STREAM_STATE_STOPPING, &state, 500'000'000);
    AAudioStream_close(stream);
    stream = nullptr;
    LOG("closed after %d underruns, %d of them in silence, %d bursts deep", underruns, dryInSilence, depth.bursts());
    logLines(describeRun());
    logLines(takePressesLocked());
    if (waitingFrom != waitingTo) LOG("%u presses not heard before it closed", waitingTo - waitingFrom);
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
    momentCount = dryInSilence = 0;
    std::fill(std::begin(workTenths), std::end(workTenths), 0);
    lastCalledNanos = nowNanos();
    lastWorkMillis = mostWorkMillis = 0;
    tooSlow = 0;
    scheduling = -1;
    // Nor is one timed that the last stream did not get to play.
    waitingFrom = waitingTo;
    for (KeyVoiceStart start; engine.takeStart(&start);) {}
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
    uint32_t at = pressesRead.load(std::memory_order_relaxed);
    for (const uint32_t end = pressesWritten.load(std::memory_order_acquire); at != end; at++) {
        char line[96];
        std::snprintf(line, sizeof line, "touch, player %.1f ms, heard %.1f ms\n", presses[at % PRESSES].playerMillis, presses[at % PRESSES].heardMillis);
        lines += line;
    }
    pressesRead.store(at, std::memory_order_release);
    return lines;
}

/** How the stream that has just ended fared: what a callback took, and each moment it ran dry in a sound or got shallower. */
std::string KeySoundStream::describeRun() const {
    int64_t calls = 0, counted = 0;
    for (const int32_t count : workTenths) calls += count;
    double median = 0, nearlyAll = 0;
    for (size_t i = 0; i < std::size(workTenths); i++) {
        if (workTenths[i] == 0) continue;
        const double until = double(i + 1) / 10;
        if (counted * 2 < calls) median = until;
        if (counted * 100 < calls * 99) nearlyAll = until;
        counted += workTenths[i];
    }
    char line[192];
    std::snprintf(line, sizeof line, "%lld callbacks (scheduling %d): half within %.1f ms, 99%% within %.1f ms, the slowest %.1f ms, %d too slow\n",
        static_cast<long long>(calls), scheduling, median, nearlyAll, mostWorkMillis, tooSlow);
    std::string lines = line;
    for (int32_t i = 0; i < std::min(momentCount, MOST_MOMENTS); i++) {
        const Moment& moment = moments[i];
        std::snprintf(line, sizeof line, "%.2f s: %s, now %d bursts deep; the callback before took %.1f ms, this one began %.1f ms after it did\n",
            double(moment.frame) / sampleRate, moment.dry ? "ran dry" : "held", moment.bursts, moment.workMillis, moment.sinceLastMillis);
        lines += line;
    }
    if (momentCount > MOST_MOMENTS) lines += "and " + std::to_string(momentCount - MOST_MOMENTS) + " more such moments\n";
    return lines;
}
