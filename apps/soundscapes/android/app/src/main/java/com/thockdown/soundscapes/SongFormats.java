package com.thockdown.soundscapes;

import android.content.Context;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.FileNotFoundException;
import java.io.IOException;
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
 * samples.
 *
 * ONLY A DECODER THAT TOOK THE FILE IS KEPT: the platform's when it names a
 * decoder for the track, the fallback once it has opened the file itself. A
 * file that cannot be read now (its folder's grant lost, the documents
 * provider failing) has no answer: asking throws why, nothing is kept, and
 * the next play asks again. Kept as "not the platform's", such a failure sent
 * an mp3 to the fallback, which has no mp3 decoder, until the process ended.
 */
final class SongFormats {
    private static final ConcurrentHashMap<String, Boolean> PLATFORM = new ConcurrentHashMap<>();
    private static final MediaCodecList CODECS = new MediaCodecList(MediaCodecList.REGULAR_CODECS);

    private SongFormats() {}

    /** Whether the platform decodes the song at `uri` (else the fallback does); throws when neither can open it now. */
    static boolean platformDecodes(Context context, Uri uri) throws IOException {
        String key = uri.toString();
        Boolean known = PLATFORM.get(key);
        if (known != null) return known;
        boolean decodes = probe(context, uri);
        PLATFORM.put(key, decodes);
        return decodes;
    }

    private static boolean probe(Context context, Uri uri) throws IOException {
        IOException refused = null;
        MediaExtractor extractor = new MediaExtractor();
        // Opened here rather than by the extractor, so a file that cannot be
        // reached throws its own reason instead of reading as an unknown format.
        try (ParcelFileDescriptor file = context.getContentResolver().openFileDescriptor(uri, "r")) {
            if (file == null) throw new FileNotFoundException("No file for " + uri);
            try {
                extractor.setDataSource(file.getFileDescriptor());
                if (platformHasDecoder(extractor)) return true;
            } catch (IOException unknownContainer) {
                refused = unknownContainer;
            }
        } finally {
            extractor.release();
        }
        try (FallbackSongDecoder taken = new FallbackSongDecoder(context, uri, 0)) {
            return false;
        } catch (IOException unreadable) {
            if (refused != null) unreadable.addSuppressed(refused);
            throw unreadable;
        }
    }

    /** Whether the device has a decoder for the first audio track, the one SongDecoder plays. */
    private static boolean platformHasDecoder(MediaExtractor extractor) {
        for (int index = 0; index < extractor.getTrackCount(); index += 1) {
            MediaFormat format = extractor.getTrackFormat(index);
            String mime = format.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) return CODECS.findDecoderForFormat(format) != null;
        }
        return false;
    }
}
