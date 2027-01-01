#include "keySoundEngine.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <iterator>

namespace {

constexpr double PI = 3.14159265358979323846;

int64_t nowNanos() {
    // CLOCK_MONOTONIC on Android, as AAudio's timestamps and MotionEvent's times are.
    return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

/** The sample at another rate: a windowed sinc, the browser's decoder's. */
std::vector<float> resampled(const float* stereo, int32_t frames, int32_t from, int32_t to, int32_t* framesOut) {
    constexpr int HALF = 16;
    const double step = double(from) / to;
    const double cut = std::min(1.0, double(to) / from) * 0.9;
    *framesOut = int32_t(frames / step);
    std::vector<float> out(size_t(*framesOut) * 2);
    for (int32_t i = 0; i < *framesOut; i++) {
        const double at = i * step;
        const int32_t middle = int32_t(std::floor(at));
        double left = 0, right = 0;
        for (int32_t k = middle - HALF + 1; k <= middle + HALF; k++) {
            if (k < 0 || k >= frames) continue;
            const double x = at - k;
            const double w = 0.42 + 0.5 * std::cos(PI * x / HALF) + 0.08 * std::cos(2 * PI * x / HALF);
            const double s = x == 0 ? cut : std::sin(PI * cut * x) / (PI * x);
            left += stereo[2 * k] * s * w;
            right += stereo[2 * k + 1] * s * w;
        }
        out[2 * size_t(i)] = float(left);
        out[2 * size_t(i) + 1] = float(right);
    }
    return out;
}

/**
 * One stretch of a long response, convolved in blocks of N: the `parts` blocks
 * of it that begin 2N in. What a block of input adds is first heard a whole
 * block after it ended, and the work for it is done over that block in even
 * steps, so no callback has much more to do than another.
 *
 * Left and right go through one complex transform (left + i right); each side
 * has a response of its own, so the spectrum is taken apart into the two.
 */
class Stretch {
public:
    /** Frames between two rounds of work. */
    static constexpr int SHARE = 16;

    /** `response` is the whole of it, left and right. */
    Stretch(int n, int parts, const std::vector<float> (&response)[2])
        : n(n), bins(n + 1), parts(parts), swaps(2 * n), turnRe(2 * n), turnIm(2 * n), re(2 * n), im(2 * n) {
        for (; 1 << stages < 2 * n; stages++);
        for (int i = 1, j = 0; i < 2 * n; i++) {
            int bit = n;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            swaps[i] = j;
        }
        // Each stage's own, one after the other: 1, 2, 4 .. n of them.
        for (int half = 1; half <= n; half *= 2) for (int k = 0; k < half; k++) {
            turnRe[half + k] = float(std::cos(PI * k / half));
            turnIm[half + k] = float(-std::sin(PI * k / half));
        }
        for (auto* spectra : {&room, &past}) for (int s = 0; s < 2; s++) {
            spectra->re[s].resize(size_t(parts) * bins);
            spectra->im[s].resize(size_t(parts) * bins);
        }
        for (int s = 0; s < 2; s++) {
            sumRe[s].resize(bins);
            sumIm[s].resize(bins);
            tail[s].resize(n);
            input[s].resize(2 * n);
        }
        const auto at = [&](int s, size_t i) { return i < response[s].size() ? response[s][i] / float(2 * n) : 0.f; };
        for (int part = 0; part < parts; part++) {
            std::fill(re.begin(), re.end(), 0.f);
            std::fill(im.begin(), im.end(), 0.f);
            for (int i = 0; i < n; i++) {
                re[swaps[i]] = at(0, size_t(part + 2) * n + i);
                im[swaps[i]] = at(1, size_t(part + 2) * n + i);
            }
            for (int stage = 0; stage < stages; stage++) transform(stage);
            takeApart(room, part);
        }
        silence();
    }

    /** One frame in; what is due of the frames before is added to `wet`. */
    void push(float left, float right, float* wet) {
        input[0][half + at] = left;
        input[1][half + at] = right;
        wet[0] += tail[0][at];
        wet[1] += tail[1][at];
        if (++at % SHARE == 0) work(int(int64_t(steps()) * at / n));
        if (at == n) turnOver();
    }

    void silence() {
        for (int s = 0; s < 2; s++) {
            for (auto* values : {&past.re[s], &past.im[s], &sumRe[s], &sumIm[s], &tail[s], &input[s]}) std::fill(values->begin(), values->end(), 0.f);
        }
        std::fill(re.begin(), re.end(), 0.f);
        std::fill(im.begin(), im.end(), 0.f);
        at = half = done = 0;
    }

private:
    /** `parts` spectra of two real signals each, one after the other. */
    struct Spectra { std::vector<float> re[2], im[2]; };

    const int n, bins, parts;
    int stages = 0;
    std::vector<int> swaps;
    std::vector<float> turnRe, turnIm;
    Spectra room;
    /** The input's spectra, a ring. */
    Spectra past;
    int newest = 0;
    std::vector<float> re, im;
    std::vector<float> sumRe[2], sumIm[2];
    std::vector<float> tail[2];
    /** The block coming in and the one before it, taking turns; `half` is where the one coming in starts. */
    std::vector<float> input[2];
    int half = 0, at = 0;
    /** Of the work on the block before, `steps` in all: there, taken apart, every part of the room, put together, back. */
    int done = 0;

    int steps() const { return stages + 1 + parts + 1 + stages; }

    void work(int end) {
        for (; done < end; done++) {
            int step = done;
            if (step < stages) { transform(step); continue; }
            step -= stages;
            if (step == 0) { newest = (newest + parts - 1) % parts; takeApart(past, newest); continue; }
            step -= 1;
            if (step < parts) { add(step, (newest + step) % parts); continue; }
            step -= parts;
            if (step == 0) { putTogether(); continue; }
            transform(step - 1);
        }
    }

    /** The block is full: its tail becomes the one heard, and what came in the one worked on. */
    void turnOver() {
        for (int i = 0; i < n; i++) {
            tail[0][i] = re[n + i];
            tail[1][i] = -im[n + i];
        }
        const int before = n - half;
        for (int i = 0; i < n; i++) {
            re[swaps[i]] = input[0][before + i];
            im[swaps[i]] = input[1][before + i];
            re[swaps[n + i]] = input[0][half + i];
            im[swaps[n + i]] = input[1][half + i];
        }
        half = before;
        at = done = 0;
    }

    /** One stage of the transform of `re` and `im`, which start out in the order of `swaps`. */
    void transform(int stage) {
        const int width = 1 << stage;
        const float* __restrict wr = &turnRe[width];
        const float* __restrict wi = &turnIm[width];
        for (int start = 0; start < 2 * n; start += 2 * width) {
            float* __restrict ar = &re[start];
            float* __restrict ai = &im[start];
            float* __restrict br = &re[start + width];
            float* __restrict bi = &im[start + width];
            for (int k = 0; k < width; k++) {
                const float r = br[k] * wr[k] - bi[k] * wi[k], i = br[k] * wi[k] + bi[k] * wr[k];
                br[k] = ar[k] - r;
                bi[k] = ai[k] - i;
                ar[k] += r;
                ai[k] += i;
            }
        }
    }

    /** X = L + iR, so L(k) = (X(k) + X*(-k)) / 2 and iR(k) = (X(k) - X*(-k)) / 2. */
    void takeApart(Spectra& to, int part) {
        const size_t from = size_t(part) * bins;
        for (int k = 0; k < bins; k++) {
            const int mirror = (2 * n - k) & (2 * n - 1);
            to.re[0][from + k] = (re[k] + re[mirror]) * 0.5f;
            to.im[0][from + k] = (im[k] - im[mirror]) * 0.5f;
            to.re[1][from + k] = (im[k] + im[mirror]) * 0.5f;
            to.im[1][from + k] = (re[mirror] - re[k]) * 0.5f;
        }
    }

    void add(int part, int block) {
        for (int s = 0; s < 2; s++) {
            const float* __restrict xr = &past.re[s][size_t(block) * bins];
            const float* __restrict xi = &past.im[s][size_t(block) * bins];
            const float* __restrict hr = &room.re[s][size_t(part) * bins];
            const float* __restrict hi = &room.im[s][size_t(part) * bins];
            float* __restrict toRe = sumRe[s].data();
            float* __restrict toIm = sumIm[s].data();
            for (int k = 0; k < bins; k++) {
                toRe[k] += xr[k] * hr[k] - xi[k] * hi[k];
                toIm[k] += xr[k] * hi[k] + xi[k] * hr[k];
            }
        }
    }

    /** Back into one signal, conjugated: the forward transform of that is the inverse's conjugate. Its scale is in the room's spectra. */
    void putTogether() {
        for (int k = 0; k < bins; k++) {
            const float lr = sumRe[0][k], li = sumIm[0][k], rr = sumRe[1][k], ri = sumIm[1][k];
            re[swaps[k]] = lr - ri;
            im[swaps[k]] = -(li + rr);
            if (k > 0 && k < n) {
                re[swaps[2 * n - k]] = lr + ri;
                im[swaps[2 * n - k]] = li - rr;
            }
        }
        for (int s = 0; s < 2; s++) {
            std::fill(sumRe[s].begin(), sumRe[s].end(), 0.f);
            std::fill(sumIm[s].begin(), sumIm[s].end(), 0.f);
        }
    }
};

} // namespace

/**
 * The reverb send: the room's impulse response convolved with what is sent
 * in, then a lowpass. Nothing is delayed: the response's first HEAD samples
 * are applied sample by sample, the rest in stretches of ever longer blocks,
 * which cost ever less for their length.
 */
class KeyReverb {
public:
    const float strength;

