package com.thockdown.soundscapes;

/**
 * A song being decoded to 16-bit interleaved STEREO PCM, a slice at a time:
 * by the platform's decoders (SongDecoder) or, for a format the phone
 * cannot decode, by the app's own (FallbackSongDecoder). Which one is
 * SongFormats' decision, taken once per song (`open`).
 */
interface SongStream extends AutoCloseable {
    /** The output's sample rate; the platform's decoder may correct it once decoding starts. */
    int sampleRate();

    /** Whether the song is over. */
    boolean finished();

    /** The next decoded audio, or an empty array when nothing is ready yet (call again) or the song is over. */
    short[] next();

    /** The track's format as read, for a test's report. */
    String formatText();

    @Override
    void close();

    /** `uri` decoded from `startUs`, by the decoder SongFormats chose for it. */
    static SongStream open(android.content.Context context, android.net.Uri uri, long startUs) throws Exception {
        return SongFormats.platformDecodes(context, uri)
            ? new SongDecoder(context, uri, startUs)
            : new FallbackSongDecoder(context, uri, startUs);
    }
}
