import { describe, expect, it } from 'vitest'
import type { GarminDashboard } from '@/lib/actions/garmin.helpers'
import { computeShown, RELOAD_AFTER_MS, shouldReload } from '../garmin-today.state'

describe('shouldReload', () => {
  const last = { date: '2026-12-20', at: 1_000_000 }
  it('loads when nothing has loaded yet', () => expect(shouldReload(null, '2026-12-20', 0)).toBe(true))
  it('does not reload on the same day within 15 minutes', () =>
    expect(shouldReload(last, '2026-12-20', last.at + RELOAD_AFTER_MS - 1)).toBe(false))
  it('reloads after 15 minutes', () => expect(shouldReload(last, '2026-12-20', last.at + RELOAD_AFTER_MS)).toBe(true))
  it('reloads at once when the local date changed', () => expect(shouldReload(last, '2026-12-21', last.at + 1)).toBe(true))
})

describe('computeShown', () => {
  const dashboard = (week: GarminDashboard['week']): GarminDashboard => ({ lastOkAt: '2026-12-20T08:00:00Z', daily: [], week })
  const act = (id: string, name: string | null) => ({
    id, type_key: 'strength_training', start_local: '2026-12-20T09:00:00', duration_s: 3600, avg_hr: null, training_load: null,
    session: name === null ? null : { workoutId: 'w-' + id, name },
  })

  it('names an unnamed matched session "Session" so the link is never empty', () => {
    const { week } = computeShown(dashboard([act('a', ''), act('b', 'Madcow A'), act('c', null)]), '2026-12-20', new Date(2026, 11, 20, 12))
    const byId = Object.fromEntries(week.items.map(i => [i.id, i.session?.name ?? null]))
    expect(byId).toEqual({ a: 'Session', b: 'Madcow A', c: null })
  })

  it('uses the day it is given, not the day it was first built', () => {
    const d = dashboard([act('a', 'x')])
    const first = computeShown(d, '2026-12-20', new Date(2026, 11, 20, 12))
    const next = computeShown(d, '2026-12-21', new Date(2026, 11, 21, 12))
    expect(first.week.items).toHaveLength(1)
    expect(next.week.items).toHaveLength(0)
  })

  it('throws on a bad date so the caller can show nothing', () => {
    expect(() => computeShown(dashboard([act('a', 'x')]), 'not-a-date', new Date())).toThrow()
  })
})
