/**
 * KeySoundDepth on the machine a test runs on (apps/soundscapes/src/keySoundEngine.test.ts):
 *
 *   keySoundDepth <needed> <seconds> <dry every> <sound every>
 *
 * An output that runs dry whenever it is shallower than `needed` bursts, and
 * besides every `dry every` seconds whatever its depth (0: never), with a sound
 * of 100 ms every `sound every` ms. Prints the depth at each second's end.
 */
#include "../keySoundDepth.h"

#include <cstdio>
#include <cstdlib>

int main(int argc, char** argv) {
    if (argc < 5) return 2;
    constexpr int32_t RATE = 48000, BURST = 192;
    const int64_t needed = std::atoi(argv[1]), end = std::atoll(argv[2]) * RATE;
    const int64_t every = std::atoll(argv[3]) * RATE, sound = std::atoll(argv[4]) * RATE / 1000;
    KeySoundDepth depth(RATE);
    depth.open();
    for (int64_t frame = BURST; frame <= end; frame += BURST) {
        const bool ranDry = depth.bursts() < needed || (every > 0 && frame % every < BURST);
        depth.played(frame, BURST, ranDry, sound > 0 && frame % sound < RATE / 10);
        if (frame % RATE < BURST) std::printf("%d\n", depth.bursts());
    }
    return 0;
}
