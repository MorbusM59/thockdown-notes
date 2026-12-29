/**
 * What KeySoundEngine costs on the machine it runs on: a click every 100 ms
 * into a room, asked for 192 frames every 4 ms as a phone does. Prints the
 * milliseconds a callback takes.
 *
 *   keySoundCost <reverb> <seconds> <paced 0|1> <sample.wav>
 */
#include "../keySoundEngine.h"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iterator>
#include <thread>

int main(int argc, char** argv) {
    if (argc < 5) return 2;
    constexpr int32_t RATE = 48000, FRAMES = 192;
    std::ifstream file(argv[4], std::ios::binary);
    const std::vector<uint8_t> wav{std::istreambuf_iterator<char>(file), {}};
    KeySoundEngine engine(RATE);
    if (engine.addSample(wav.data(), wav.size()) != 0) return 3;
    engine.setReverb(float(std::atof(argv[1])), 0.5f);
    std::vector<float> out(FRAMES * 2);
    std::vector<double> took;
    using Clock = std::chrono::steady_clock;
    auto due = Clock::now();
    for (int i = 0; i < std::atoi(argv[2]) * RATE / FRAMES; i++) {
        if (i % 25 == 0) {
            KeyVoice voice;
            voice.count = 1;
            voice.strikes[0] = {0, false, false, 1, 0.5f, 0};
            engine.play(voice);
        }
        const auto from = Clock::now();
        engine.render(out.data(), FRAMES);
        took.push_back(std::chrono::duration<double, std::milli>(Clock::now() - from).count());
        due += std::chrono::milliseconds(4);
        if (std::atoi(argv[3])) std::this_thread::sleep_until(due);
    }
    std::sort(took.begin(), took.end());
    const auto at = [&](double part) { return took[size_t(part * double(took.size() - 1))]; };
    std::printf("median %.3f, p99 %.3f, most %.3f ms\n", at(0.5), at(0.99), at(1));
    return 0;
}
