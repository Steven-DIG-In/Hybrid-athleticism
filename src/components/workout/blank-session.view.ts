import { suggestMaxChanges, type CurrentMaxes, type LoggedSet } from '@/lib/training/max-suggestion'
import { loggedRows } from './blank-session.state'

/**
 * What /session/[id] shows, kept out of the .tsx so Vitest can run it.
 *
 * The page owns the end-of-session summary because any revalidatePath in a Server
 * Action re-renders the current page in the response, which swaps the logger for the
 * completed branch. State held in the logger would be unmounted with it. `?rank=1`
 * marks the arrival from End Protocol or an upload; it is what makes a score run and
 * a max prompt appear, so a later visit costs no paid call and asks nothing twice.
 */

export type SessionPageView =
    | { kind: 'programmed' }
    | { kind: 'train' }
    | { kind: 'logger' }
    | { kind: 'completed'; autoRank: boolean; offerMaxes: boolean }

export function resolveSessionPage(
    workout: { source: string; is_completed: boolean; modality: string },
    rank: string | string[] | undefined,
): SessionPageView {
    if (workout.source === 'train') return { kind: 'train' }
    if (workout.source !== 'blank') return { kind: 'programmed' }
    if (!workout.is_completed) return { kind: 'logger' }
    const justFinished = rank === '1'
    return { kind: 'completed', autoRank: justFinished, offerMaxes: justFinished && workout.modality === 'LIFTING' }
}

/**
 * Worked out from what is saved, so accepting a lift removes that lift on the next
 * render (its max has caught up) and leaves the others asking.
 */
export function completedMaxSuggestions(
    sets: Array<LoggedSet & { logged_at: string | null }>,
    maxes: CurrentMaxes,
) {
    return suggestMaxChanges(loggedRows(sets), maxes)
}