    KeyReverb(int32_t sampleRate, float strength, float space) : strength(strength) {
        if (strength <= 0) return;
        setLowpass(sampleRate, space);
        // The room of webKeystrokeOutput.ts's createReverbImpulseResponse.
        const double seconds = 0.8 + strength * 1.7;
        const double decay = 1 + strength * 3;
        const double diffusion = 0.3 + space * 0.55;
        const int32_t length = int32_t(std::lround(sampleRate * seconds));
        std::vector<float> response[2];
        uint32_t seed = 0x6b657973;
        double power = 0;
        for (auto& side : response) {
            side.resize(length);
            double previous = 0;
            for (int32_t i = 0; i < length; i++) {
                seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
                const double noise = (seed / 4294967296.0 * 2 - 1) * std::pow(1 - double(i) / length, decay);
                previous = previous * diffusion + noise * (1 - diffusion);
                side[i] = float(previous);
                power += previous * previous;
            }
        }
        // The loudness a ConvolverNode evens every response out to: Chromium's -58 dB.
        const float scale = float(std::pow(10, -58 / 20.0) / std::max(0.000125, std::sqrt(power / (2.0 * length))) * 44100.0 / sampleRate);
        for (auto& side : response) for (float& value : side) value *= scale;

        for (int s = 0; s < 2; s++) {
            // Backwards, so that it runs along the input's past.
            for (int i = 0; i < HEAD; i++) head[s][HEAD - 1 - i] = i < length ? response[s][i] : 0;
        }
        // Each takes over where the one before ends, which is two of its own blocks in.
        constexpr int FIRST = HEAD / 2, LAST = FIRST * 64;
        for (int n = FIRST; n < LAST; n *= 8) stretches.emplace_back(n, 14, response);
        stretches.emplace_back(LAST, std::max(1, (length + LAST - 1) / LAST - 2), response);
        // Until nothing but zeros is left in any of them.
        quietAfter = length + 4 * LAST;
        quietFor = quietAfter;
    }

