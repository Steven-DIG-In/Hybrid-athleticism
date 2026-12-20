import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { client: null as unknown } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.client) }))

import { getGarminDashboard } from '../garmin.actions'

const TODAY = '2026-12-19' // a Saturday; its Monday is 2026-12-14
const act = (over: Record<string, unknown>) => ({
    id: 'a1', user_id: 'u1', type_key: 'running', start_local: '2026-12-16T07:00:00', duration_s: 1800,
    avg_hr: 140, training_load: 50, workout_id: null, ...over,
})
const use = (tables: Record<string, Record<string, unknown>[]>) => {
    const fake = createFakeSupabase({ userId: 'u1', tables })
    current.client = fake.client
    return fake
}

describe('getGarminDashboard', () => {
    beforeEach(() => { current.client = null })

    it('says never pulled when there is no ok run', async () => {
        use({ garmin_pull_runs: [{ user_id: 'u1', status: 'failed', finished_at: '2026-12-19T06:00:00Z' }] })
        const r = await getGarminDashboard(TODAY)
        expect(r).toMatchObject({ success: true, data: { lastOkAt: null, daily: [], week: [] } })
    })

    it('uses the latest ok run, and only the last 8 days of daily rows', async () => {
        use({
            garmin_pull_runs: [
                { user_id: 'u1', status: 'ok', finished_at: '2026-12-18T06:00:00Z' },
                { user_id: 'u1', status: 'ok', finished_at: '2026-12-19T06:00:00Z' },
                { user_id: 'u1', status: 'failed', finished_at: '2026-12-19T09:00:00Z' },
            ],
            garmin_daily: [
                { user_id: 'u1', date: '2026-12-10' }, { user_id: 'u1', date: '2026-12-11' }, { user_id: 'u1', date: '2026-12-19' },
            ],
        })
        const r = await getGarminDashboard(TODAY)
        if (!r.success) throw new Error('expected success')
        expect(r.data.lastOkAt).toBe('2026-12-19T06:00:00Z')
        expect(r.data.daily.map(d => d.date)).toEqual(['2026-12-11', '2026-12-19'])
    })

    it('bounds the week at Monday and the end of today', async () => {
        use({
            garmin_activities: [
                act({ id: 'before', start_local: '2026-12-13T20:00:00' }),
                act({ id: 'mon', start_local: '2026-12-14T06:00:00' }),
                act({ id: 'today', start_local: '2026-12-19T23:59:00' }),
                act({ id: 'after', start_local: '2026-12-20T00:00:00' }),
            ],
        })
        const r = await getGarminDashboard(TODAY)
        if (!r.success) throw new Error('expected success')
        expect(r.data.week.map(a => a.id).sort()).toEqual(['mon', 'today'])
    })

    it('carries the workout name on a matched activity and none on an unmatched one', async () => {
        use({
            garmin_activities: [act({ id: 'm', workout_id: 'w1' }), act({ id: 'u', start_local: '2026-12-17T07:00:00' })],
            workouts: [{ id: 'w1', user_id: 'u1', name: 'Madcow Heavy' }],
        })
        const r = await getGarminDashboard(TODAY)
        if (!r.success) throw new Error('expected success')
        const by = Object.fromEntries(r.data.week.map(a => [a.id, a.session]))
        expect(by.m).toEqual({ workoutId: 'w1', name: 'Madcow Heavy' })
        expect(by.u).toBeNull()
    })

    it('fails on a read error', async () => {
        const fake = use({})
        fake.failNext('garmin_activities', 'select', { message: 'boom' })
        const r = await getGarminDashboard(TODAY)
        expect(r.success).toBe(false)
    })
})
