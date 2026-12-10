package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import com.thockdown.soundscapes.Transport.Intent;
import com.thockdown.soundscapes.Transport.Source;
import com.thockdown.soundscapes.Transport.Step;
import org.junit.Test;

/**
 * THE RULES every playback request goes through (Transport.decide), as a
 * table over every source and intent: what the halt gate and the press rule
 * do may not depend on which way in a request took.
 */
public class TransportRulesTest {
    @Test
    public void aPlayFromOutsideTheAppWhileDisconnectedOnlyLiftsTheHalt() {
        for (Source source : new Source[] { Source.MEDIA, Source.WIDGET }) {
            assertEquals(source + " play, disconnected", Step.LIFT_ONLY, Transport.decide(source, Intent.PLAY, false, true));
            // Focus lost while connected is a halt too: isConnected is false then.
            assertEquals(source + " play, connected", Step.PRESS, Transport.decide(source, Intent.PLAY, true, false));
        }
        // The page's play is its own transport tap's outcome (toggleMix): carried out as sent.
        assertEquals(Step.APPLY, Transport.decide(Source.APP, Intent.PLAY, false, true));
    }

    @Test
    public void everyListenerRequestIsAPressWhateverWayItCameIn() {
        for (Source source : new Source[] { Source.APP, Source.MEDIA, Source.WIDGET }) {
            for (Intent intent : Intent.values()) {
                Step expected = intent == Intent.TIMER ? Step.APPLY : Step.PRESS;
                assertEquals(source + " " + intent, expected, Transport.decide(source, intent, true, false));
                if (intent != Intent.PLAY || source == Source.APP) {
                    // Halted: no collapse, a lift resyncs anyway.
                    assertEquals(source + " " + intent + " halted", Step.APPLY, Transport.decide(source, intent, true, true));
                }
            }
        }
    }

    @Test
    public void theScheduleTheTimerAndTheSystemNeverCollapseTheBuffer() {
        for (Source source : new Source[] { Source.SCHEDULE, Source.TIMER, Source.SYSTEM }) {
            for (Intent intent : Intent.values()) {
                for (boolean connected : new boolean[] { true, false }) {
                    assertEquals(source + " " + intent, Step.APPLY, Transport.decide(source, intent, connected, !connected));
                }
            }
        }
    }
}
