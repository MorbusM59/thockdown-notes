/* The JNI face of songFallback.c, for FallbackSongDecoder.java. A handle is the decoder's address as a long. */
#include <jni.h>
#include <stdint.h>
#include "songFallback.h"

#define CLASS(name) Java_com_thockdown_soundscapes_FallbackSongDecoder_##name

JNIEXPORT jlong JNICALL CLASS(nativeOpen)(JNIEnv *env, jclass type, jint fd) {
    (void) type;
    char error[256] = "";
    SongFallback *song = song_fallback_open(fd, error, sizeof error);
    if (!song) {
        jclass failure = (*env)->FindClass(env, "java/io/IOException");
        if (failure) (*env)->ThrowNew(env, failure, error[0] ? error : "unreadable");
        return 0;
    }
    return (jlong) (intptr_t) song;
}

JNIEXPORT jint JNICALL CLASS(nativeRate)(JNIEnv *env, jclass type, jlong handle) {
    (void) env; (void) type;
    return song_fallback_rate((SongFallback *) (intptr_t) handle);
}

JNIEXPORT jlong JNICALL CLASS(nativeFrames)(JNIEnv *env, jclass type, jlong handle) {
    (void) env; (void) type;
    return song_fallback_frames((SongFallback *) (intptr_t) handle);
}

JNIEXPORT jstring JNICALL CLASS(nativeCodec)(JNIEnv *env, jclass type, jlong handle) {
    (void) type;
    return (*env)->NewStringUTF(env, song_fallback_codec((SongFallback *) (intptr_t) handle));
}

JNIEXPORT jint JNICALL CLASS(nativeSeek)(JNIEnv *env, jclass type, jlong handle, jlong frame) {
    (void) env; (void) type;
    return song_fallback_seek((SongFallback *) (intptr_t) handle, frame);
}

/* Frames of interleaved stereo into `out` (its length / 2 at most): the count, 0 at the end, negative on an error. */
JNIEXPORT jint JNICALL CLASS(nativeRead)(JNIEnv *env, jclass type, jlong handle, jshortArray out) {
    (void) type;
    jsize length = (*env)->GetArrayLength(env, out);
    jshort *samples = (*env)->GetPrimitiveArrayCritical(env, out, NULL);
    if (!samples) return -1;
    int frames = song_fallback_read((SongFallback *) (intptr_t) handle, (int16_t *) samples, length / 2);
    (*env)->ReleasePrimitiveArrayCritical(env, out, samples, frames > 0 ? 0 : JNI_ABORT);
    return frames;
}

JNIEXPORT void JNICALL CLASS(nativeClose)(JNIEnv *env, jclass type, jlong handle) {
    (void) env; (void) type;
    song_fallback_close((SongFallback *) (intptr_t) handle);
}
