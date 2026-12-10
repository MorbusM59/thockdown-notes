/* Host check for songFallback.c (testSongFallback.sh): seeking to frame s and reading equals the whole-file decode from s. */
#include "songFallback.h"
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int main(int argc, char **argv) {
    int fd = open(argv[1], O_RDONLY); char err[256];
    SongFallback *s = song_fallback_open(fd, err, sizeof err);
    if (!s) { printf("FAIL open %s: %s\n", argv[1], err); return 1; }
    int rate = song_fallback_rate(s);
    size_t cap = 0, n = 0; int16_t *all = NULL; int16_t buf[8192];
    for (;;) { int got = song_fallback_read(s, buf, 4096); if (got <= 0) break;
        if (n + got > cap) { cap = (n + got) * 2; all = realloc(all, cap * 4); }
        memcpy(all + n * 2, buf, got * 4); n += got; }
    long tol = argc > 2 ? atol(argv[2]) : 0;
    int bad = 0; long worst = 0;
    long points[] = { 1, 4096, rate / 3, rate * 2 + 17, (long) (n / 2) + 5, (long) n - rate / 2, (long) n - 3000 };
    for (int p = 0; p < 7; p++) {
        long at = points[p]; if (at < 0 || at >= (long) n) continue;
        song_fallback_seek(s, at);
        int got = song_fallback_read(s, buf, 2048);
        /* best alignment offset within +-tol */
        long best = 99999; double bestErr = 1e18;
        for (long d = -tol; d <= tol; d++) { double e = 0; int c = 0;
            for (int i = 0; i < got && at + d + i < (long) n; i++) { if (at + d + i < 0) continue;
                double x = buf[i*2] - all[(at + d + i)*2]; e += x*x; c++; }
            if (c && e / c < bestErr) { bestErr = e / c; best = d; } }
        if (best != 0 || bestErr > (tol ? 4.0 : 0)) { bad = 1; }
        if (labs(best) > worst) worst = labs(best);
        printf("  seek %ld: offset %ld mse %.2f\n", at, best, bestErr);
    }
    printf("%s %s codec=%s rate=%d frames=%zu stated=%lld\n", bad ? "FAIL" : "ok", argv[1], song_fallback_codec(s), rate, n, (long long) song_fallback_frames(s));
    song_fallback_close(s); return bad;
}
