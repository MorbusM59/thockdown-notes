/*
 * A song decoded by the app's own FFmpeg build, for the formats the
 * phone's platform decoders cannot read (FallbackDecoders.java decides
 * which, once per song). It produces what SongDecoder.java produces: 16-bit
 * interleaved STEREO PCM, mono played on both sides and of more than two
 * channels the first two, at the file's own rate. The one exception is
 * DSD, whose decoder runs at an eighth of the bitstream's rate (352.8 kHz
 * and up): that is halved until it is at most 96 kHz (88.2 kHz for every
 * DSD rate), since nothing downstream needs more and the music renderer
 * would otherwise resample several times the data for nothing.
 *
 * A SEEK is EXACT: output frame n of a decoder opened at frame s is frame
 * s + n of the same file decoded from its start. The demuxer seeks to the
 * packet at or before a preroll ahead of the target, each decoded frame's
 * position is read from its timestamp, and what precedes the target is
 * dropped. A file whose packets carry no timestamps is decoded from its
 * start instead (still exact, slower). Resampled DSD is exact to within the
 * resampler's own delay, a few output frames.
 *
 * Plain C over the FFmpeg API, with no JNI in it, so the same file is
 * built for the phone (songFallbackJni.c) and for the host test that
 * checks the seek property against a whole-file decode
 * (apps/soundscapes/android/ffmpeg/testSongFallback.sh).
 */
#ifndef THOCKDOWN_SONG_FALLBACK_H
#define THOCKDOWN_SONG_FALLBACK_H

#include <stdint.h>

typedef struct SongFallback SongFallback;

/* Opens the file `fd` (duplicated: the caller keeps its own). NULL on failure, with the reason in `error`. */
SongFallback *song_fallback_open(int fd, char *error, int error_length);

/* The output's sample rate. */
int song_fallback_rate(const SongFallback *song);

/* The song's length in output frames as its container states it, or -1 when it does not. */
int64_t song_fallback_frames(const SongFallback *song);

/* The codec's name, for a test's report. */
const char *song_fallback_codec(const SongFallback *song);

/* Moves to output frame `frame`. 0, or a negative FFmpeg error. */
int song_fallback_seek(SongFallback *song, int64_t frame);

/*
 * Up to `capacity` frames of interleaved stereo into `out`. The number of
 * frames written; 0 at the song's end; negative on an error that ends it.
 */
int song_fallback_read(SongFallback *song, int16_t *out, int capacity);

void song_fallback_close(SongFallback *song);

#endif
