package com.thockdown.soundscapes;

import android.content.Context;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Which decoder a song is read by, decided ONCE per song and kept for the
 * process: the platform's (SongDecoder) when its extractor finds an audio
 * track and the device has a decoder for that track's codec, else the app's
 * own FFmpeg build (FallbackSongDecoder: WMA, AIFF, APE, WavPack, Musepack,
 * DSD, TTA, and ALAC on phones without an ALAC decoder).
 *
 * Asked, not tried: a song is never started on one decoder and moved to the
 * other after a failure, so playback (SongStream.open) and the beat
 * analysis's copy of the song (MusicFileServer) always read the same decoded
 * samples. A file neither can read fails in the fallback and is passed over
 * as any unplayable song is.
 */
final class SongFormats {
    private static final ConcurrentHashMap<String, Boolean> PLATFORM = new ConcurrentHashMap<>();
    private static final MediaCodecList CODECS = new MediaCodecList(MediaCodecList.REGULAR_CODECS);

    private SongFormats() {}

    static boolean platformDecodes(Context context, Uri uri) {
        String key = uri.toString();
        Boolean known = PLATFORM.get(key);
        if (known != null) return known;
        boolean decodes = probe(context, uri);
        PLATFORM.put(key, decodes);
        return decodes;
    }

    private static boolean probe(Context context, Uri uri) {
        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(context, uri, null);
            for (int index = 0; index < extractor.getTrackCount(); index += 1) {
                MediaFormat format = extractor.getTrackFormat(index);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("audio/")) continue;
                // The first audio track is the one SongDecoder plays.
                return CODECS.findDecoderForFormat(format) != null;
            }
            return false;
        } catch (Exception unreadable) {
            return false;
        } finally {
            extractor.release();
        }
    }
}
