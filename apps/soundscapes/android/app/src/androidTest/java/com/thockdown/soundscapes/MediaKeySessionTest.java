package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE CAR'S SKIP KEYS, through a real platform session whose state leaves
 * the two skip actions out, as the app's does while music plays. The
 * platform's default handling must be seen to drop the keys (the premise of
 * MediaKeys: without it the class has no reason to exist), and the
 * service's own callback to answer them.
 */
@RunWith(AndroidJUnit4.class)
public class MediaKeySessionTest {
    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    public void skipKeysWorkWhileTheSkipActionsAreNotPublished() throws Exception {
        List<String> platform = new CopyOnWriteArrayList<>();
        pressBothOn(new MediaSession.Callback() {
            @Override public void onSkipToNext() { platform.add("next"); }
            @Override public void onSkipToPrevious() { platform.add("previous"); }
        });
        assertEquals("the platform now delivers these keys by itself", Collections.emptyList(), platform);

        List<String> ours = new CopyOnWriteArrayList<>();
        pressBothOn(new SoundscapePlaybackService.KeyCallback(new Handler(Looper.getMainLooper()), () -> true) {
            @Override public void onSkipToNext() { ours.add("next"); }
            @Override public void onSkipToPrevious() { ours.add("previous"); }
        });
        assertEquals(Arrays.asList("next", "previous"), ours);
    }

    private void pressBothOn(MediaSession.Callback callback) throws Exception {
        MediaSession session = new MediaSession(context, "media-key-test");
        try {
            session.setCallback(callback, new Handler(Looper.getMainLooper()));
            session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0, 1f).build());
            session.setActive(true);
            for (int code : new int[] { KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_MEDIA_PREVIOUS }) {
                session.getController().dispatchMediaButtonEvent(new KeyEvent(KeyEvent.ACTION_DOWN, code));
                session.getController().dispatchMediaButtonEvent(new KeyEvent(KeyEvent.ACTION_UP, code));
            }
            Thread.sleep(1000);
        } finally {
            session.release();
        }
    }
}
