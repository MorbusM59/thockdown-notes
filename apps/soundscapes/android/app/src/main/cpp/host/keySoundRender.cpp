/**
 * KeySoundEngine on the machine a test runs on (apps/soundscapes/src/keySoundEngine.test.ts):
 *
 *   keySoundRender <rate> <frames> <callback frames> <volume> <reverb> <space> <voices> <sample.wav>...
 *
 * `voices` is a file of floats: per voice its pan and count of strikes, then
 * per strike sample, reverse, flip, rate, gain, delay. The sound comes out on
 * stdout as interleaved float stereo.
 */
#include "../keySoundEngine.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>

static std::vector<uint8_t> bytesOf(const char* path) {
    std::ifstream file(path, std::ios::binary);
    return {std::istreambuf_iterator<char>(file), {}};
}

int main(int argc, char** argv) {
    if (argc < 9) return 2;
    const int32_t frames = std::atoi(argv[2]), callback = std::atoi(argv[3]);
    KeySoundEngine engine(std::atoi(argv[1]));
    engine.setVolume(float(std::atof(argv[4])));
    engine.setReverb(float(std::atof(argv[5])), float(std::atof(argv[6])));
    for (int i = 8; i < argc; i++) {
        const auto wav = bytesOf(argv[i]);
        if (engine.addSample(wav.data(), wav.size()) != i - 8) return 3;
    }
    const auto bytes = bytesOf(argv[7]);
    const float* at = reinterpret_cast<const float*>(bytes.data());
    const float* end = at + bytes.size() / sizeof(float);
    while (at < end) {
        KeyVoice voice;
        voice.pan = *at++;
        voice.count = int32_t(*at++);
        for (int32_t i = 0; i < voice.count; i++, at += 6) voice.strikes[i] = {int32_t(at[0]), at[1] != 0, at[2] != 0, at[3], at[4], at[5]};
        engine.play(voice);
    }
    std::vector<float> out(size_t(frames) * 2);
    for (int32_t done = 0; done < frames; done += callback) engine.render(&out[size_t(done) * 2], std::min(callback, frames - done));
    std::fwrite(out.data(), sizeof(float), out.size(), stdout);
    return 0;
}
