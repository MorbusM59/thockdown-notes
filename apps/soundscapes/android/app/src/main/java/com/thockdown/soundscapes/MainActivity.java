package com.thockdown.soundscapes;

import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.PixelCopy;
import android.webkit.WebView;
import java.util.function.IntConsumer;
import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.ViewTreeObserver;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /**
     * The intent extra naming where the app opens (the home-screen widget,
     * HomeWidget): "dashboard", "pool" (the dashboard's pool song list) or
     * "visualizer". Handed to the page through LaunchPlugin.
     */
    static final String LAUNCH_TARGET = "com.thockdown.soundscapes.LAUNCH_TARGET";
    /** How long the launch overlay takes to fade into the page once the page is ready. */
    private static final long LAUNCH_FADE_MS = 200;
    /** The launch image's width as a share of the screen's shorter side. */
    private static final float LAUNCH_IMAGE_WIDTH_FRACTION = 0.8f;

    /**
     * Covers the whole window from the first frame until the page is ready:
     * launch_image centred on launch_background. The system splash cannot
     * place an image of our choosing (it draws only an icon, and only when
     * the launcher asks for one), so the image is drawn here, by the app,
     * where it looks the same however the app was started.
     */
    private View launchOverlay;
    /** The WebView's accessibility importance before the overlay hid it, restored when it goes. */
    private int webViewAccessibility;

    static final int MIN_DISPLAY_SCALE = 1;
    static final int MAX_DISPLAY_SCALE = 2;
    private static final String DISPLAY_PREFERENCES = "display";
    /**
     * The visualizer's x n mode (applied only while it is open): the WebView is laid out at 1/n of its parent and drawn n
     * times larger, into a hardware layer of its own size. The page sees a
     * screen n times smaller, so everything on it is n times larger and
     * there are n squared fewer pixels to draw: every filter, mask and
     * canvas costs that much less. Making things larger inside the page
     * (desktop's double mode) cannot do that, since a WebView always
     * rasterizes at the screen's own resolution.
     */
    private int displayScale = MIN_DISPLAY_SCALE;
    private static final android.graphics.Paint UNFILTERED_LAYER = new android.graphics.Paint();
    static { UNFILTERED_LAYER.setFilterBitmap(false); }
    private static final String LANDSCAPE_KEY = "landscape";
    /**
     * The visualizer's orientation, a switch the reader turns rather than the
     * phone's sensor: portrait or landscape, either way up. It applies only
     * while the visualizer is open (visualizerOpen); the rest of the app is
     * always portrait, the manifest's default.
     */
    private boolean landscape = false;
    private boolean visualizerOpen = false;
    /** The x n mode the WebView is laid out for now (applyDisplayScale). */
    private int appliedScale = MIN_DISPLAY_SCALE;
    /**
     * A change of x n mode is one frame on screen, not several: the WebView's
     * scale is a view property and takes effect on the next frame, while its
     * new size reaches the page, is laid out and painted several frames
     * later, so between the two the old picture is drawn at the new scale
     * (a page half the screen's size in its top-left quarter, or twice the
     * screen's). So the screen as it was is copied (PixelCopy) and laid over
     * the window, the change is made under it, and the copy is taken away
     * only once the page reports that it has rendered for the new size
     * (revealDisplay, from the page's Display.ready) and the WebView has
     * drawn that state (postVisualStateCallback).
     */
    private ImageView scaleCover;
    /** Takes the cover away if the page never reports: it must not freeze the screen. */
    private static final long SCALE_COVER_BOUND_MS = 1000;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    /**
     * A ROTATION (the visualizer turned into or out of landscape) is one
     * frame on screen too, but a copy of the portrait screen cannot cover a
     * landscape window. The window manager already shows its own still of
     * the old orientation while it rotates, and keeps it until the window
     * draws in the new one; so while the parent's size has flipped between
     * portrait and landscape, the window does not draw (an OnPreDrawListener
     * declining every draw) until the page reports it has rendered at the new
     * size (revealDisplay). Layout is not held, so the WebView takes its new
     * size and the page lays out and renders meanwhile. Without this the
     * window drew the WebView at its new size before the page had, its
     * uncovered part in the WebView's background. Bounded like the cover.
     * Not covered by a device test: the CI emulator (headless, swiftshader)
     * exits on any rotation, so this is checked on a phone; logcat
     * ThockDisplay says whether the page or the BOUND ended each hold.
     */
    private ViewTreeObserver.OnPreDrawListener rotationHold;
    private long rotationGeneration = 0;
    private long coverGeneration = 0;

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        takeLaunchTarget(intent);
    }

    /** A launch target in `intent` goes to the page once (LaunchPlugin), and is removed so a recreation does not repeat it. */
    private void takeLaunchTarget(android.content.Intent intent) {
        if (intent == null) return;
        String target = intent.getStringExtra(LAUNCH_TARGET);
        if (target == null) return;
        intent.removeExtra(LAUNCH_TARGET);
        LaunchPlugin.deliver(target);
    }

    @Override
    public void onStart() {
        super.onStart();
        AudioOutput.setBackground(false);
        MusicSession.get(this).setForeground(true);
    }

    @Override
    public void onStop() {
        // Screen off or another app in front: the output plays from a deep
        // buffer (AudioOutput, THE DEVICE BUFFER).
        AudioOutput.setBackground(true);
        MusicSession.get(this).setForeground(false);
        super.onStop();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Before super.onCreate, as the splash library requires. The system
        // splash (launch_background, no icon) is released on the app's first
        // frame, which is the launch overlay in the same colour.
        SplashScreen.installSplashScreen(this);
        // Local plugins must be registered before the bridge is created.
        registerPlugin(BackgroundAudioPlugin.class);
        registerPlugin(MusicPlugin.class);
        registerPlugin(LaunchPlugin.class);
        registerPlugin(DisplayPlugin.class);
        registerPlugin(AudioRoutePlugin.class);
        super.onCreate(savedInstanceState);
        // The music files, served to the page for the visualizer's beat analysis.
        getBridge().setWebViewClient(new MusicFileServer(getBridge()));
        // The page draws its own scrollbar (src/PageScrollbar.tsx), the only
        // way it scrolls; the WebView's would be a second one beside it,
        // drawn by the view itself where the page's styles cannot reach it.
        getBridge().getWebView().setVerticalScrollBarEnabled(false);
        getBridge().getWebView().setHorizontalScrollBarEnabled(false);
        // Android's WebView raises any font below 8 CSS px to 8 (WebSettings'
        // minimum font sizes); the visualizer's double size draws its text at
        // half size in a half-resolution page, down to 3 CSS px, so the floor
        // made letters larger than their boxes. The page sets its own sizes.
        getBridge().getWebView().getSettings().setMinimumFontSize(1);
        getBridge().getWebView().getSettings().setMinimumLogicalFontSize(1);
        addLaunchOverlay();
        takeLaunchTarget(getIntent());
        SharedPreferences display = getSharedPreferences(DISPLAY_PREFERENCES, MODE_PRIVATE);
        landscape = display.getBoolean(LANDSCAPE_KEY, false);
        View webView = getBridge().getWebView();
        // The app turns only for the visualizer's landscape (it is otherwise
        // held in portrait), and that turn is a cut rather than the system's
        // rotating animation: with the draw hold (holdForRotation) the old
        // picture stays until the new one is ready, then changes in one frame.
        WindowManager.LayoutParams attributes = getWindow().getAttributes();
        attributes.rotationAnimation = WindowManager.LayoutParams.ROTATION_ANIMATION_JUMPCUT;
        getWindow().setAttributes(attributes);
        // Whatever the page has not drawn yet is the app's own dark rather than the WebView's default white.
        webView.setBackgroundColor(ContextCompat.getColor(this, R.color.launch_background));
        ((View) webView.getParent()).addOnLayoutChangeListener((parent, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l == or - ol && b - t == ob - ot) return;
            boolean wasLandscape = or - ol > ob - ot;
            boolean isLandscape = r - l > b - t;
            if (or - ol > 0 && ob - ot > 0 && wasLandscape != isLandscape) holdForRotation();
            applyDisplayScale(null);
        });
        applyDisplayScale(null);
    }

    /** The x n mode in effect now. */
    int appliedScale() {
        return appliedScale;
    }

    /**
     * What the page shows next (src/useDisplayMode.ts, the one caller): the
     * visualizer open or not, and its x n mode. `applied` receives the
     * WebView's new width in pixels when the scale changed under a frozen
     * copy of the screen, -1 when the scale did not change.
     */
    void setMode(boolean visualizer, int scale, IntConsumer applied) {
        runOnUiThread(() -> {
            visualizerOpen = visualizer;
            displayScale = scale;
            applyOrientation();
            // Leaving the landscape visualizer, the bars come back only once
            // the turn to portrait is drawn (releaseRotationHold): Android
            // honours a window's rotationAnimation (the jump cut) only while
            // that window is fullscreen, and bars shown before the turn gave
            // the return the system's rotating animation.
            View parent = (View) getBridge().getWebView().getParent();
            barsAfterRotation = !visualizer && parent.getWidth() > parent.getHeight();
            if (!barsAfterRotation) applySystemBars();
            applyDisplayScale(applied);
        });
    }

    /** The system bars wait for the rotation to be drawn (setMode). */
    private boolean barsAfterRotation = false;

    boolean landscape() {
        return landscape;
    }

    void setLandscape(boolean value) {
        landscape = value;
        getSharedPreferences(DISPLAY_PREFERENCES, MODE_PRIVATE).edit().putBoolean(LANDSCAPE_KEY, value).apply();
        runOnUiThread(this::applyOrientation);
    }

    /**
     * The visualizer is the whole screen: the status bar and the navigation
     * bar are hidden while it is open. A swipe in from the screen's edge
     * brings them back over the scene for a moment, and the system hides
     * them again on its own (Android's immersive mode; how long they stay is
     * the system's, not the app's to set).
     */
    private void applySystemBars() {
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (visualizerOpen) {
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            bars.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void applyOrientation() {
        setRequestedOrientation(visualizerOpen && landscape
            ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
    }

    /**
     * Sizes and scales the WebView for the current x n mode against its
     * parent's size. A change of mode is made under a copy of the screen
     * (scaleCover) and `applied`, when given, then receives the WebView's new
     * width in pixels; with no change of mode it receives -1 at once. A
     * resize of the parent (`applied` null) is applied directly.
     */
    private void applyDisplayScale(IntConsumer applied) {
        View webView = getBridge().getWebView();
        View parent = (View) webView.getParent();
        // Only the visualizer is drawn at x n; the rest of the app always at x1.
        int n = visualizerOpen ? displayScale : MIN_DISPLAY_SCALE;
        int width = parent.getWidth();
        int height = parent.getHeight();
        if (applied == null || n == appliedScale || width == 0 || height == 0) {
            if (applied != null) trace("mode x" + n + " (scale unchanged, no freeze)");
            layoutForScale(n);
            if (applied != null) applied.accept(-1);
            return;
        }
        if (scaleCover != null) {
            // Already covered (a second change before the page reported the first): change under the same cover.
            layoutForScale(n);
            armCoverBound();
            applied.accept(webViewWidthFor(n, width));
            return;
        }
        trace("freezing for x" + appliedScale + " -> x" + n);
        Bitmap shot = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        int[] at = new int[2];
        parent.getLocationInWindow(at);
        PixelCopy.request(getWindow(), new android.graphics.Rect(at[0], at[1], at[0] + width, at[1] + height), shot, (result) -> {
            // The mode may have moved on while the copy was taken: apply whatever is current.
            int now = visualizerOpen ? displayScale : MIN_DISPLAY_SCALE;
            trace("screen copied (" + (result == PixelCopy.SUCCESS ? "ok" : "FAILED " + result) + "), applying x" + now);
            if (result == PixelCopy.SUCCESS) {
                ImageView cover = new ImageView(this);
                cover.setImageBitmap(shot);
                cover.setScaleType(ImageView.ScaleType.FIT_XY);
                cover.setClickable(true);
                cover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                ((ViewGroup) parent).addView(cover, new ViewGroup.LayoutParams(width, height));
                scaleCover = cover;
                armCoverBound();
            }
            layoutForScale(now);
            applied.accept(scaleCover != null ? webViewWidthFor(now, width) : -1);
        }, mainHandler);
    }

    private static int webViewWidthFor(int n, int parentWidth) {
        return n == 1 ? parentWidth : (parentWidth + n - 1) / n;
    }

    private void layoutForScale(int n) {
        View webView = getBridge().getWebView();
        View parent = (View) webView.getParent();
        ViewGroup.LayoutParams params = webView.getLayoutParams();
        int width = parent.getWidth();
        int height = parent.getHeight();
        if (n == 1 || width == 0 || height == 0) {
            params.width = ViewGroup.LayoutParams.MATCH_PARENT;
            params.height = ViewGroup.LayoutParams.MATCH_PARENT;
        } else {
            // Rounded up, so the scaled view always reaches the far edges.
            params.width = (width + n - 1) / n;
            params.height = (height + n - 1) / n;
        }
        webView.setLayoutParams(params);
        webView.setPivotX(0);
        webView.setPivotY(0);
        webView.setScaleX(n);
        webView.setScaleY(n);
        // Without a layer of its own the WebView would rasterize through the
        // scale at full resolution and save nothing.
        // The layer is drawn up with filtering off, so each of its pixels
        // becomes an n x n block of screen pixels with no interpolation.
        webView.setLayerType(n == 1 ? View.LAYER_TYPE_NONE : View.LAYER_TYPE_HARDWARE, n == 1 ? null : UNFILTERED_LAYER);
        if (width != 0 && height != 0) appliedScale = n;
    }

    private void armCoverBound() {
        long generation = ++coverGeneration;
        mainHandler.postDelayed(() -> {
            if (generation != coverGeneration) return;
            trace("BOUND: the page never reported, unfreezing");
            removeScaleCover();
        }, SCALE_COVER_BOUND_MS);
    }

    /**
     * The page has rendered for the WebView's new size (Display.ready): the
     * cover goes in the frame the WebView first draws that state.
     */
    void revealDisplay() {
        runOnUiThread(() -> {
            releaseRotationHold();
            if (scaleCover == null) {
                trace("ready, nothing frozen");
                return;
            }
            trace("ready, waiting for the WebView to draw it");
            long generation = coverGeneration;
            ((WebView) getBridge().getWebView()).postVisualStateCallback(generation, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    if (requestId == coverGeneration) removeScaleCover();
                }
            });
        });
    }

    /** The native half of the display trace (src/useDisplayMode.ts): `adb logcat -s ThockDisplay`. */
    private static void trace(String line) {
        Log.i("ThockDisplay", SystemClock.uptimeMillis() + " " + line);
    }

    private void holdForRotation() {
        long generation = ++rotationGeneration;
        if (rotationHold == null) {
            trace("rotating, holding the window's draws");
            rotationHold = () -> false;
            getWindow().getDecorView().getViewTreeObserver().addOnPreDrawListener(rotationHold);
        }
        // A copy of the screen laid over a change of x n mode (scaleCover) is
        // of the old orientation: drawn in the new one it showed the
        // interface turned and enlarged for a frame. The hold keeps the
        // system's own still of the old orientation up instead.
        removeScaleCover();
        mainHandler.postDelayed(() -> {
            if (generation != rotationGeneration || rotationHold == null) return;
            trace("BOUND: the page never reported the rotation, drawing");
            releaseRotationHold();
        }, SCALE_COVER_BOUND_MS);
    }

    /** Lets the window draw again; the next draw is the page as rendered at the new size. */
    private void releaseRotationHold() {
        if (rotationHold == null) return;
        trace("rotation drawn");
        View decor = getWindow().getDecorView();
        decor.getViewTreeObserver().removeOnPreDrawListener(rotationHold);
        rotationHold = null;
        rotationGeneration++;
        decor.invalidate();
        if (barsAfterRotation) {
            barsAfterRotation = false;
            applySystemBars();
        }
    }

    private void removeScaleCover() {
        ImageView cover = scaleCover;
        if (cover == null) return;
        trace("unfrozen");
        scaleCover = null;
        coverGeneration++;
        ((ViewGroup) cover.getParent()).removeView(cover);
    }

    private void addLaunchOverlay() {
        FrameLayout overlay = new FrameLayout(this);
        overlay.setBackgroundColor(ContextCompat.getColor(this, R.color.launch_background));
        // Swallows touches meant for the page underneath while it is covered,
        // and hides that page from accessibility services the same way, so
        // TalkBack cannot reach controls that are not yet in their final state.
        // The overlay itself is decoration and is not announced either.
        overlay.setClickable(true);
        overlay.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        View webView = getBridge().getWebView();
        webViewAccessibility = webView.getImportantForAccessibility();
        webView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);

        ImageView image = new ImageView(this);
        image.setImageResource(R.drawable.launch_image);
        image.setAdjustViewBounds(true);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        int shorterSide = Math.min(
            getResources().getDisplayMetrics().widthPixels,
            getResources().getDisplayMetrics().heightPixels
        );
        int width = Math.round(shorterSide * LAUNCH_IMAGE_WIDTH_FRACTION);
        // The width is fixed and the height follows the image's own aspect
        // ratio (adjustViewBounds). The height is still bounded by the screen,
        // so an image taller than the screen allows is scaled down to fit it
        // (FIT_CENTER) and then draws narrower than this width.
        overlay.addView(image, new FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));

        // On the decor view, so it covers the system bars' area as well as the
        // content: the screen is one field until the overlay fades.
        ((ViewGroup) getWindow().getDecorView()).addView(
            overlay,
            new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        );
        launchOverlay = overlay;
    }

    /** Fades the launch overlay away (LaunchPlugin). Idempotent: a page reload reports again. */
    void releaseLaunchOverlay() {
        runOnUiThread(() -> {
            View overlay = launchOverlay;
            if (overlay == null) return;
            launchOverlay = null;
            getBridge().getWebView().setImportantForAccessibility(webViewAccessibility);
            overlay.animate()
                .alpha(0f)
                .setDuration(LAUNCH_FADE_MS)
                .withEndAction(() -> ((ViewGroup) overlay.getParent()).removeView(overlay));
        });
    }
}
