/**
 * Blank sessions have no microcycle_id, so /data places them in a week by date.
 * Pure, so the date logic is testable without a query.
 */

interface MicrocycleDates {
    id: string
    start_date: string
    end_date: string
}

export function blockWindow(microcycles: MicrocycleDates[]): { start: string; end: string } | null {
    if (microcycles.length === 0) return null
    return {
        start: microcycles.map(m => m.start_date).sort()[0],
        end: microcycles.map(m => m.end_date).sort().at(-1) as string,
    }
}

/** Gives each blank workout the microcycle its date falls in; drops any that fall in none. */
export function assignBlankToMicrocycles(
    workouts: Array<{ id: string; scheduled_date: string }>,
    microcycles: MicrocycleDates[],
): Array<{ id: string; microcycle_id: string }> {
    return workouts.flatMap(w => {
        const week = microcycles.find(m => m.start_date <= w.scheduled_date && m.end_date >= w.scheduled_date)
        return week ? [{ id: w.id, microcycle_id: week.id }] : []
    })
}
