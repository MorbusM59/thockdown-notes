/**
 * The keystroke sounds' own way out of the phone: one low-latency AAudio
 * stream rendered by a KeySoundEngine, beside the music's output
 * (AudioOutput.java), which holds seconds of sound to spare the battery. It
 * runs while the keyboard is on screen, silence included: a stream that has to
 * start first is heard tens of milliseconds late.
 */
#pragma once

#include <aaudio/AAudio.h>

#include <atomic>
#include <mutex>
#include <string>

#include "keySoundDepth.h"
#include "keySoundEngine.h"

class KeySoundStream {
public:
    explicit KeySoundStream(int32_t sampleRate) : engine(sampleRate), sampleRate(sampleRate), depth(sampleRate) {}

    KeySoundEngine engine;

    /** Plays on the device `id` (AudioDeviceInfo's, 0 for the system's choice); a stream open on another is closed first. Blocks for tens of milliseconds. */
    void open(int32_t device);
    void close();

    /** A line for each timed press since the last call: when it was handed over and when it is heard, both from the landing. */
    std::string takePresses();
    std::string describe();

private:
    static aaudio_data_callback_result_t onData(AAudioStream* stream, void* self, void* out, int32_t frames);
    static void onError(AAudioStream* stream, void* self, aaudio_result_t error);
    void openLocked(int32_t device);
    void closeLocked();
    std::string describeLocked();
    std::string takePressesLocked();

    const int32_t sampleRate;
    std::mutex streamLock;
    AAudioStream* stream = nullptr;
    int32_t device = 0;
    aaudio_result_t lastError = AAUDIO_OK;

    /** The engine's frame that is the stream's frame 0. */
    std::atomic<int64_t> streamStart{0};
    /** Kept for the streams to come. */
    KeySoundDepth depth;
    int32_t underrunsSeen = 0;
    /** Whether the last frames handed over could be heard. */
    bool sounding = false;
};
