import type { Feeling } from '@/lib/actions/train-feelings.helpers'
import type { ActionResult } from '@/lib/types/training.types'

/** Saves faces and notes as they change, kept out of the .tsx so Vitest can run it. */

export type FeelingEntry = { feeling: Feeling; status: 'saving' | 'saved' | 'failed'; error: string | null }

/** How long a note rests before it is sent: long enough not to send every letter. */
export const NOTE_PAUSE_MS = 800

/**
 * One save at a time for each part, and always the newest: what changes while a save is on its way
 * is sent after it, so an older face can never end up on top.
 */
export function createFeelingSaver(
    save: (part: string, feeling: Feeling) => Promise<ActionResult<null>>,
    show: (part: string, entry: FeelingEntry) => void,
) {
    const entries = new Map<string, FeelingEntry>()
    const running = new Set<string>()
    const timers = new Map<string, ReturnType<typeof setTimeout>>()

    const set = (part: string, entry: FeelingEntry) => {
        entries.set(part, entry)
        show(part, entry)
    }

    const push = async (part: string) => {
        if (running.has(part)) return
        running.add(part)
        for (;;) {
            const { feeling } = entries.get(part)!
            const result = await save(part, feeling)
            if (entries.get(part)!.feeling !== feeling) continue
            running.delete(part)
            return set(part, result.success
                ? { feeling, status: 'saved', error: null }
                : { feeling, status: 'failed', error: result.error })
        }
    }

    const change = (part: string, feeling: Feeling, pauseMs = 0) => {
        clearTimeout(timers.get(part))
        set(part, { feeling, status: 'saving', error: null })
        if (pauseMs === 0) void push(part)
        else timers.set(part, setTimeout(() => void push(part), pauseMs))
    }

    /** Sends again whatever failed. */
    const retry = () => {
        for (const [part, entry] of entries) if (entry.status === 'failed') change(part, entry.feeling)
    }
    return { change, retry }
}
