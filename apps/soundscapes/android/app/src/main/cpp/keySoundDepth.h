/**
 * HOW DEEP the keystroke sounds' output is kept: the bursts waiting in the
 * device's buffer, each of which is heard as delay. One more where the output
 * ran dry in the middle of a sound, and one fewer after a stretch without.
 * An output that runs dry in silence is not heard, and one that did so once,
 * while the phone was busy, does not need the depth for good.
 *
 * Time is counted in frames with sound in them, since nothing else shows
 * whether a depth holds. Where a step back turns out too shallow soon after,
 * the next one waits twice as long; where it holds, half as long.
 *
 * The audio thread's, but for `bursts`. Nothing here is Android's
 * (apps/soundscapes/src/keySoundEngine.test.ts).
 */
#pragma once

#include <algorithm>
#include <atomic>
#include <cstdint>

class KeySoundDepth {
public:
    static constexpr int32_t MOST = 8;
    struct Change { int64_t frame; int32_t bursts; };
    static constexpr int MOST_CHANGES = 32;

    explicit KeySoundDepth(int32_t sampleRate) : shortest(2LL * sampleRate), longest(128LL * sampleRate), patience(shortest) {}

    int32_t bursts() const { return depth.load(std::memory_order_relaxed); }

    /** A stream starts, as deep as the last one was. While nothing plays. */
    void open() { changed = 0; quietlyDry = 0; }

    /** `ranDry` since the last call, which rendered up to `frame`; `sounding` says whether that left something to be heard. Whether the depth changed. */
    bool played(int64_t frame, int32_t frames, bool ranDry, bool sounding) {
        if (!sounding) {
            quietlyDry += ranDry;
            return false;
        }
        held += frames;
        if (ranDry) {
            const bool tooShallow = steppedBack && held <= patience;
            patience = std::clamp(tooShallow ? patience * 2 : patience / 2, shortest, longest);
            return set(frame, std::min(bursts() + 1, MOST), false);
        }
        return held >= patience && bursts() > 1 && set(frame, bursts() - 1, true);
    }

    /** For the log, once the stream has ended: the changes since `open`, the first MOST_CHANGES of them. */
    const Change* changes() const { return history; }
    int32_t changeCount() const { return std::min(changed, MOST_CHANGES); }
    int32_t dryInSilence() const { return quietlyDry; }

private:
    bool set(int64_t frame, int32_t to, bool back) {
        held = 0;
        steppedBack = back;
        if (to == bursts()) return false;
        depth.store(to, std::memory_order_relaxed);
        if (changed < MOST_CHANGES) history[changed++] = {frame, to};
        return true;
    }

    const int64_t shortest, longest;
    std::atomic<int32_t> depth{1};
    /** How long a depth has to hold before a shallower one is tried. */
    int64_t patience;
    int64_t held = 0;
    bool steppedBack = false;
    int32_t quietlyDry = 0;
    int32_t changed = 0;
    Change history[MOST_CHANGES];
};