    /** Adds the reverb of `send` to `out`, both interleaved stereo. */
    void add(const float* send, float* out, int32_t frames) {
        for (int32_t i = 0; i < frames; i++) {
            const float left = send[2 * i], right = send[2 * i + 1];
            if (left != 0 || right != 0) quietFor = 0;
            else if (quietFor >= quietAfter) return settle(send + 2 * i, out + 2 * i, frames - i);
            else quietFor++;

            // Written twice, HEAD apart, so the last HEAD samples always lie in one piece.
            history[0][at] = history[0][at + HEAD] = left;
            history[1][at] = history[1][at + HEAD] = right;
            float wet[2] = {along(&history[0][at + 1], head[0]), along(&history[1][at + 1], head[1])};
            for (Stretch& stretch : stretches) stretch.push(left, right, wet);
            for (int s = 0; s < 2; s++) out[2 * i + s] += lowpassed(s, wet[s]) * strength;
            at = (at + 1) % HEAD;
        }
    }

    /** As if nothing had ever been sent in. */
    void silence() {
        quietFor = quietAfter;
        at = 0;
        for (auto& side : history) std::fill(std::begin(side), std::end(side), 0.f);
        for (Stretch& stretch : stretches) stretch.silence();
        for (int s = 0; s < 2; s++) z1[s] = z2[s] = 0;
    }

private:
    static constexpr int HEAD = 128;

