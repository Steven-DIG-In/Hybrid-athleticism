import { validateSet } from '@/lib/actions/train-sessions.helpers'
import { isRealDate } from '@/lib/train/dates'
import { isUnsaved, readSet, textsOf, type TrainSet } from './train-session.state'

/**
 * Sets the server has not confirmed, kept on the phone so that leaving the screen does not lose
 * them. One entry per workout, always the whole picture. Nothing here throws: a phone with full
 * or blocked storage logs as before, only without this safety net.
 */

export type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Kept = { reps: number; weight: number; day: string }

const keyOf = (workoutId: string) => `train-unsaved:${workoutId}`

/** The browser's storage, or null: a blocked one throws as soon as it is touched. */
export function browserStorage(): KeyStore | null {
    try {
        return window.localStorage
    } catch {
        return null
    }
}

export function forgetUnsaved(storage: KeyStore | null, workoutId: string): void {
    try {
        storage?.removeItem(keyOf(workoutId))
    } catch {
        // Blocked: there is nothing stored to forget.
    }
}

/** Stores the sets that are saving or failed in place of what was there, as they were last sent. */
export function keepUnsaved(storage: KeyStore | null, workoutId: string, sets: TrainSet[]): void {
    const entries = sets.filter(isUnsaved).flatMap((set): [string, Kept][] => {
        const sent = readSet({ weightText: set.base.weight, repsText: set.base.reps })
        return sent.ok && set.day ? [[set.id, { reps: sent.reps, weight: sent.weight, day: set.day }]] : []
    })
    if (entries.length === 0) return forgetUnsaved(storage, workoutId)
    try {
        storage?.setItem(keyOf(workoutId), JSON.stringify(Object.fromEntries(entries)))
    } catch {
        // Full. What is there is older than this, and would come back as if it were the newest.
        forgetUnsaved(storage, workoutId)
    }
}

const isKept = (value: unknown): value is Kept => {
    const v = value as Partial<Kept> | null
    return typeof v === 'object' && v !== null
        && typeof v.reps === 'number' && typeof v.weight === 'number' && validateSet(v.reps, v.weight) === null
        && typeof v.day === 'string' && isRealDate(v.day)
}

function readKept(storage: KeyStore | null, workoutId: string): Record<string, unknown> {
    try {
        const parsed: unknown = JSON.parse(storage?.getItem(keyOf(workoutId)) ?? '{}')
        return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
    } catch {
        return {}
    }
}

/**
 * The sets of an open session with the unsaved ones back as failed. An entry the server already
 * has, one for a set of another session and one that cannot be read are passed over; the next
 * keepUnsaved removes them.
 */
export function restoreUnsaved(storage: KeyStore | null, workoutId: string, sets: TrainSet[]): TrainSet[] {
    const kept = readKept(storage, workoutId)
    return sets.map(set => {
        const entry = kept[set.id]
        if (!isKept(entry)) return set
        const base = textsOf(entry.weight, entry.reps)
        if (set.status === 'saved' && base.weight === set.base.weight && base.reps === set.base.reps) return set
        return {
            ...set, base, weightText: base.weight, repsText: base.reps,
            status: 'failed', isPr: false, day: entry.day, error: null, failure: null,
            savedAs: set.status === 'saved' ? set.base : null,
        }
    })
}
