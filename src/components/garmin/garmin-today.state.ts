import type { GarminDashboard } from '@/lib/actions/garmin.helpers'
import { readinessTiles, updatedLine, weekList } from '@/lib/garmin/text'

export const RELOAD_AFTER_MS = 15 * 60_000

export type Shown = {
    tiles: ReturnType<typeof readinessTiles>
    updated: string | null
    week: ReturnType<typeof weekList>
}

export type LastLoad = { date: string; at: number }

/** The page stays open for days on an iPad, so a return to the tab reloads on a new day or after 15 minutes. */
export function shouldReload(last: LastLoad | null, today: string, nowMs: number): boolean {
    return last === null || last.date !== today || nowMs - last.at >= RELOAD_AFTER_MS
}

/** Everything the screen prints, worked out in one place so a throw here shows nothing rather than half a page. */
export function computeShown(dashboard: GarminDashboard, today: string, now: Date): Shown {
    const week = weekList(today, dashboard.week)
    return {
        tiles: readinessTiles(today, dashboard.daily),
        updated: updatedLine(dashboard.lastOkAt ? new Date(dashboard.lastOkAt) : null, now),
        week: {
            ...week,
            // A session with no name still links; an empty link would be invisible and unreachable.
            items: week.items.map(item => (item.session ? { ...item, session: { ...item.session, name: item.session.name || 'Session' } } : item)),
        },
    }
}