    float head[2][HEAD] = {};
    float history[2][2 * HEAD] = {};
    int at = 0;
    std::vector<Stretch> stretches;
    int32_t quietAfter = 0, quietFor = 0;

    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    double z1[2] = {}, z2[2] = {};

    /** The tail is over, and costs nothing until the next sound. */
    void settle(const float* send, float* out, int32_t frames) {
        for (int s = 0; s < 2; s++) z1[s] = z2[s] = 0;
        for (int32_t i = 0; i < frames; i++) {
            if (send[2 * i] != 0 || send[2 * i + 1] != 0) return add(send + 2 * i, out + 2 * i, frames - i);
        }
    }

    /** Eight sums side by side, which a processor adds up at once. */
    static float along(const float* __restrict x, const float* __restrict h) {
        float sums[8] = {};
        for (int k = 0; k < HEAD; k += 8) for (int j = 0; j < 8; j++) sums[j] += x[k + j] * h[k + j];
        float sum = 0;
        for (float each : sums) sum += each;
        return sum;
    }

    /** The BiquadFilterNode of webKeystrokeOutput.ts's applyReverbSpace: a lowpass whose Q is in decibels. */
    void setLowpass(int32_t sampleRate, float space) {
        const double frequency = 2000 + 10000 * (1 - space);
        const double q = 0.7 + space * 0.8;
        const double w = 2 * PI * std::min(0.5, frequency / sampleRate);
        const double alpha = std::sin(w) / (2 * std::pow(10, q / 20));
        const double a0 = 1 + alpha;
        b1 = (1 - std::cos(w)) / a0;
        b0 = b2 = b1 / 2;
        a1 = -2 * std::cos(w) / a0;
        a2 = (1 - alpha) / a0;
    }

