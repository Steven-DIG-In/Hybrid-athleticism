/**
 * The arithmetic of the rest timer. It counts from the time the rest ends, not from ticks: a
 * locked phone stops the ticks but not the clock. `now` is in milliseconds, as Date.now() gives it.
 */

export type RestClock = {
    running: boolean
    /** When the rest is over, while it runs. */
    endsAt: number
    /** What was left when it was last read. */
    leftMs: number
}

const runFrom = (leftMs: number, now: number): RestClock => ({ running: true, endsAt: now + leftMs, leftMs })

export const startRest = (seconds: number, now: number): RestClock => runFrom(seconds * 1000, now)

/** The clock as it stands now. It stops at zero; one that is paused or finished does not move. */
export function readRest(clock: RestClock, now: number): RestClock {
    if (!clock.running || clock.leftMs === 0) return clock
    const leftMs = Math.max(0, clock.endsAt - now)
    return { ...clock, leftMs, running: leftMs > 0 }
}

/** Pause, or resume from what was left. */
export function toggleRest(clock: RestClock, now: number): RestClock {
    return clock.running ? { ...readRest(clock, now), running: false } : runFrom(clock.leftMs, now)
}

export const secondsLeft = (clock: RestClock) => Math.ceil(clock.leftMs / 1000)
