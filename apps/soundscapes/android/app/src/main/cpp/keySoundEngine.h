/**
 * THE KEYSTROKE SOUNDS ON THE PHONE: plays the voices the page works out
 * (packages/keystrokes/keystrokeVoice.ts), as the browser plays them on the
 * desktop (webKeystrokeOutput.ts). Same graph: every strike a sample read at
 * its rate with linear interpolation, a gain, a stereo panner per voice, a dry
 * path and a reverb send (convolution, then a lowpass), one volume. Checked
 * against the browser by apps/soundscapes/src/keySoundEngine.test.ts, which
 * builds this file for the machine it runs on: nothing here is Android's.
 *
 * `render` is the audio thread's. It never allocates, locks or waits; what the
 * other threads want of it comes in through a ring, atomics and one pointer.
 * They may call anything else, each method from any thread.
 */
#pragma once

#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <vector>

/** One sample played once. */
struct KeyStrike {
    int32_t sample;   // as counted by addSample
    bool reverse;
    bool flip;        // left and right swapped
    float rate;
    float gain;
    float delaySec;
};

struct KeyVoice {
    static constexpr int MAX_STRIKES = 24;
    float pan = 0;    // -1 left .. 1 right
    int32_t count = 0;
    KeyStrike strikes[MAX_STRIKES];
    /** When the thumb landed, in the clock of `KeySoundStream`'s timestamps; 0 for a voice nobody times. */
    int64_t pressedNanos = 0;
};

/** The frame a timed voice began at, for whoever knows when that frame is heard. */
struct KeyVoiceStart {
    int64_t pressedNanos;
    int64_t playedNanos;   // when `play` was called
    int64_t frame;
};

class KeyReverb;

class KeySoundEngine {
public:
    explicit KeySoundEngine(int32_t sampleRate);
    ~KeySoundEngine();

    /** The bytes of a WAV file (16 bit or float, mono or stereo); returns the sample's number, -1 for any other file. Before the first `render` only. */
    int32_t addSample(const uint8_t* wav, size_t size);

    void setVolume(float gain);
    /** Both 0..1; the room is worked out here, on the caller's thread, and taken over by the next `render`. */
    void setReverb(float strength, float space);
    void play(const KeyVoice& voice);

    /** `frames` of interleaved stereo. */
    void render(float* out, int32_t frames);

    /** Forgets everything played so far, for an output that starts anew. Only while nothing renders. */
    void silence();

    /** On the audio thread: how many frames it has rendered. */
    int64_t framesRendered() const { return rendered; }

    /** The oldest start not yet taken; false when there is none. One caller at a time. */
    bool takeStart(KeyVoiceStart* start);

private:
    struct Sample { std::vector<float> stereo; int32_t frames; };
    struct Playing {
        const Sample* sample;
        double position;
        double rate;
        int32_t wait;
        bool reverse;
        // What each side of the sample adds to each side heard: strike gain, flip and pan in one.
        float leftToLeft, leftToRight, rightToLeft, rightToRight;
    };
    struct Command { KeyVoice voice; int64_t playedNanos; };

    static constexpr uint32_t RING = 64;
    static constexpr int MAX_PLAYING = 192;

    void begin(const Command& command);
    void renderVoices(float* out, int32_t frames);
    void limit(float* out, int32_t frames);

    const int32_t sampleRate;
    std::vector<Sample> samples;

    std::mutex producers;
    Command ring[RING];
    std::atomic<uint32_t> written{0};
    std::atomic<uint32_t> read{0};

    static constexpr uint32_t STARTS = 256;
    KeyVoiceStart starts[STARTS];
    std::atomic<uint32_t> startsWritten{0};
    std::atomic<uint32_t> startsRead{0};

    std::atomic<float> volume{1};

    // The room asked for, handed over and handed back: a room is only ever freed off the audio thread.
    std::mutex rooms;
    float strengthSet = 0, spaceSet = 0;
    std::atomic<KeyReverb*> nextRoom{nullptr};
    std::atomic<KeyReverb*> oldRoom{nullptr};
    KeyReverb* room;

    Playing playing[MAX_PLAYING];
    int playingCount = 0;
    int64_t rendered = 0;
    float limiterGain = 1;
    const float limiterRelease;
};
