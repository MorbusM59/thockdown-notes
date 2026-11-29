package com.thockdown.soundscapes;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaDataSource;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;

/**
 * One song decoded to 16-bit interleaved STEREO PCM at the file's own rate,
 * a slice at a time, by the platform's decoders (MediaExtractor and
 * MediaCodec): every format the device can play, with no codec shipped in
 * the app. The music renderer resamples it to the output's rate
 * (packages/audio/resampler.ts).
 *
 * Mono is played on both sides; of more than two channels the first two are
 * taken (front left and right in every standard layout).
 *
 * A SEEK goes to the sync point at or before the time asked for, steps over
 * the packets up to a preroll before it without decoding them, and the
 * decoder then drops what precedes the time itself, so a seek lands where it
 * was asked whatever the format's sync spacing or seek index.
 *
 * A CONSTANT-bitrate MP3 is the exception: the platform's extractor seeks it
 * by its Info frame's table of contents, which lands seconds away from the
 * time in a long file while stamping the samples with the time asked for, so
 * the music played was not the music reported (docs/beat-sync-history.md,
 * 2026-11-29). Such a file is read from the exact frame instead
 * (`Mp3Layout`): a second extractor over the file from that frame's byte,
 * whose samples are stamped with their frame's real time. It reads a few
 * kilobytes more than the platform's seek and walks nothing, so a jump is as
 * fast as before.
 */
final class SongDecoder implements AutoCloseable {
    private static final long TIMEOUT_US = 10_000;
    /**
     * Decoded, and dropped, before a seek's time: enough for every codec's
     * state to settle (an MP3's bit reservoir, AAC's and Vorbis's overlapped
     * blocks, Opus's 80 ms preroll).
     */
    private static final long SEEK_PREROLL_US = 500_000;

    private final MediaExtractor extractor = new MediaExtractor();
    /** The extractor packets are read from: `extractor`, or one over the file from an exact mp3 frame (`jumpMp3`). */
    private MediaExtractor source = extractor;
    /** The open file under a jumped source, closed with it. */
    private ParcelFileDescriptor jumpFile = null;
    /** The stream whose channel the jumped source reads: held, since collecting it would close the descriptor. */
    private FileInputStream jumpStream = null;
    /** For a jumped source: the time of its first packet's frame, and the step per packet (`Mp3Layout.frameUs`). */
    private Mp3Layout jumpLayout = null;
    private long jumpBaseUs = 0;
    private long jumpFirstFrame = 0;
    private long jumpPackets = 0;
    private final MediaCodec codec;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private int sampleRate;
    private int channels;
    private boolean inputDone = false;
    private boolean outputDone = false;
    /** Output before this time (microseconds) is dropped: where a seek asked to land. */
    private long dropBeforeUs = 0;

