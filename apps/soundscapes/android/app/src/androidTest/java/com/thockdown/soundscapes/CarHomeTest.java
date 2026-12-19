package com.thockdown.soundscapes;

import static org.junit.Assert.*;
import android.content.Context;
import android.media.MediaDescription;
import android.media.session.MediaSession;
import androidx.car.app.media.model.MediaPlaybackTemplate;
import androidx.car.app.model.*;
import androidx.car.app.testing.TestCarContext;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class CarHomeTest {
    @Test public void coldStartQueueTabsAndPlaybackBuildValidHostTemplates() {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
            TestCarContext car = TestCarContext.createCarContext(app);
            SoundkeeperCarService.Home home = new SoundkeeperCarService.Home(car);
            assertTrue(((TabTemplate) home.onGetTemplate()).isLoading());
            MediaSession session = new MediaSession(app, "CarHomeTest");
            try {
                home.attachController(session.getController());
                TabTemplate initial = (TabTemplate) home.onGetTemplate();
                assertEquals(4, initial.getTabs().size());
                assertEquals(1, page(initial).getActions().size());
                assertEquals(2, page(initial).getSections().size());
                List<MediaSession.QueueItem> queue = new ArrayList<>();
                for (int id = 1; id <= 4; id++) {
                    queue.add(new MediaSession.QueueItem(new MediaDescription.Builder().setTitle("Track " + id).build(), id));
                }
                session.setQueue(queue);
                assertEquals(4, page((TabTemplate) home.onGetTemplate()).getSections().size());
                for (Tab tab : initial.getTabs()) {
                    home.onTabSelected(tab.getContentId());
                    assertEquals(tab.getContentId(), ((TabTemplate) home.onGetTemplate()).getActiveTabContentId());
                }
                assertTrue(new SoundkeeperCarService.Player(home).onGetTemplate() instanceof MediaPlaybackTemplate);
            } finally {
                session.release();
            }
        });
    }

    private SectionedItemTemplate page(TabTemplate tabs) {
        return (SectionedItemTemplate) tabs.getTabContents().getTemplate();
    }
}
