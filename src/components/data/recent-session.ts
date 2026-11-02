/**
 * Only a blank session links. /workout/<id> redirects it to /session/<id>, its summary
 * and score retry. A finished programmed session would open the live WorkoutLogger,
 * where End Workout re-runs completeWorkout and advances the block pointer again.
 */
export function recentSessionHref(session: { id: string; source: string }): string | null {
    return session.source === 'blank' ? `/workout/${session.id}` : null
}
