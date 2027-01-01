package com.thockdown.soundscapes;

import android.content.Context;
import androidx.javascriptengine.JavaScriptIsolate;
import java.util.concurrent.ConcurrentLinkedQueue;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Renders the soundscape in the app's own process, ahead of playback, into
 * its lane of the app's output (OutputLane, AudioOutput).
 *
 * The renderer is the web build's own code (packages/soundscape/soundscapeSandbox.ts,
 * built into assets/soundscape-renderer.js): the generator, the mix and the
 * render-ahead the desktop runs in a worker, run here in a
 * JavaScriptSandbox (androidx.javascriptengine), a V8 isolate the app owns
 * directly. It runs here and not in the WebView because a web page's
 * JavaScript, workers included, is paused once the app is in the
 * background, and the queue ran dry about ten seconds later; nothing about
 * a page's lifecycle reaches this isolate.
 *
 * Its thread waits for something to do rather than polling: the output's
 * progress (OutputLane's report, every half second or faster) or a new configuration wakes it; it
 * then steps the renderer with the true playhead, writes what comes back
 * into the output, and waits again once the renderer returns nothing (the
 * lead is full). Settings changes are spliced against that same playhead,
 * read in this process at the moment of the change, so the margin only has
 * to cover what the device has already been handed.
 *
 * A configuration identical to the one in force is not applied: the web
 * page and the media controls (SoundscapeSession) can both send the same
 * soundscape, and applying it again would re-render from near the playhead
 * and crossfade it into a different take of itself.
 */
final class SoundscapeRenderer {
    interface Listener {
        void onFailure(String message);
    }

    /** Where the visualizer's view of the soundscape goes (`setVisuals`). */
    interface VisualsSink {
        /** What was computed from chunks just rendered (soundscapeRenderer.ts's soundscapeVisualsTake, as JSON), the output's playhead as it arrives, its sample rate, and when that playhead is heard (System.nanoTime). */
        void onVisuals(String visualsJson, long playheadFrame, int sampleRate, long heardNanos);
    }

    /** Chunks per call: about half a second at 48 kHz, well inside the isolate's return limit. */
    private static final int MAX_CHUNKS_PER_STEP = 12;
    /** Beyond what the device holds: a writer block of scheduling slack. */
    private static final double SPLICE_SLACK_SEC = 0.05;

    private final Context context;
    private final OutputLane output;
    private final Listener listener;
    private final Thread thread;
    private final Object signal = new Object();
    /** Settings changes not yet applied, in order: a configuration and, for a transition, its length (0 for a plain configure). */
    private final ConcurrentLinkedQueue<Object[]> pending = new ConcurrentLinkedQueue<>();
    private volatile boolean running = true;
    /** The visualizer's view: the spectrum's bands (0 for none), whether the signals are passed on, where both go, and whether that changed since the renderer last looked. */
    private volatile int spectrumBands = 0;
    private volatile boolean signals = false;
    private volatile VisualsSink visualsSink = null;
    private volatile boolean visualsChanged = false;
    /** OutputLane.enter asked for the stream to be rendered again from the playhead (reEnter). */
    private volatile boolean enterWanted = false;
    private boolean woken = false;
    /** The configuration in force; only the renderer's thread reads or writes it. */
    private String applied = null;
    /** Whether the playback log still waits for the first chunks rendered after a change; only the renderer's thread reads or writes it. */
    private boolean tracingChunks = false;
    /** The length a pending change carries to mean a restart rather than a configure or a transition. */
    private static final double RESTART = -1;

    SoundscapeRenderer(Context context, OutputLane output, Listener listener) {
        this.context = context.getApplicationContext();
        this.output = output;
        this.listener = listener;
        thread = new Thread(this::run, "SoundscapeRenderer");
        thread.start();
    }

    /** New settings (a ConfigureMessage as JSON); applied before the next step. */
    void configure(String configurationJson) {
        pending.add(new Object[] { configurationJson, 0.0 });
        wake();
    }

    /** Change to `configurationJson` by a crossfade of `seconds` from what plays (RenderAhead's transition). */
    void transition(String configurationJson, double seconds) {
        pending.add(new Object[] { configurationJson, seconds });
        wake();
    }

    /** Start `configurationJson` afresh, nothing of what played before carried over (RenderAhead's restart). */
    void restart(String configurationJson) {
        pending.add(new Object[] { configurationJson, RESTART });
        wake();
    }

    /**
     * ENTER FROM SILENCE (OutputLane.enter): the lane dropped its queue past
     * the playhead, so the stream is rendered again from there with the
     * settings as they are now (RenderAheadEngine.enter), and the lane rises
     * from the first frame written.
     */
    void reEnter() {
        enterWanted = true;
        wake();
    }

    /** Compute the spectrum of what is rendered in `bands` log bands (0 for none) and pass on its signals (or not), handing both to `sink`. */
    void setVisuals(int bands, boolean withSignals, VisualsSink sink) {
        visualsSink = sink;
        spectrumBands = bands;
        signals = withSignals;
        // Signals carry the frame they are heard at and are rendered seconds ahead: the ordinary bursts bring them in time.
        output.setResponsive(bands > 0);
        visualsChanged = true;
        wake();
    }

    /** Called by the output as it plays. */
    void wake() {
        synchronized (signal) {
            woken = true;
            signal.notifyAll();
        }
    }

    void close() {
        running = false;
        wake();
        // Closed from its own thread when it reports a failure: it ends by itself.
        if (Thread.currentThread() == thread) return;
        try {
            thread.join(1000);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void run() {
        JavaScriptIsolate isolate = null;
        try {
            long openNanos = System.nanoTime();
            isolate = SharedSandbox.openRendererIsolate(context, SharedSandbox.SOUNDSCAPE_RENDERER);
            PlaybackLog.add("soundscape renderer: sandbox open in " + (System.nanoTime() - openNanos) / 1_000_000 + " ms");
            JSONObject init = new JSONObject();
            init.put("sampleRate", output.sampleRate);
            init.put("seed", (int) (System.nanoTime() & 0x7fffffff));
            init.put("spliceMarginSec", output.committedSec() + SPLICE_SLACK_SEC);
            isolate.evaluateJavaScriptAsync("soundscapeInit(" + JSONObject.quote(init.toString()) + ")").get();

            while (running) {
                Object[] change;
                while ((change = pending.poll()) != null) {
                    String configuration = (String) change[0];
                    double seconds = (Double) change[1];
                    // A restart is applied even when the settings are the same: what changes is where they start from.
                    if (seconds != RESTART && configuration.equals(applied)) continue;
                    // A plain configure carries the whole settings, so one
                    // followed by another is superseded before it is heard:
                    // a slider dragged faster than the renderer applies
                    // changes splices the latest only, rather than each step
                    // in turn, every one a rewind and a round trip later.
                    Object[] following = pending.peek();
                    if (seconds == 0 && following != null && (Double) following[1] == 0) continue;
                    applied = configuration;
                    long askedNanos = System.nanoTime();
                    // The playhead first, so a splice is measured from now.
                    isolate.evaluateJavaScriptAsync("soundscapeStep(" + output.playheadFrame() + ", 0)").get();
                    isolate.evaluateJavaScriptAsync(seconds == RESTART
                        ? "soundscapeRestart(" + JSONObject.quote(configuration) + ")"
                        : seconds > 0
                        ? "soundscapeTransition(" + JSONObject.quote(configuration) + ", " + seconds + ")"
                        : "soundscapeConfigure(" + JSONObject.quote(configuration) + ")").get();
                    // A lane held silent for this change (LaneFade.holdSilent) rises from its first frame.
                    output.armEntry();
                    PlaybackLog.add("soundscape renderer: " + (seconds == RESTART ? "restart" : seconds > 0 ? "transition" : "configure")
                        + " applied in " + (System.nanoTime() - askedNanos) / 1_000_000 + " ms");
                    tracingChunks = true;
                }
                if (enterWanted) {
                    enterWanted = false;
                    isolate.evaluateJavaScriptAsync("soundscapeStep(" + output.playheadFrame() + ", 0)").get();
                    isolate.evaluateJavaScriptAsync("soundscapeEnter()").get();
                    output.armReEntry();
                    PlaybackLog.add("soundscape renderer: entered from silence");
                }
                if (visualsChanged) {
                    visualsChanged = false;
                    // The playhead first, so what is handed out again starts from now.
                    isolate.evaluateJavaScriptAsync("soundscapeStep(" + output.playheadFrame() + ", 0)").get();
                    isolate.evaluateJavaScriptAsync("soundscapeVisuals(" + spectrumBands + ", " + (signals ? 1 : 0) + ", " + output.sampleRate + ")").get();
                }
                String result = isolate.evaluateJavaScriptAsync(
                    "soundscapeStep(" + output.playheadFrame() + ", " + MAX_CHUNKS_PER_STEP + ", " + (output.committedSec() + SPLICE_SLACK_SEC) + ")").get();
                JSONArray chunks = new JSONArray(result);
                if (tracingChunks && chunks.length() > 0) {
                    tracingChunks = false;
                    PlaybackLog.add("soundscape renderer: first chunks after the change written");
                }
                for (int index = 0; index < chunks.length(); index += 1) {
                    JSONObject chunk = chunks.getJSONObject(index);
                    output.write(chunk.getLong("s"), SharedSandbox.decodeHalfScale(chunk.getString("d")));
                }
                if (chunks.length() > 0 && (spectrumBands > 0 || signals)) {
                    String visuals = isolate.evaluateJavaScriptAsync("soundscapeVisualsTake()").get();
                    VisualsSink sink = visualsSink;
                    long playhead = output.playheadFrame();
                    if (sink != null) sink.onVisuals(visuals, playhead, output.sampleRate, output.heardNanos(playhead));
                }
                if (chunks.length() > 0) continue;
                synchronized (signal) {
                    while (running && !woken) signal.wait();
                    woken = false;
                }
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } catch (Exception error) {
            if (running) listener.onFailure("Soundscape renderer stopped: " + error);
        } finally {
            if (isolate != null) SharedSandbox.close(isolate);
        }
    }
}
