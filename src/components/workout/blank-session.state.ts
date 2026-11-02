import type { ActionResult } from '@/lib/types/training.types'

/**
 * Logger state for a blank session, kept out of the .tsx so Vitest can run it.
 * A set enters as 'saving' before the network is touched, so a failed save has
 * something on screen to retry. Only a confirmed delete removes one.
 */

export type LocalSetStatus = 'saving' | 'saved' | 'failed'

export interface LocalSet {
    clientSetId: string
    exerciseName: string
    reps: number
    weightKg: number | null
    rir: number | null
    status: LocalSetStatus
    error?: string
}

export type SetAction =
    | { type: 'add'; set: Omit<LocalSet, 'status'> }
    | { type: 'saved'; clientSetId: string; exerciseName: string }
    | { type: 'failed'; clientSetId: string; error: string }
    | { type: 'retry'; clientSetId: string }
    | { type: 'removed'; clientSetId: string }

export function setsReducer(state: LocalSet[], action: SetAction): LocalSet[] {
    switch (action.type) {
        case 'add':
            return [...state, { ...action.set, status: 'saving' }]
        case 'saved':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, exerciseName: action.exerciseName, status: 'saved', error: undefined }
                : s)
        case 'failed':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, status: 'failed', error: action.error }
                : s)
        case 'retry':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, status: 'saving', error: undefined }
                : s)
        case 'removed':
            return state.filter(s => s.clientSetId !== action.clientSetId)
    }
}

/** Sets already on the server, for resuming an open session. */
export function fromServerSets(rows: Array<{
    id: string
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
    logged_at: string | null
}>): LocalSet[] {
    return [...rows]
        .filter(r => r.actual_reps != null)
        .sort((a, b) => (a.logged_at ?? '').localeCompare(b.logged_at ?? ''))
        .map(r => ({
            clientSetId: r.id,
            exerciseName: r.exercise_name,
            reps: r.actual_reps as number,
            weightKg: r.actual_weight_kg,
            rir: r.rir_actual,
            status: 'saved',
        }))
}

/**
 * Rows the athlete actually logged. This is the same test endBlankSession uses to
 * decide what counts, so the screen and the saved session cannot disagree.
 */
export function loggedRows<T extends { actual_reps: number | null; logged_at: string | null }>(rows: T[]): T[] {
    return rows.filter(r => r.actual_reps != null && r.logged_at != null)
}

/** RIR is optional, so tapping the selected value clears it. */
export function toggleRir(current: number | null, picked: number): number | null {
    return current === picked ? null : picked
}

export function groupByMovement(sets: LocalSet[]): Array<{ name: string; sets: LocalSet[] }> {
    const groups = new Map<string, LocalSet[]>()
    for (const s of sets) groups.set(s.exerciseName, [...(groups.get(s.exerciseName) ?? []), s])
    return [...groups.entries()].map(([name, grouped]) => ({ name, sets: grouped }))
}

/** Ending with an unsaved set would drop it from the session the coach sees. */
export function canEndSession(sets: LocalSet[]): { ok: true } | { ok: false; reason: string } {
    if (sets.some(s => s.status !== 'saved')) {
        return { ok: false, reason: 'Some sets are not saved yet. Retry them or delete them first.' }
    }
    if (sets.length === 0) return { ok: false, reason: 'No sets logged. Add a set, or discard this session.' }
    return { ok: true }
}

/**
 * A failed set is deletable: its insert may have reached the database with only the
 * response lost, so the delete always goes to the server. A saving set is not, since
 * a delete racing the insert still in flight could leave the row behind.
 */
export function canDeleteSet(set: LocalSet): boolean {
    return set.status !== 'saving'
}

/** True while any set exists only on this screen, or is not confirmed saved. */
export function hasUnsavedSets(sets: LocalSet[]): boolean {
    return sets.some(s => s.status !== 'saved')
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault()
    // Legacy assignment: some browsers only prompt when returnValue is set.
    event.returnValue = ''
}

/**
 * Asks the browser to confirm before the tab closes or reloads. Returns the
 * function that removes the guard. This only warns: a killed tab can still lose
 * an unsaved set, because nothing is stored offline.
 */
export function guardUnload(
    target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
): () => void {
    target.addEventListener('beforeunload', warnBeforeUnload)
    return () => target.removeEventListener('beforeunload', warnBeforeUnload)
}

export const NO_CONNECTION = 'No connection'

/**
 * With no signal a Server Action rejects instead of returning a result, and an
 * unhandled rejection inside a transition lands in the error boundary. This turns
 * it into the failure result every caller already handles.
 */
export async function callAction<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
    try {
        return await run()
    } catch (err) {
        // Reported as a dropped connection, but a rejection is not always one
        // (a redeploy mid-session, a thrown server error), so keep the real cause.
        console.error('[callAction] Server Action rejected', err)
        return { success: false, error: NO_CONNECTION }
    }
}

/** Case-insensitive match over suggestions; an empty query shows the most recent. */
export function filterSuggestions<T extends { name: string }>(suggestions: T[], query: string, limit = 6): T[] {
    const q = query.trim().toLowerCase()
    const matches = q ? suggestions.filter(s => s.name.toLowerCase().includes(q)) : suggestions
    return matches.slice(0, limit)
}

/** The athlete's calendar day. Server time is UTC; only the client knows the timezone. */
export function localDateString(now: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
