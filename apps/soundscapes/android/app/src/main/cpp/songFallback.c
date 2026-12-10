/* See songFallback.h. */
#include "songFallback.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>

/* Highest output rate: DSD's decoded rate is halved until it is at most this. */
#define MAX_OUTPUT_RATE 96000
/* Decoded, and dropped, before a seek's target, so every codec's state has settled. Output frames per second x this. */
#define SEEK_PREROLL_SEC 0.5
#define IO_BUFFER 65536

struct SongFallback {
    int fd;
    int64_t size;
    /* Where the next read starts: the file is read with pread, so the caller's own descriptor offset is untouched. */
    int64_t offset;
    AVIOContext *io;
    AVFormatContext *format;
    AVCodecContext *codec;
    SwrContext *convert;
    AVPacket *packet;
    AVFrame *frame;
    int stream;
    int in_rate;
    int out_rate;
    int channels;
    /* Output frame the next frame handed out is: frames before `target` are dropped. -1 until a timestamp says. */
    int64_t position;
    int64_t target;
    /* Converted, not yet handed out: `pending_frames` frames at `pending + pending_at * 2 * channels`. */
    int16_t *pending;
    int pending_capacity;
    int pending_frames;
    int pending_at;
    int input_done;
    int output_done;
    /*
     * Whether a seek decodes from the start and counts. ASF (WMA) packets'
     * timestamps are those of the packet rather than of its first sample, so a
     * seek by timestamp landed tens of samples off (measured with
     * apps/soundscapes/android/ffmpeg/testSongFallback.sh); every other container here seeks exactly.
     */
    int seek_by_counting;
};

static int read_packet(void *opaque, uint8_t *buffer, int length) {
    SongFallback *song = opaque;
    ssize_t got = pread(song->fd, buffer, (size_t) length, (off_t) song->offset);
    if (got == 0) return AVERROR_EOF;
    if (got < 0) return AVERROR(errno);
    song->offset += got;
    return (int) got;
}

static int64_t seek_io(void *opaque, int64_t offset, int whence) {
    SongFallback *song = opaque;
    if (whence & AVSEEK_SIZE) return song->size;
    whence &= ~AVSEEK_FORCE;
    int64_t at = whence == SEEK_SET ? offset : whence == SEEK_CUR ? song->offset + offset : whence == SEEK_END ? song->size + offset : -1;
    if (at < 0) return AVERROR(EINVAL);
    song->offset = at;
    return at;
}

static void fail(char *error, int length, const char *what, int code) {
    if (!error || length <= 0) return;
    char reason[128] = "";
    if (code < 0) av_strerror(code, reason, sizeof reason);
    snprintf(error, (size_t) length, "%s%s%s", what, reason[0] ? ": " : "", reason);
}

/* A converter from the decoder's format to signed 16-bit at the output rate, channel count kept. */
static int open_converter(SongFallback *song) {
    swr_free(&song->convert);
    AVChannelLayout layout;
    av_channel_layout_default(&layout, song->channels);
    int code = swr_alloc_set_opts2(&song->convert, &layout, AV_SAMPLE_FMT_S16, song->out_rate,
                                   &layout, song->codec->sample_fmt, song->in_rate, 0, NULL);
    av_channel_layout_uninit(&layout);
    if (code < 0) return code;
    return swr_init(song->convert);
}

