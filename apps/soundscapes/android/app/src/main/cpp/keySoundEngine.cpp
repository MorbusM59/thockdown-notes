#include "keySoundEngine.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <complex>
#include <cstring>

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

/** A complex FFT of a fixed power of two, in place. */
class Fft {
public:
    explicit Fft(int size) : size(size), twiddles(size / 2), swaps(size) {
        for (int i = 0; i < size / 2; i++) twiddles[i] = {float(std::cos(2 * PI * i / size)), float(-std::sin(2 * PI * i / size))};
        for (int i = 1, j = 0; i < size; i++) {
            int bit = size >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            swaps[i] = j;
        }
    }

    void forward(std::complex<float>* x) const {
        for (int i = 1; i < size; i++) if (i < swaps[i]) std::swap(x[i], x[swaps[i]]);
        for (int length = 2; length <= size; length <<= 1) {
            const int half = length / 2, stride = size / length;
            for (int start = 0; start < size; start += length) {
                for (int k = 0; k < half; k++) {
                    const std::complex<float> w = twiddles[k * stride];
                    const std::complex<float> b = x[start + k + half];
                    const std::complex<float> turned{b.real() * w.real() - b.imag() * w.imag(), b.real() * w.imag() + b.imag() * w.real()};
                    const std::complex<float> a = x[start + k];
                    x[start + k] = a + turned;
                    x[start + k + half] = a - turned;
                }
            }
        }
    }

private:
    const int size;
    std::vector<std::complex<float>> twiddles;
    std::vector<int> swaps;
};

} // namespace

/**
 * The reverb send: the room's impulse response convolved with what is sent
 * in, then a lowpass. Nothing is delayed: the response's first BLOCK samples
 * are applied sample by sample, the rest in the frequency domain, a block at a
 * time, each block of it needing only input that is a whole block old.
 *
 * Left and right are one complex signal (left + i right). Each side has a
 * response of its own, so a product is taken apart into its two sides.
 */
class KeyReverb {
public:
    static constexpr int BLOCK = 256;

    const float strength;

    KeyReverb(int32_t sampleRate, float strength, float space)
        : strength(strength), fft(2 * BLOCK), input(2 * BLOCK), work(2 * BLOCK), tail(BLOCK) {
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
            for (int i = 0; i < BLOCK; i++) head[s][BLOCK - 1 - i] = i < length ? response[s][i] : 0;
        }
        parts = std::max(0, (length + BLOCK - 1) / BLOCK - 1);
        spectra.resize(size_t(parts));
        past.resize(size_t(parts));
        for (int part = 0; part < parts; part++) {
            std::fill(work.begin(), work.end(), std::complex<float>());
            for (int i = 0; i < BLOCK; i++) {
                const int32_t at = (part + 1) * BLOCK + i;
                if (at < length) work[i] = std::complex<float>(response[0][at], response[1][at]) / float(2 * BLOCK);
            }
            spectra[part] = spectrumOfWork();
        }
        for (auto& side : history) side.assign(2 * BLOCK, 0);
        quietAfter = length + BLOCK + sampleRate / 10;
        quietFor = quietAfter;
    }

    /** Adds the reverb of `send` to `out`, both interleaved stereo. */
    void add(const float* send, float* out, int32_t frames) {
        for (int32_t i = 0; i < frames; i++) {
            const float left = send[2 * i], right = send[2 * i + 1];
            if (left != 0 || right != 0) quietFor = 0;
            else if (quietFor >= quietAfter) continue;
            else quietFor++;

            // Written twice, a block apart, so the last BLOCK samples always lie in one piece.
            history[0][at] = history[0][at + BLOCK] = left;
            history[1][at] = history[1][at + BLOCK] = right;
            input[BLOCK + at] = {left, right};
            float wet[2];
            for (int s = 0; s < 2; s++) {
                const float* from = &history[s][at + 1];
                float sum = 0;
                for (int k = 0; k < BLOCK; k++) sum += from[k] * head[s][k];
                wet[s] = sum + (s == 0 ? tail[at].real() : tail[at].imag());
            }
            for (int s = 0; s < 2; s++) out[2 * i + s] += lowpassed(s, wet[s]) * strength;
            settled = false;
            at++;
            // The next tail in even shares, for a callback may have to be done within 2 ms.
            if (at % SHARE == 0) addParts(1 + int64_t(parts - 1) * at / BLOCK);
            if (at == BLOCK) {
                at = 0;
                nextTail();
            }
        }
        if (quietFor >= quietAfter && !settled) silence();
    }

    /** As if nothing had ever been sent in: what is left in the filters after a tail is nothing, and must not be computed with as denormals. */
    void silence() {
        settled = true;
        quietFor = quietAfter;
        at = 0;
        partsAdded = 1;
        for (auto& side : history) std::fill(side.begin(), side.end(), 0.f);
        for (auto* values : {&input, &tail}) std::fill(values->begin(), values->end(), std::complex<float>());
        std::fill(past.begin(), past.end(), Spectra());
        sum = Spectra();
        for (int s = 0; s < 2; s++) z1[s] = z2[s] = 0;
    }

