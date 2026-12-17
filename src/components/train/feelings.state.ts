import { checkFeeling, type Feeling } from '@/lib/actions/train-feelings.helpers'
import type { ActionResult } from '@/lib/types/training.types'
import { NO_CONNECTION } from '@/components/workout/blank-session.state'
import type { KeyStore } from './unsaved-sets'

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

/** Long enough for a slow phone connection; after it the save counts as failed and can be tried again. */
const SEND_LIMIT_MS = 10_000

/** Sends one face and note. `keepalive` lets it finish when he closes the page. */
export async function sendFeeling(workoutId: string, part: string, feeling: Feeling): Promise<ActionResult<null>> {
    try {
        const response = await fetch('/api/train/feelings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workoutId, part, ...feeling }),
            keepalive: true,
            signal: AbortSignal.timeout(SEND_LIMIT_MS),
        })
        const result: ActionResult<null> = await response.json()
        return result.success ? result : { success: false, error: result.error }
    } catch (e) {
        console.error('Train: a feeling was not sent:', e)
        return { success: false, error: NO_CONNECTION }
    }
}

const keyOf = (workoutId: string) => `train-feelings:${workoutId}`

/**
 * Keeps what the server has not confirmed on the phone, so that leaving the screen does not lose
 * a note. Like the unsaved sets: always the whole picture, and nothing here throws.
 */
export function keepFeelings(storage: KeyStore | null, workoutId: string, entries: Record<string, FeelingEntry>): void {
    const unsaved = Object.entries(entries).filter(([, e]) => e.status !== 'saved').map(([part, e]) => [part, e.feeling])
    try {
        if (unsaved.length === 0) storage?.removeItem(keyOf(workoutId))
        else storage?.setItem(keyOf(workoutId), JSON.stringify(Object.fromEntries(unsaved)))
    } catch {
        // Full or blocked: it saves as before, only without this safety net.
    }
}

/** What an earlier visit left unsaved. Entries that cannot be read are passed over. */
export function keptFeelings(storage: KeyStore | null, workoutId: string): [string, Feeling][] {
    try {
        const kept = JSON.parse(storage?.getItem(keyOf(workoutId)) ?? '{}') as Record<string, Feeling>
        return Object.entries(kept).flatMap(([part, given]): [string, Feeling][] => {
            if (!given) return []
            const checked = checkFeeling(given)
            return 'feeling' in checked ? [[part, checked.feeling]] : []
        })
    } catch {
        return []
    }
}