SongFallback *song_fallback_open(int fd, char *error, int error_length) {
    SongFallback *song = calloc(1, sizeof *song);
    if (!song) return NULL;
    song->fd = dup(fd);
    struct stat info;
    if (song->fd < 0 || fstat(song->fd, &info) != 0) {
        fail(error, error_length, "file not readable", 0);
        goto failed;
    }
    song->size = info.st_size;
    uint8_t *buffer = av_malloc(IO_BUFFER);
    song->io = avio_alloc_context(buffer, IO_BUFFER, 0, song, read_packet, NULL, seek_io);
    song->format = avformat_alloc_context();
    if (!song->io || !song->format) goto failed;
    song->format->pb = song->io;
    int code = avformat_open_input(&song->format, NULL, NULL, NULL);
    if (code < 0) {
        fail(error, error_length, "not a known container", code);
        goto failed;
    }
    code = avformat_find_stream_info(song->format, NULL);
    if (code < 0) {
        fail(error, error_length, "no stream info", code);
        goto failed;
    }
    const AVCodec *decoder = NULL;
    song->stream = av_find_best_stream(song->format, AVMEDIA_TYPE_AUDIO, -1, -1, &decoder, 0);
    if (song->stream < 0 || !decoder) {
        fail(error, error_length, "no decodable audio", song->stream);
        goto failed;
    }
    AVStream *stream = song->format->streams[song->stream];
    for (unsigned index = 0; index < song->format->nb_streams; index += 1) {
        if ((int) index != song->stream) song->format->streams[index]->discard = AVDISCARD_ALL;
    }
    song->codec = avcodec_alloc_context3(decoder);
    if (!song->codec) goto failed;
    code = avcodec_parameters_to_context(song->codec, stream->codecpar);
    if (code >= 0) code = avcodec_open2(song->codec, decoder, NULL);
    if (code < 0) {
        fail(error, error_length, "decoder refused the stream", code);
        goto failed;
    }
    song->in_rate = song->codec->sample_rate;
    song->channels = song->codec->ch_layout.nb_channels;
    if (song->in_rate <= 0 || song->channels <= 0) {
        fail(error, error_length, "no sample rate or channels", 0);
        goto failed;
    }
    song->out_rate = song->in_rate;
    while (song->out_rate > MAX_OUTPUT_RATE && song->out_rate % 2 == 0) song->out_rate /= 2;
    code = open_converter(song);
    if (code < 0) {
        fail(error, error_length, "no converter", code);
        goto failed;
    }
    song->seek_by_counting = strcmp(song->format->iformat->name, "asf") == 0;
    song->packet = av_packet_alloc();
    song->frame = av_frame_alloc();
    if (!song->packet || !song->frame) goto failed;
    song->position = 0;
    song->target = 0;
    return song;
failed:
    song_fallback_close(song);
    return NULL;
}

int song_fallback_rate(const SongFallback *song) {
    return song->out_rate;
}

int64_t song_fallback_frames(const SongFallback *song) {
    const AVStream *stream = song->format->streams[song->stream];
    if (stream->duration > 0) return av_rescale_q(stream->duration, stream->time_base, (AVRational) { 1, song->out_rate });
    if (song->format->duration > 0) return av_rescale(song->format->duration, song->out_rate, AV_TIME_BASE);
    return -1;
}

const char *song_fallback_codec(const SongFallback *song) {
    return song->codec->codec->name;
}

/* The output frame a decoded frame's first sample is, from its timestamp; -1 without one. */
static int64_t output_frame_of(const SongFallback *song, const AVFrame *frame) {
    int64_t pts = frame->best_effort_timestamp;
    if (pts == AV_NOPTS_VALUE) pts = frame->pts;
    if (pts == AV_NOPTS_VALUE) return -1;
    const AVStream *stream = song->format->streams[song->stream];
    if (stream->start_time != AV_NOPTS_VALUE) pts -= stream->start_time;
    return av_rescale_q_rnd(pts, stream->time_base, (AVRational) { 1, song->out_rate }, AV_ROUND_NEAR_INF | AV_ROUND_PASS_MINMAX);
}

/*
 * Clears the decoder and the converter for a new position. The decoder is
 * reopened rather than flushed: a flush leaves some decoders' filter state in
 * place (DSD's), and the first output after it then differed from a fresh
 * decode's.
 */
static void restart(SongFallback *song) {
    const AVCodec *decoder = song->codec->codec;
    AVCodecContext *fresh = avcodec_alloc_context3(decoder);
    if (fresh && avcodec_parameters_to_context(fresh, song->format->streams[song->stream]->codecpar) >= 0
        && avcodec_open2(fresh, decoder, NULL) >= 0) {
        avcodec_free_context(&song->codec);
        song->codec = fresh;
    } else {
        avcodec_free_context(&fresh);
        avcodec_flush_buffers(song->codec);
    }
    open_converter(song);
    song->pending_frames = 0;
    song->pending_at = 0;
    song->input_done = 0;
    song->output_done = 0;
}

int song_fallback_seek(SongFallback *song, int64_t frame) {
    if (frame < 0) frame = 0;
    song->target = frame;
    const AVStream *stream = song->format->streams[song->stream];
    int64_t from = frame - (int64_t) (SEEK_PREROLL_SEC * song->out_rate);
    int code = -1;
    if (from > 0 && !song->seek_by_counting) {
        int64_t ts = av_rescale_q(from, (AVRational) { 1, song->out_rate }, stream->time_base);
        if (stream->start_time != AV_NOPTS_VALUE) ts += stream->start_time;
        code = av_seek_frame(song->format, song->stream, ts, AVSEEK_FLAG_BACKWARD);
    }
    if (code < 0) {
        /* From the start: the target is reached by counting. */
        code = avformat_seek_file(song->format, song->stream, INT64_MIN, 0, 0, 0);
        if (code < 0) code = av_seek_frame(song->format, song->stream, 0, AVSEEK_FLAG_BYTE);
        restart(song);
        song->position = 0;
        return code < 0 ? code : 0;
    }
    restart(song);
    /* Read from the first decoded frame's timestamp. */
    song->position = -1;
    return 0;
}

