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

    /** A line for each timed press heard since the last call: when it was handed over and when it was heard, both from the landing. */
    std::string takePresses();
    std::string describe();

private:
    static aaudio_data_callback_result_t onData(AAudioStream* stream, void* self, void* out, int32_t frames);
    static void onError(AAudioStream* stream, void* self, aaudio_result_t error);
    void openLocked(int32_t device);
    void closeLocked();
    std::string describeLocked();
    std::string takePressesLocked();
    void timePresses(AAudioStream* stream);
    std::string describeRun() const;

    const int32_t sampleRate;
    std::mutex streamLock;
    AAudioStream* stream = nullptr;
    int32_t device = 0;
    aaudio_result_t lastError = AAUDIO_OK;

    /** Kept for the streams to come. */
    KeySoundDepth depth;
    int32_t underrunsSeen = 0;
    /** Whether the last frames handed over could be heard. */
    bool sounding = false;

    // What the log says of a stream. The audio thread's while it runs.
    /** A moment the output ran dry in a sound, or got shallower; `bursts` from then on. */
    struct Moment { int64_t frame; bool dry; double workMillis, sinceLastMillis; int32_t bursts; };
    static constexpr int MOST_MOMENTS = 40;
    Moment moments[MOST_MOMENTS];
    /** All of them, of which the first MOST_MOMENTS are kept. */
    int32_t momentCount = 0;
    int32_t dryInSilence = 0;
    /** How often a callback took how many tenths of a millisecond; the last stands for all beyond. */
    int32_t workTenths[200] = {};
    double mostWorkMillis = 0;
    /** Callbacks that took longer than what they made lasts. */
    int32_t tooSlow = 0;
    /** The callback thread's, SCHED_FIFO (1) where Android lets it go before everything else. */
    int32_t scheduling = -1;
    int64_t lastCalledNanos = 0;
    double lastWorkMillis = 0;

    /** Presses played but not heard yet, the oldest first, and those heard. */
    static constexpr uint32_t PRESSES = 256;
    struct Press { double playerMillis, heardMillis; };
    KeyVoiceStart waiting[PRESSES];
    uint32_t waitingFrom = 0, waitingTo = 0;
    Press presses[PRESSES];
    std::atomic<uint32_t> pressesWritten{0}, pressesRead{0};
};
