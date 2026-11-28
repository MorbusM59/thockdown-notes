package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/**
 * THE RULE (PoolWait): music plays whenever play is on and the pool holds a
 * song, in whatever order those arrive. Every order of the three events
 * (play on an empty pool, a pause, the pool gaining a song) is played through
 * and the outcome checked against the rule itself.
 */
public class PoolWaitTest {
    @Test
    public void refillPlaysExactlyWhenPlayIsStillOn() {
        String[] events = { "empty", "pause", "fill" };
        for (String a : events) for (String b : events) for (String c : events) {
            String[] order = { a, b, c };
            PoolWait wait = new PoolWait();
            boolean playOn = false;
            boolean waitingExpected = false;
            for (String event : order) {
                switch (event) {
                    case "empty":
                        wait.emptied();
                        playOn = true;
                        waitingExpected = true;
                        break;
                    case "pause":
                        wait.cancel();
                        playOn = false;
                        waitingExpected = false;
                        break;
                    default:
                        boolean plays = wait.refilled();
                        assertEquals(String.join(",", order), playOn && waitingExpected, plays);
                        waitingExpected = false;
                        break;
                }
            }
        }
    }

    @Test
    public void aRefillAnswersOnce() {
        PoolWait wait = new PoolWait();
        wait.emptied();
        assertEquals(true, wait.refilled());
        assertEquals(false, wait.refilled());
    }
}
