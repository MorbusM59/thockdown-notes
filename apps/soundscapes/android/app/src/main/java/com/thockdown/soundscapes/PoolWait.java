package com.thockdown.soundscapes;

/**
 * Whether the listener's music is WAITING for the pool: play was on and the
 * pool held no song. THE RULE it keeps: music plays whenever its channel is
 * in, play is on and the pool holds a song, whatever order those came about
 * in. The pool emptying under play (or play pressed on an empty pool) starts
 * the wait; a pause, a stop or the channel switched out ends it; the pool
 * gaining a song answers whether to play, once.
 */
final class PoolWait {
    private boolean waiting = false;

    /** Play is on and the pool has no song. */
    void emptied() {
        waiting = true;
    }

    /** Play went off (a pause, a stop, the channel out): a refill no longer plays. */
    void cancel() {
        waiting = false;
    }

    /** The pool gained a song: whether it plays now. */
    boolean refilled() {
        boolean play = waiting;
        waiting = false;
        return play;
    }
}