    float lowpassed(int side, double x) {
        const double y = b0 * x + z1[side];
        z1[side] = b1 * x - a1 * y + z2[side];
        z2[side] = b2 * x - a2 * y;
        return float(y);
    }
};

KeySoundEngine::KeySoundEngine(int32_t sampleRate)
    : sampleRate(sampleRate), room(new KeyReverb(sampleRate, 0, 0)), limiterRelease(float(1 - std::exp(-1 / (0.08 * sampleRate)))) {}

KeySoundEngine::~KeySoundEngine() {
    delete room;
    delete nextRoom.load();
    delete oldRoom.load();
}

int32_t KeySoundEngine::addSample(const uint8_t* wav, size_t size) {
    // WAV is little-endian, as everything Android runs on is.
    const auto u16 = [&](size_t at) { return uint32_t(wav[at] | wav[at + 1] << 8); };
    const auto u32 = [&](size_t at) { return u16(at) | u16(at + 2) << 16; };
    if (size < 12 || std::memcmp(wav, "RIFF", 4) != 0 || std::memcmp(wav + 8, "WAVE", 4) != 0) return -1;
    uint32_t format = 0, channels = 0, rate = 0, bits = 0;
    for (size_t at = 12; at + 8 <= size;) {
        const size_t body = at + 8, length = std::min<size_t>(u32(at + 4), size - body);
        if (std::memcmp(wav + at, "fmt ", 4) == 0 && length >= 16) {
            format = u16(body);
            channels = u16(body + 2);
            rate = u32(body + 4);
            bits = u16(body + 14);
            // WAVE_FORMAT_EXTENSIBLE: the format proper leads its last field.
            if (format == 0xfffe && length >= 26) format = u16(body + 24);
        } else if (std::memcmp(wav + at, "data", 4) == 0) {
            const bool isFloat = format == 3 && bits == 32;
            if ((!isFloat && !(format == 1 && bits == 16)) || channels < 1 || channels > 2 || rate == 0) return -1;
            const size_t frames = length / (channels * bits / 8);
            std::vector<float> stereo(frames * 2);
            for (size_t i = 0; i < frames * 2; i++) {
                const size_t from = body + (channels == 2 ? i : i / 2) * bits / 8;
                if (isFloat) std::memcpy(&stereo[i], wav + from, 4);
                else stereo[i] = float(int16_t(u16(from))) / 32768.f;
            }
            Sample sample;
            if (int32_t(rate) == sampleRate) {
                sample.stereo = std::move(stereo);
                sample.frames = int32_t(frames);
            } else {
                sample.stereo = resampled(stereo.data(), int32_t(frames), int32_t(rate), sampleRate, &sample.frames);
            }
            samples.push_back(std::move(sample));
            return int32_t(samples.size()) - 1;
        }
        at = body + length + (length & 1);
    }
    return -1;
}

void KeySoundEngine::setVolume(float gain) {
    volume.store(gain, std::memory_order_relaxed);
}

void KeySoundEngine::setReverb(float strength, float space) {
    std::lock_guard<std::mutex> lock(rooms);
    // The room before last, given back since.
    delete oldRoom.exchange(nullptr, std::memory_order_acquire);
    if (strength == strengthSet && (space == spaceSet || strength <= 0)) return;
    strengthSet = strength;
    spaceSet = space;
    // One not taken over yet is replaced.
    delete nextRoom.exchange(new KeyReverb(sampleRate, strength, space), std::memory_order_acq_rel);
}

void KeySoundEngine::play(const KeyVoice& voice) {
    std::lock_guard<std::mutex> lock(producers);
    const uint32_t at = written.load(std::memory_order_relaxed);
    if (at - read.load(std::memory_order_acquire) == RING) return;
    ring[at % RING] = {voice, nowNanos()};
    written.store(at + 1, std::memory_order_release);
}

bool KeySoundEngine::takeStart(KeyVoiceStart* start) {
    const uint32_t at = startsRead.load(std::memory_order_relaxed);
    if (at == startsWritten.load(std::memory_order_acquire)) return false;
    *start = starts[at % RING];
    startsRead.store(at + 1, std::memory_order_release);
    return true;
}

void KeySoundEngine::begin(const Command& command) {
    const KeyVoice& voice = command.voice;
    if (voice.pressedNanos != 0) {
        const uint32_t at = startsWritten.load(std::memory_order_relaxed);
        if (at - startsRead.load(std::memory_order_acquire) < RING) {
            starts[at % RING] = {voice.pressedNanos, command.playedNanos, rendered};
            startsWritten.store(at + 1, std::memory_order_release);
        }
    }
    // The StereoPannerNode's law for a stereo input: one side stays, the other moves over to it.
    const float turn = float((voice.pan <= 0 ? voice.pan + 1 : voice.pan) * PI / 2);
    const float stays = voice.pan == 0 ? 1 : std::cos(turn), moves = voice.pan == 0 ? 0 : std::sin(turn);
    for (int32_t i = 0; i < std::min(voice.count, KeyVoice::MAX_STRIKES); i++) {
        const KeyStrike& strike = voice.strikes[i];
        if (strike.sample < 0 || size_t(strike.sample) >= samples.size() || !(strike.rate > 0) || playingCount == MAX_PLAYING) continue;
        // From the sample's own left and right to the voice's two sides.
        float ll = 1, lr = 0, rl = 0, rr = 1;
        if (voice.pan < 0) { rl = stays; rr = moves; }
        else if (voice.pan > 0) { ll = stays; lr = moves; }
        if (strike.flip) { std::swap(ll, rl); std::swap(lr, rr); }
        playing[playingCount++] = {
            &samples[strike.sample], 0, strike.rate, int32_t(std::lround(strike.delaySec * sampleRate)), strike.reverse,
            ll * strike.gain, lr * strike.gain, rl * strike.gain, rr * strike.gain,
        };
    }
}

/** Every strike under way, summed into `out`. */
void KeySoundEngine::renderVoices(float* out, int32_t frames) {
    for (int v = 0; v < playingCount;) {
        Playing& p = playing[v];
        const float* from = p.sample->stereo.data();
        const int32_t length = p.sample->frames;
        int32_t i = std::min(p.wait, frames);
        p.wait -= i;
        for (; i < frames && p.position < length; i++, p.position += p.rate) {
            int32_t a = int32_t(p.position);
            const float part = float(p.position - a);
            int32_t b = std::min(a + 1, length - 1);
            if (p.reverse) { a = length - 1 - a; b = length - 1 - b; }
            const float left = from[2 * a] + (from[2 * b] - from[2 * a]) * part;
            const float right = from[2 * a + 1] + (from[2 * b + 1] - from[2 * a + 1]) * part;
            out[2 * i] += left * p.leftToLeft + right * p.rightToLeft;
            out[2 * i + 1] += left * p.leftToRight + right * p.rightToRight;
        }
        if (p.position >= length) playing[v] = playing[--playingCount];
        else v++;
    }
}

/** Keeps a pile of strikes under full scale: turned down at once, without looking ahead, which would delay everything. */
void KeySoundEngine::limit(float* out, int32_t frames) {
    for (int32_t i = 0; i < frames; i++) {
        const float peak = std::max(std::fabs(out[2 * i]), std::fabs(out[2 * i + 1]));
        limiterGain += (1 - limiterGain) * limiterRelease;
        if (peak * limiterGain > 1) limiterGain = 1 / peak;
        out[2 * i] *= limiterGain;
        out[2 * i + 1] *= limiterGain;
    }
}

void KeySoundEngine::silence() {
    playingCount = 0;
    room->silence();
    limiterGain = 1;
    read.store(written.load(std::memory_order_acquire), std::memory_order_release);
}

void KeySoundEngine::render(float* out, int32_t frames) {
    // A room is taken over only once the one before it has been fetched.
    if (oldRoom.load(std::memory_order_relaxed) == nullptr) {
        if (KeyReverb* next = nextRoom.exchange(nullptr, std::memory_order_acquire)) {
            oldRoom.store(room, std::memory_order_release);
            room = next;
        }
    }
    const uint32_t end = written.load(std::memory_order_acquire);
    uint32_t at = read.load(std::memory_order_relaxed);
    for (; at != end; at++) begin(ring[at % RING]);
    read.store(at, std::memory_order_release);

    const float level = volume.load(std::memory_order_relaxed);
    constexpr int32_t PIECE = 256;
    float dry[PIECE * 2];
    for (int32_t done = 0; done < frames; done += PIECE) {
        const int32_t count = std::min(PIECE, frames - done);
        float* piece = out + size_t(done) * 2;
        std::memset(dry, 0, sizeof(float) * 2 * count);
        renderVoices(dry, count);
        const float dryGain = 1 - room->strength;
        for (int32_t i = 0; i < 2 * count; i++) piece[i] = dry[i] * dryGain;
        if (room->strength > 0) room->add(dry, piece, count);
        for (int32_t i = 0; i < 2 * count; i++) piece[i] *= level;
        limit(piece, count);
    }
    rendered += frames;
}
