/* The JNI face of KeySoundStream, for KeySounds.java. There is one for the life of the process. */
#include <jni.h>

#include <algorithm>

#include "keySoundStream.h"

#define CLASS(name) Java_com_thockdown_soundscapes_KeySounds_##name

static KeySoundStream* keys(jlong handle) {
    return reinterpret_cast<KeySoundStream*>(handle);
}

extern "C" {

JNIEXPORT jlong JNICALL CLASS(nativeCreate)(JNIEnv*, jclass, jint sampleRate) {
    return reinterpret_cast<jlong>(new KeySoundStream(sampleRate));
}

JNIEXPORT jint JNICALL CLASS(nativeAddSample)(JNIEnv* env, jclass, jlong handle, jbyteArray wav) {
    jbyte* bytes = env->GetByteArrayElements(wav, nullptr);
    if (bytes == nullptr) return -1;
    const jint number = keys(handle)->engine.addSample(reinterpret_cast<const uint8_t*>(bytes), size_t(env->GetArrayLength(wav)));
    env->ReleaseByteArrayElements(wav, bytes, JNI_ABORT);
    return number;
}

JNIEXPORT void JNICALL CLASS(nativeOpen)(JNIEnv*, jclass, jlong handle, jint device) {
    keys(handle)->open(device);
}

JNIEXPORT void JNICALL CLASS(nativeClose)(JNIEnv*, jclass, jlong handle) {
    keys(handle)->close();
}

JNIEXPORT void JNICALL CLASS(nativeSetVolume)(JNIEnv*, jclass, jlong handle, jfloat gain) {
    keys(handle)->engine.setVolume(gain);
}

JNIEXPORT void JNICALL CLASS(nativeSetReverb)(JNIEnv*, jclass, jlong handle, jfloat strength, jfloat space) {
    keys(handle)->engine.setReverb(strength, space);
}

/* `voice`: pan, then per strike sample, reverse, flip, rate, gain, delay (src/nativeKeySounds.ts's `voiceNumbers`). */
JNIEXPORT void JNICALL CLASS(nativePlay)(JNIEnv* env, jclass, jlong handle, jfloatArray voice, jlong pressedNanos) {
    constexpr int EACH = 6;
    jfloat numbers[1 + EACH * KeyVoice::MAX_STRIKES];
    const jsize length = std::min<jsize>(env->GetArrayLength(voice), jsize(sizeof numbers / sizeof *numbers));
    if (length < 1) return;
    env->GetFloatArrayRegion(voice, 0, length, numbers);
    KeyVoice played;
    played.pan = numbers[0];
    played.count = (length - 1) / EACH;
    played.pressedNanos = pressedNanos;
    for (int32_t i = 0; i < played.count; i++) {
        const jfloat* from = numbers + 1 + EACH * i;
        played.strikes[i] = {int32_t(from[0]), from[1] != 0, from[2] != 0, from[3], from[4], from[5]};
    }
    keys(handle)->engine.play(played);
}

JNIEXPORT jstring JNICALL CLASS(nativeDescribe)(JNIEnv* env, jclass, jlong handle) {
    return env->NewStringUTF(keys(handle)->describe().c_str());
}

JNIEXPORT jstring JNICALL CLASS(nativeTakePresses)(JNIEnv* env, jclass, jlong handle) {
    return env->NewStringUTF(keys(handle)->takePresses().c_str());
}

}
