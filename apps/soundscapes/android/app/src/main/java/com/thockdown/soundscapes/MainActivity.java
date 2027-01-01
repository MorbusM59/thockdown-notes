package com.thockdown.soundscapes;

import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.PixelCopy;
import android.webkit.WebView;
import java.util.function.IntConsumer;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.RoundedCorner;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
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
     * launch_sphere centred on launch_background. The system splash cannot
     * place an image of our choosing (it draws only an icon, and only when
     * the launcher asks for one), so the image is drawn here, by the app,
     * where it looks the same however the app was started.
     */
    private View launchOverlay;
    /** The WebView's accessibility importance before the overlay hid it, restored when it goes. */
    private int webViewAccessibility;

    static final int MIN_DISPLAY_SCALE = 1;
    static final int MAX_DISPLAY_SCALE = 2;
    /**
     * The visualizer's x n mode (1 whenever anything else is shown): the WebView is laid out at 1/n of its parent and drawn n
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
    /*
     * The activity is portrait (the manifest) but for an open note the reader
     * turned on its side (setMode), whichever side is up. A turned visualizer is
     * no rotation: the page turns its own root with CSS
     * (packages/interaction/screenFrame.ts) and keeps that choice itself.
     */
    private boolean fullScreen = false;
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
        Transport.request(this, Transport.Source.SYSTEM, Transport.Intent.FOREGROUND, "", () -> {
            AudioOutput.setBackground(false);
            MusicSession.get(this).setForeground(true);
        });
    }

    @Override
    public void onStop() {
        // Screen off or another app in front: the output plays from a deep
        // buffer (AudioOutput, THE DEVICE BUFFER).
        Transport.request(this, Transport.Source.SYSTEM, Transport.Intent.BACKGROUND, "", () -> {
            AudioOutput.setBackground(true);
            MusicSession.get(this).setForeground(false);
        });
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
        registerPlugin(NotesPlugin.class);
        registerPlugin(NoteDatabasePlugin.class);
        registerPlugin(KeyboardPlugin.class);
        registerPlugin(ClipboardPlugin.class);
        registerPlugin(HapticsPlugin.class);
        registerPlugin(KeySoundsPlugin.class);
        registerPlugin(LaunchPlugin.class);
        registerPlugin(DisplayPlugin.class);
        registerPlugin(AudioRoutePlugin.class);
        super.onCreate(savedInstanceState);
        // Android keeps a requested orientation when it makes the activity
        // anew (MusicFileServer, when the page's process is gone), and a new
        // page is upright until it asks (setMode).
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        keySounds = (KeySoundsPlugin) getBridge().getPlugin("KeySounds").getInstance();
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
        // Android's WebView also multiplies every font size and line height by
        // the phone's own font size setting, but not letter spacing, canvas
        // text or any length the page works out from a size, so letters left
        // their boxes. The app's size settings are the only ones.
        getBridge().getWebView().getSettings().setTextZoom(100);
        addLaunchOverlay();
        takeLaunchTarget(getIntent());
        View webView = getBridge().getWebView();
        // Whatever the page has not drawn yet is the app's own dark rather than the WebView's default white.
        webView.setBackgroundColor(ContextCompat.getColor(this, R.color.launch_background));
        ((View) webView.getParent()).addOnLayoutChangeListener((parent, l, t, r, b, ol, ot, or, ob) -> {
            if (r - l == or - ol && b - t == ob - ot) return;
            applyDisplayScale(null);
        });
        applyDisplayScale(null);
    }

    /** Takes a connected keyboard's keys first while a page asks for it (KeyboardPlugin); null for none. */
    private volatile DeadKeys deadKeys;

    void setDeadKeys(DeadKeys keys) {
        deadKeys = keys;
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        DeadKeys keys = deadKeys;
        return (keys != null && keys.take(event)) || super.dispatchKeyEvent(event);
    }

    /** Hears and feels a press on the thumb keyboard before the page has it. */
    private KeySoundsPlugin keySounds;

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        if (keySounds != null) keySounds.touched(event);
        return super.dispatchTouchEvent(event);
    }

    /** The x n mode in effect now. */
    int appliedScale() {
        return appliedScale;
    }

    /**
     * What the page shows next (src/useDisplayMode.ts, the one caller): the
     * whole screen or not, the x n mode, and the screen on its side or not
     * (the page hears of that by its new size). `applied` receives the
     * WebView's new width in pixels when the scale changed under a frozen
     * copy of the screen, -1 when the scale did not change.
     */
    void setMode(boolean wholeScreen, int scale, boolean landscape, IntConsumer applied) {
        runOnUiThread(() -> {
            fullScreen = wholeScreen;
            displayScale = scale;
            applySystemBars();
            setRequestedOrientation(landscape ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            layOutUnderCamera(landscape);
            applyDisplayScale(applied);
        });
    }

    /** On its side the page goes out to both edges of the screen, the camera's as well; upright it is as Android has it. From Android 15 on it is so at any time. */
    private void layOutUnderCamera(boolean landscape) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        WindowManager.LayoutParams attributes = getWindow().getAttributes();
        int mode = landscape ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
        if (attributes.layoutInDisplayCutoutMode == mode) return;
        attributes.layoutInDisplayCutoutMode = mode;
        getWindow().setAttributes(attributes);
    }

    /** The height of the navigation bar in the page's pixels at x 1, whether or not it is hidden now. */
    float navigationBarPx() {
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
        if (insets == null) return 0;
        return insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.navigationBars()).bottom / getResources().getDisplayMetrics().density;
    }

    /** The radius of the screen's own rounded corners (the largest of them) in the page's pixels at x 1; 0 where Android does not say, as before Android 12. */
    float screenCornerPx() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 0;
        WindowInsets insets = getWindow().getDecorView().getRootWindowInsets();
        if (insets == null) return 0;
        int radius = 0;
        for (int position : new int[] { RoundedCorner.POSITION_TOP_LEFT, RoundedCorner.POSITION_TOP_RIGHT, RoundedCorner.POSITION_BOTTOM_RIGHT, RoundedCorner.POSITION_BOTTOM_LEFT }) {
            RoundedCorner corner = insets.getRoundedCorner(position);
            if (corner != null) radius = Math.max(radius, corner.getRadius());
        }
        return radius / getResources().getDisplayMetrics().density;
    }

    /** Keeps the screen on while the app is in front, for a page that is watched and not touched. */
    void keepAwake(boolean on) {
        runOnUiThread(() -> {
            if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    /**
     * The visualizer and a note read full screen have the whole screen: the
     * status bar and the navigation bar are hidden meanwhile. A swipe in from the screen's edge
     * brings them back over the page for a moment, and the system hides
     * them again on its own (Android's immersive mode; how long they stay is
     * the system's, not the app's to set).
     */
    private void applySystemBars() {
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (fullScreen) {
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            bars.show(WindowInsetsCompat.Type.systemBars());
        }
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
        int n = displayScale;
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
            int now = displayScale;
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
        image.setImageResource(R.drawable.launch_sphere);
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
