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
 * An MP3 is the exception: the platform's extractor seeks it by its Info or
 * Xing frame's table of contents, which lands a second or more away from the
 * time while stamping the samples with the time asked for, so the music
 * played was not the music reported (docs/beat-sync-history.md, 2026-11-29
 * and 2026-12-07). Such a file is read from the exact frame instead: a
 * second extractor over the file from that frame's byte, whose samples are
 * stamped with their frame's real time. A constant-bitrate file's frame is
 * found by arithmetic (`Mp3Layout`), a variable-bitrate one's from the frame
 * index built once per song in the background (`Mp3FrameIndex`), so a jump
 * reads a few kilobytes more than the platform's seek and walks nothing.
 */
final class SongDecoder implements SongStream {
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
    /** For a jumped source: the packets handed to the codec so far, each one frame (their stamps), and its frame length. */
    private long jumpPackets = 0;
    private long jumpPacketUs = 0;
    /**
     * For a jumped source: how many decoded frames to drop, counted from its
     * first output, so that its output is the music played from the start
     * reaches at the time asked for (`jumpMp3`). -1 when not jumped.
     */
    private long jumpDropFrames = -1;
    private long jumpDecodedFrames = 0;
    private final MediaCodec codec;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private int sampleRate;
    private int channels;
    private boolean inputDone = false;
    private boolean outputDone = false;
    /**
     * The frame the song's audio ENDS at, counted from its start: decoded
     * frames from there on are the encoder's padding and are dropped. The
     * platform trims an AAC file's priming ("encoder-delay") but plays its
     * padding, which between two tracks of one album is heard as a gap
     * (docs/fades.md, "Songs chained with no gap"; GaplessDecodeTest). The
     * track's duration is its media header's -- priming and audio, without
     * the padding (its last packet's stts entry is cut short) -- so the
     * audio ends at the duration less the priming, whatever the extractor
     * reports as "encoder-padding". An MP3's LAME delay and
     * padding the platform already trims: no end there.
     */
    private long endFrame = Long.MAX_VALUE;
    /** The frame of the song the next decoded frame handed on is (from the seek's time on). */
    private long nextFrame = 0;
    /** The track's format as read, for a test's report. */
    private String formatText = "";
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
            formatText = format.toString();
            if ("audio/mp4a-latm".equals(format.getString(MediaFormat.KEY_MIME)) && format.containsKey(MediaFormat.KEY_DURATION)) {
                int delay = format.containsKey("encoder-delay") ? format.getInteger("encoder-delay") : 0;
                endFrame = Math.round(format.getLong(MediaFormat.KEY_DURATION) * (double) sampleRate / 1_000_000.0) - delay;
            }
            nextFrame = Math.max(0, Math.round(startUs * (double) sampleRate / 1_000_000.0));
            opened = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            opened.configure(format, null, null, 0);
            opened.start();
            if (startUs > 0 && "audio/mpeg".equals(format.getString(MediaFormat.KEY_MIME))) jumpMp3(context, uri, startUs);
            if (startUs > 0 && source == extractor) {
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
    @Override
    public int sampleRate() {
        return sampleRate;
    }

    /** Whether this decoder reads from an exact mp3 frame (`jumpMp3`) rather than the platform's seek. */
    boolean jumped() {
        return source != extractor;
    }

    @Override
    public boolean finished() {
        return outputDone;
    }

    /**
     * The next decoded audio, interleaved stereo, or an empty array when
     * the decoder had nothing ready yet (call again) or the song is over
     * (`finished`).
     */
    @Override
    public short[] next() {
        feedInput();
        while (!outputDone) {
            int index = codec.dequeueOutputBuffer(info, TIMEOUT_US);
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                MediaFormat format = codec.getOutputFormat();
                int stated = sampleRate;
                sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                // HE-AAC may be stated at half the rate it decodes to: the frames counted at the stated rate are recounted
                // at the real one, or the song would end halfway.
                if (endFrame != Long.MAX_VALUE) endFrame = atRate(endFrame, stated, sampleRate);
                nextFrame = atRate(nextFrame, stated, sampleRate);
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
                if (jumpDropFrames >= 0) {
                    skip = (int) Math.max(0, Math.min(frames, jumpDropFrames - jumpDecodedFrames));
                    jumpDecodedFrames += frames;
                } else if (info.presentationTimeUs < dropBeforeUs) {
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
            if (stereo.length > 0 && endFrame != Long.MAX_VALUE) {
                int keep = (int) Math.max(0, Math.min(stereo.length / 2, endFrame - nextFrame));
                if (keep < stereo.length / 2) stereo = java.util.Arrays.copyOf(stereo, keep * 2);
                nextFrame += stereo.length / 2;
            }
            if (stereo.length > 0 || outputDone) return stereo;
        }
        return new short[0];
    }

    /** `frame`, counted at the rate `from`, counted at the rate `to`: the same moment of the song. */
    static long atRate(long frame, int from, int to) {
        return from == to || from <= 0 ? frame : Math.round(frame * (double) to / from);
    }

    @Override
    public String formatText() {
        return formatText;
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
            // A jumped mp3's packets are one frame each; their stamps only need to rise, since what is dropped from a
            // jumped source is counted in decoded frames (`jumpDropFrames`), not read from the stamps.
            long timeUs = source == extractor ? extractor.getSampleTime() : jumpPackets * jumpPacketUs;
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
     * Reads an mp3 from the exact frame a preroll before `startUs` (`source`):
     * a constant-bitrate one's found by arithmetic, a variable-bitrate one's
     * from its frame index (`Mp3FrameIndex`). Leaves `source` the whole
     * file's extractor (the platform's seek) when the frame cannot be found
     * that way, or the target is within the preroll of the start. A VBR
     * file's jump waits for its index if it is still being built.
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
            long leading = framesBeforeAudio(layout);
            if (leading < 0) return;
            long first = layout.frameOf(startUs - SEEK_PREROLL_US);
            if (first == 0) return;
            long at;
            if (layout.constant) {
                long windowStart = layout.expected(first) - Mp3Layout.SEARCH_BYTES;
                at = layout.frameStart(first, readAt(channel, windowStart, layout.windowBytes()), windowStart);
            } else {
                // A VBR file's frame comes from its index, built when the song was started or prepared; still being
                // built, the jump waits for it rather than landing by the platform's coarse seek.
                Mp3FrameIndex index = Mp3FrameIndex.await(context, uri);
                if (index == null) return;
                at = index.frameStart(first, channel);
            }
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
            // Played from the start, decoded frame n is audio sample n - leading + T, T being what the codec trims at
            // the start of a stream; a jumped stream's decoded frame i is audio sample first x frame + i + T, the same
            // codec trimming the same T at its own start. So the frame asked for is reached after dropping this many,
            // whatever T is: the platform's own trimming cancels rather than being restated here.
            jumpDropFrames = (startUs * layout.sampleRate) / 1_000_000L - leading - first * layout.samplesPerFrame;
            jumpPacketUs = layout.frameUs(1);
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
     * Decoded frames the whole file's extractor puts before the first audio
     * frame when it reads from the start: one frame's worth when it hands the
     * Info frame over as a packet of its own (which decodes to silence), else
     * none. -1 when it cannot be told.
     */
    private long framesBeforeAudio(Mp3Layout layout) {
        ByteBuffer packet = ByteBuffer.allocate(8192);
        int length = extractor.readSampleData(packet, 0);
        if (length < 0) return -1;
        byte[] bytes = new byte[Math.min(length, 64)];
        packet.position(0);
        packet.get(bytes);
        for (int at : new int[] { 4 + (layout.version == 3 ? 32 : 17), 4 + (layout.version == 3 ? 17 : 9) }) {
            if (at + 4 <= bytes.length) {
                String tag = new String(bytes, at, 4, java.nio.charset.StandardCharsets.ISO_8859_1);
                if (tag.equals("Info") || tag.equals("Xing")) return layout.samplesPerFrame;
            }
        }
        return 0;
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
