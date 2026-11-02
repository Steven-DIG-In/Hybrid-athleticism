/**
 * Recent Activity mixes programmed and blank sessions. /workout/<id> serves the first
 * and redirects the second to /session/<id>, so one link reaches both, including the
 * score retry on a blank session that was never ranked.
 */
export function recentSessionHref(id: string): string {
    return `/workout/${id}`
}