/* Converts `frame` into `pending`. Frames whose position is still unknown take theirs from the timestamp. */
static int convert(SongFallback *song, AVFrame *frame) {
    if (song->position < 0) {
        int64_t at = output_frame_of(song, frame);
        if (at < 0) {
            /* No timestamps after a seek: the only exact way left is from the start. */
            int64_t target = song->target;
            int code = avformat_seek_file(song->format, song->stream, INT64_MIN, 0, 0, 0);
            if (code < 0) return code;
            restart(song);
            song->position = 0;
            song->target = target;
            return 0;
        }
        song->position = at;
    }
    int room = swr_get_out_samples(song->convert, frame ? frame->nb_samples : 0);
    if (room < 0) return room;
    int needed = room * song->channels;
    if (needed > song->pending_capacity) {
        int16_t *grown = realloc(song->pending, (size_t) needed * sizeof(int16_t));
        if (!grown) return AVERROR(ENOMEM);
        song->pending = grown;
        song->pending_capacity = needed;
    }
    uint8_t *out = (uint8_t *) song->pending;
    int made = swr_convert(song->convert, &out, room,
                           frame ? (const uint8_t **) frame->extended_data : NULL, frame ? frame->nb_samples : 0);
    if (made < 0) return made;
    song->pending_frames = made;
    song->pending_at = 0;
    /* Drop what precedes the target. */
    if (song->position < song->target) {
        int64_t skip = song->target - song->position;
        if (skip > made) skip = made;
        song->pending_at = (int) skip;
        song->pending_frames -= (int) skip;
        song->position += skip;
    }
    return 0;
}

/* Decodes until something is pending or the song is over. */
static int refill(SongFallback *song) {
    while (song->pending_frames == 0 && !song->output_done) {
        int code = avcodec_receive_frame(song->codec, song->frame);
        if (code == 0) {
            code = convert(song, song->frame);
            av_frame_unref(song->frame);
            if (code < 0) return code;
            continue;
        }
        if (code == AVERROR_EOF) {
            /* Whatever the converter still holds. */
            code = convert(song, NULL);
            if (code < 0) return code;
            song->output_done = 1;
            break;
        }
        if (code != AVERROR(EAGAIN)) return code;
        if (song->input_done) {
            avcodec_send_packet(song->codec, NULL);
            continue;
        }
        code = av_read_frame(song->format, song->packet);
        if (code == AVERROR_EOF) {
            song->input_done = 1;
            avcodec_send_packet(song->codec, NULL);
            continue;
        }
        if (code < 0) return code;
        if (song->packet->stream_index == song->stream) {
            code = avcodec_send_packet(song->codec, song->packet);
            /* A damaged packet is passed over, as a player would. */
            if (code < 0 && code != AVERROR(EAGAIN) && code != AVERROR_INVALIDDATA) {
                av_packet_unref(song->packet);
                return code;
            }
        }
        av_packet_unref(song->packet);
    }
    return 0;
}

int song_fallback_read(SongFallback *song, int16_t *out, int capacity) {
    int written = 0;
    while (written < capacity) {
        int code = refill(song);
        if (code < 0) return written > 0 ? written : code;
        if (song->pending_frames == 0) break;
        int take = song->pending_frames < capacity - written ? song->pending_frames : capacity - written;
        const int16_t *from = song->pending + (size_t) song->pending_at * song->channels;
        for (int index = 0; index < take; index += 1) {
            int16_t left = from[index * song->channels];
            int16_t right = song->channels > 1 ? from[index * song->channels + 1] : left;
            out[(written + index) * 2] = left;
            out[(written + index) * 2 + 1] = right;
        }
        written += take;
        song->pending_at += take;
        song->pending_frames -= take;
        song->position += take;
    }
    return written;
}

void song_fallback_close(SongFallback *song) {
    if (!song) return;
    av_frame_free(&song->frame);
    av_packet_free(&song->packet);
    swr_free(&song->convert);
    avcodec_free_context(&song->codec);
    avformat_close_input(&song->format);
    if (song->io) {
        av_freep(&song->io->buffer);
        avio_context_free(&song->io);
    }
    if (song->fd >= 0) close(song->fd);
    free(song->pending);
    free(song);
}