    SongDecoder(Context context, Uri uri, long startUs) throws Exception {
        // Whatever is opened before a failure is released with it: a song that
        // cannot be decoded is passed over (MusicRenderer.startSong), and a
        // codec left open by each one would use up the device's decoders, so
        // every song after would fail too.
        MediaCodec opened = null;
        try {
            extractor.setDataSource(context, uri, null);
            int track = -1;
            MediaFormat format = null;
            for (int index = 0; index < extractor.getTrackCount(); index += 1) {
                MediaFormat candidate = extractor.getTrackFormat(index);
                String mime = candidate.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    track = index;
                    format = candidate;
                    break;
                }
            }
            if (format == null) throw new IllegalArgumentException("No audio in " + uri);
            extractor.selectTrack(track);
            sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            opened = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            opened.configure(format, null, null, 0);
            opened.start();
            if (startUs > 0 && "audio/mpeg".equals(format.getString(MediaFormat.KEY_MIME))) jumpMp3(context, uri, startUs);
            if (startUs > 0 && source != extractor) {
                dropBeforeUs = startUs;
            } else if (startUs > 0) {
                extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
                // A file with no seek index (a VBR MP3 without a Xing table,
                // a WebM without cues) can land far before the time, even at
                // its start. The packets up to a preroll before the time are
                // stepped over unread rather than decoded and dropped, which
                // on a long mix took minutes of silence.
                long prerollFrom = startUs - SEEK_PREROLL_US;
                while (extractor.getSampleTime() >= 0 && extractor.getSampleTime() < prerollFrom) {
                    if (!extractor.advance()) break;
                }
                dropBeforeUs = startUs;
            }
        } catch (Exception error) {
            if (opened != null) opened.release();
            closeJump();
            extractor.release();
            throw error;
        }
        codec = opened;
    }

    /** The file's sample rate; the decoder's output format may correct it once decoding starts. */
    int sampleRate() {
        return sampleRate;
    }

    /** Whether this decoder reads from an exact mp3 frame (`jumpMp3`) rather than the platform's seek. */
    boolean jumped() {
        return source != extractor;
    }

    boolean finished() {
        return outputDone;
    }

    /**
     * The next decoded audio, interleaved stereo, or an empty array when
     * the decoder had nothing ready yet (call again) or the song is over
     * (`finished`).
     */
    short[] next() {
        feedInput();
        while (!outputDone) {
            int index = codec.dequeueOutputBuffer(info, TIMEOUT_US);
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                MediaFormat format = codec.getOutputFormat();
                sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                continue;
            }
            if (index < 0) return new short[0];
            if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
            ByteBuffer buffer = codec.getOutputBuffer(index);
            short[] stereo = new short[0];
            if (buffer != null && info.size > 0) {
                buffer.position(info.offset);
                buffer.limit(info.offset + info.size);
                ShortBuffer samples = buffer.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer();
                int frames = samples.remaining() / Math.max(1, channels);
                int skip = 0;
                if (info.presentationTimeUs < dropBeforeUs) {
                    skip = (int) Math.min(frames, ((dropBeforeUs - info.presentationTimeUs) * sampleRate) / 1_000_000L);
                }
                stereo = new short[(frames - skip) * 2];
                for (int frame = skip; frame < frames; frame += 1) {
                    short left = samples.get(frame * channels);
                    short right = channels > 1 ? samples.get((frame * channels) + 1) : left;
                    stereo[(frame - skip) * 2] = left;
                    stereo[((frame - skip) * 2) + 1] = right;
                }
            }
            codec.releaseOutputBuffer(index, false);
            if (stereo.length > 0 || outputDone) return stereo;
        }
        return new short[0];
    }

    private void feedInput() {
        while (!inputDone) {
            int index = codec.dequeueInputBuffer(0);
            if (index < 0) return;
            ByteBuffer buffer = codec.getInputBuffer(index);
            int size = buffer == null ? -1 : source.readSampleData(buffer, 0);
            if (size < 0) {
                codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                inputDone = true;
                return;
            }
            // A jumped mp3's packets are one frame each, stamped with their frame's time in the whole file, as the
            // whole file's extractor stamps them when it reads from the start.
            long timeUs = source == extractor ? extractor.getSampleTime() : jumpBaseUs + jumpLayout.frameUs(jumpFirstFrame + jumpPackets);
            codec.queueInputBuffer(index, 0, size, timeUs, 0);
            source.advance();
            jumpPackets += 1;
        }
    }

    @Override
    public void close() {
        try {
            codec.stop();
        } catch (RuntimeException ignored) {
            // Already stopped by an error; it is released below either way.
        }
        codec.release();
        closeJump();
        extractor.release();
    }

    /**
     * Reads a constant-bitrate mp3 from the exact frame a preroll before
     * `startUs` (`source`), or leaves `source` the whole file's extractor
     * (the platform's seek) when the file is not one, has no frame where the
     * arithmetic puts it, or the target is within the preroll of the start.
     */
    private void jumpMp3(Context context, Uri uri, long startUs) {
        ParcelFileDescriptor file = null;
        MediaExtractor jumped = null;
        try {
            file = context.getContentResolver().openFileDescriptor(uri, "r");
            if (file == null) return;
            FileInputStream stream = new FileInputStream(file.getFileDescriptor());
            FileChannel channel = stream.getChannel();
            long size = channel.size();
            long tagEnd = Mp3Layout.id3Length(readAt(channel, 0, 10));
            Mp3Layout layout = Mp3Layout.read(readAt(channel, tagEnd, Mp3Layout.HEAD_BYTES), tagEnd);
            if (layout == null) return;
            // The whole file's extractor stamps its first AUDIO packet with this time; frame k is that plus k frames.
            long baseUs = firstAudioUs(layout);
            if (baseUs < 0) return;
            long first = layout.frameOf(startUs - SEEK_PREROLL_US - baseUs);
            if (first == 0) return;
            long windowStart = layout.expected(first) - Mp3Layout.SEARCH_BYTES;
            long at = layout.frameStart(first, readAt(channel, windowStart, layout.windowBytes()), windowStart);
            if (at < 0) return;
            jumped = new MediaExtractor();
            jumped.setDataSource(new FileFrom(channel, at, size));
            if (jumped.getTrackCount() < 1) return;
            jumped.selectTrack(0);
            // The extractor must hand over the frame at `at` as its first packet, or the stamps below are wrong (reading a
            // packet does not advance past it).
            ByteBuffer packet = ByteBuffer.allocate(8192);
            if (jumped.readSampleData(packet, 0) < 4) return;
            byte[] expected = readAt(channel, at, 4);
            for (int index = 0; index < 4; index += 1) if (packet.get(index) != expected[index]) return;
            source = jumped;
            jumpFile = file;
            jumpStream = stream;
            jumpLayout = layout;
            jumpBaseUs = baseUs;
            jumpFirstFrame = first;
            jumped = null;
            file = null;
        } catch (Exception error) {
            // The platform's seek stays in place: a jump is an exactness gain, never a reason a song cannot play.
        } finally {
            if (jumped != null) jumped.release();
            if (file != null) {
                try {
                    file.close();
                } catch (IOException ignored) {
                    // Nothing was read through it.
                }
            }
        }
    }

    /**
     * The time the whole file's extractor stamps on the first AUDIO frame:
     * its first packet's, or its second's when the first is the Info frame
     * (which the extractor may hand over as a packet of its own). -1 when it
     * cannot be told.
     */
    private long firstAudioUs(Mp3Layout layout) {
        ByteBuffer packet = ByteBuffer.allocate(8192);
        int length = extractor.readSampleData(packet, 0);
        long time = extractor.getSampleTime();
        if (length < 0) return -1;
        byte[] bytes = new byte[Math.min(length, 64)];
        packet.position(0);
        packet.get(bytes);
        int sideInfo = layout.version == 3 ? 32 : 17;
        boolean infoFrame = false;
        for (int at : new int[] { 4 + sideInfo, 4 + (layout.version == 3 ? 17 : 9) }) {
            if (at + 4 <= bytes.length) {
                String tag = new String(bytes, at, 4, java.nio.charset.StandardCharsets.ISO_8859_1);
                if (tag.equals("Info") || tag.equals("Xing")) infoFrame = true;
            }
        }
        if (infoFrame) {
            if (!extractor.advance()) return -1;
            time = extractor.getSampleTime();
        }
        extractor.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
        return time;
    }

    private void closeJump() {
        if (source != extractor) source.release();
        source = extractor;
        if (jumpFile != null) {
            try {
                jumpFile.close();
            } catch (IOException ignored) {
                // Only read from.
            }
            jumpFile = null;
            jumpStream = null;
        }
    }

    private static byte[] readAt(FileChannel channel, long position, int length) throws IOException {
        ByteBuffer buffer = ByteBuffer.allocate(length);
        while (buffer.hasRemaining()) {
            int read = channel.read(buffer, position + buffer.position());
            if (read < 0) break;
        }
        byte[] bytes = new byte[buffer.position()];
        buffer.flip();
        buffer.get(bytes);
        return bytes;
    }

    /** The file from byte `offset` on, as if it began there: what the jumped extractor reads. */
    private static final class FileFrom extends MediaDataSource {
        private final FileChannel channel;
        private final long offset;
        private final long size;

        FileFrom(FileChannel channel, long offset, long size) {
            this.channel = channel;
            this.offset = offset;
            this.size = size;
        }

        @Override
        public int readAt(long position, byte[] buffer, int at, int length) throws IOException {
            if (position >= size - offset) return -1;
            return Math.max(0, channel.read(ByteBuffer.wrap(buffer, at, length), offset + position));
        }

        @Override
        public long getSize() {
            return size - offset;
        }

        @Override
        public void close() {
            // The channel belongs to the decoder's file, closed with it.
        }
    }
}