private:
    static constexpr int SHARE = 16;
    static constexpr int BINS = BLOCK + 1;

    /** The spectra of two real signals, left and right: half of each says all, and side by side they are quick to multiply. */
    struct Spectra { float real[2][BINS] = {}, imag[2][BINS] = {}; };

    const Fft fft;
    int parts = 0;
    std::vector<Spectra> spectra;
    /** The input's spectra, a ring of `parts`. */
    std::vector<Spectra> past;
    int newest = 0;
    float head[2][BLOCK] = {};
    std::vector<float> history[2];
    std::vector<std::complex<float>> input;
    std::vector<std::complex<float>> work;
    /** The spectrum of the tail to come, and how many parts of the room are in it: all but the first need only blocks that are over. */
    Spectra sum;
    int partsAdded = 1;
    std::vector<std::complex<float>> tail;
    int at = 0;
    int32_t quietAfter = 0, quietFor = 0;
    bool settled = true;

    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    double z1[2] = {}, z2[2] = {};

    /** What the room's parts up to `end` make of the blocks before the one now coming in. */
    void addParts(int64_t end) {
        for (; partsAdded < end; partsAdded++) addPart(partsAdded, (newest + partsAdded - 1) % parts);
    }

    void addPart(int part, int block) {
        const Spectra& x = past[block];
        const Spectra& h = spectra[part];
        for (int s = 0; s < 2; s++) {
            const float *xr = x.real[s], *xi = x.imag[s], *hr = h.real[s], *hi = h.imag[s];
            float* __restrict real = sum.real[s];
            float* __restrict imag = sum.imag[s];
            for (int k = 0; k < BINS; k++) {
                real[k] += xr[k] * hr[k] - xi[k] * hi[k];
                imag[k] += xr[k] * hi[k] + xi[k] * hr[k];
            }
        }
    }

    /** Of the left and right in `work`, as the parts of its complex numbers. */
    Spectra spectrumOfWork() {
        fft.forward(work.data());
        // X = L + iR, so L(k) = (X(k) + X*(-k)) / 2 and iR(k) = (X(k) - X*(-k)) / 2.
        Spectra spectrum;
        for (int k = 0; k < BINS; k++) {
            const std::complex<float> x = work[k], mirror = std::conj(work[(2 * BLOCK - k) & (2 * BLOCK - 1)]);
            const std::complex<float> left = (x + mirror) * 0.5f, right = (x - mirror) * 0.5f;
            spectrum.real[0][k] = left.real();
            spectrum.imag[0][k] = left.imag();
            spectrum.real[1][k] = right.imag();
            spectrum.imag[1][k] = -right.real();
        }
        return spectrum;
    }

    /** The tail over the block to come, from every whole block sent in so far. */
    void nextTail() {
        if (parts > 0) {
            addParts(parts);
            newest = (newest + parts - 1) % parts;
            std::copy(input.begin(), input.end(), work.begin());
            past[newest] = spectrumOfWork();
            addPart(0, newest);
            // Back into one signal and through the inverse, which is the forward transform of the conjugate; its scale is in the room's spectra.
            for (int k = 0; k < BINS; k++) {
                const float lr = sum.real[0][k], li = sum.imag[0][k], rr = sum.real[1][k], ri = sum.imag[1][k];
                work[k] = {lr - ri, -(li + rr)};
                if (k > 0 && k < BLOCK) work[2 * BLOCK - k] = {lr + ri, li - rr};
            }
            fft.forward(work.data());
            for (int i = 0; i < BLOCK; i++) tail[i] = std::conj(work[BLOCK + i]);
            sum = Spectra();
            partsAdded = 1;
        }
        std::copy(input.begin() + BLOCK, input.end(), input.begin());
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
    *start = starts[at % STARTS];
    startsRead.store(at + 1, std::memory_order_release);
    return true;
}

void KeySoundEngine::begin(const Command& command) {
    const KeyVoice& voice = command.voice;
    if (voice.pressedNanos != 0) {
        const uint32_t at = startsWritten.load(std::memory_order_relaxed);
        if (at - startsRead.load(std::memory_order_acquire) < STARTS) {
            starts[at % STARTS] = {voice.pressedNanos, command.playedNanos, rendered};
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
