import type { RecentSession } from '@/lib/types/data.types'

/**
 * A Train session links to its own page. Otherwise only a blank session links:
 * /workout/<id> redirects it to /session/<id>, its summary and score retry. A
 * finished programmed session would open the live WorkoutLogger, where End Workout
 * re-runs completeWorkout and advances the block pointer again.
 */
export function recentSessionHref(session: { id: string; source: string }): string | null {
    if (session.source === 'train') return `/train/session/${session.id}`
    return session.source === 'blank' ? `/workout/${session.id}` : null
}

/** The day to show, YYYY-MM-DD: when it was done, or when it was planned if that was never saved. */
export function recentSessionDay(session: Pick<RecentSession, 'completedDate' | 'scheduledDate'>): string | null {
    return session.completedDate ?? session.scheduledDate
}

/**
 * The same day as a local Date, for a label made in the browser. completeWorkout saves the
 * server's UTC day unless he picked a time, so for a programmed session finished just after
 * midnight completed_date is a day early. Its completed_at is always the right moment.
 */
export function recentSessionDate(
    session: Pick<RecentSession, 'source' | 'completedDate' | 'completedAt'>,
): Date {
    const { source, completedDate, completedAt } = session
    return new Date(completedDate && source !== 'programmed' ? `${completedDate}T00:00:00` : completedAt)
}
