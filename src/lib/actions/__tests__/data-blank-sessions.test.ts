import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { getEnduranceAnalytics, getStrengthAnalytics, getTrainingOverview } from '../data.actions'

const today = new Date().toISOString().slice(0, 10)
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10)

const block = {
    mesocycles: [{ id: 'm1', user_id: 'u1', name: 'Block', goal: 'STRENGTH', week_count: 2, is_active: true, start_date: plus(-7), end_date: plus(6) }],
    microcycles: [
        { id: 'w1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, is_deload: false, start_date: plus(-7), end_date: plus(-1) },
        { id: 'w2', user_id: 'u1', mesocycle_id: 'm1', week_number: 2, is_deload: false, start_date: today, end_date: plus(6) },
    ],
}
const programmed = {
    id: 'p1', user_id: 'u1', microcycle_id: 'w1', source: 'programmed', modality: 'LIFTING', name: 'Programmed',
    scheduled_date: plus(-5), is_completed: false, completed_at: null,
}
const blankLift = {
    id: 'b1', user_id: 'u1', microcycle_id: null, source: 'blank', modality: 'LIFTING', name: 'Blank session',
    scheduled_date: today, is_completed: true, completed_at: `${today}T18:00:00.000Z`, actual_duration_minutes: 45,
}
const blankRun = {
    ...blankLift, id: 'b2', modality: 'CARDIO', name: 'Run', scheduled_date: plus(-2),
    completed_at: `${plus(-2)}T08:00:00.000Z`,
}
const blankSet = {
    id: 's1', workout_id: 'b1', user_id: 'u1', exercise_name: 'Sled Drag', muscle_group: null,
    actual_reps: 10, actual_weight_kg: 50, target_reps: null, target_rir: null, is_pr: true, logged_at: `${today}T18:00:00.000Z`,
}
const blankLog = {
    id: 'c1', workout_id: 'b2', user_id: 'u1', cardio_type: 'UNCLASSIFIED', duration_minutes: 30, distance_km: 5,
    avg_pace_sec_per_km: 360, avg_heart_rate_bpm: 150, logged_at: `${plus(-2)}T08:00:00.000Z`,
}

function seed(extra: Record<string, unknown[]> = {}) {
    current.fake = createFakeSupabase({
        tables: {
            ...block,
            workouts: [programmed, blankLift, blankRun],
            exercise_sets: [blankSet],
            cardio_logs: [blankLog],
            rucking_logs: [],
            ...extra,
        } as never,
    })
}

beforeEach(() => seed())

describe('getStrengthAnalytics with blank sessions', () => {
    it('includes blank sets in tonnage for the week their date falls in', async () => {
        const res = await getStrengthAnalytics()
        if (!res.success) throw new Error(res.error)
        expect(res.data.weeklyTonnage.find(w => w.weekNumber === 2)?.tonnageKg).toBe(500)
        expect(res.data.totalSetsLogged).toBe(1)
        expect(res.data.recentPRs[0]).toMatchObject({ exerciseName: 'Sled Drag', weightKg: 50 })
    })

    it('does not read null targets as a RIR miss', async () => {
        const res = await getStrengthAnalytics()
        expect(res.success && res.data.avgRirDeviation).toBeNull()
    })

    it('leaves out a blank session dated outside the block', async () => {
        seed({ workouts: [{ ...blankLift, scheduled_date: plus(-60) }] })
        const res = await getStrengthAnalytics()
        expect(res.success && res.data.totalSetsLogged).toBe(0)
    })
})

describe('getEnduranceAnalytics with blank sessions', () => {
    it('counts blank cardio in totals, weekly volume and recent sessions', async () => {
        const res = await getEnduranceAnalytics()
        if (!res.success) throw new Error(res.error)
        expect(res.data.totalCardioSessions).toBe(1)
        expect(res.data.totalCardioMinutes).toBe(30)
        expect(res.data.weeklyVolume.find(w => w.weekNumber === 1)?.cardioMinutes).toBe(30)
        expect(res.data.recentCardio[0].cardioType).toBe('UNCLASSIFIED')
    })
})

describe('getTrainingOverview with blank sessions', () => {
    it('shows them in recent activity without changing compliance', async () => {
        const res = await getTrainingOverview()
        if (!res.success) throw new Error(res.error)
        expect(res.data.recentSessions.map(s => s.id)).toEqual(['b1', 'b2'])
        expect(res.data.recentSessions.every(s => s.source === 'blank')).toBe(true)
        expect(res.data.totalScheduled).toBe(1)
        expect(res.data.totalCompleted).toBe(0)
        expect(res.data.complianceRate).toBe(0)
    })

    it('still lists recent sessions when no block is active', async () => {
        seed({ mesocycles: [], microcycles: [] })
        const res = await getTrainingOverview()
        if (!res.success) throw new Error(res.error)
        expect(res.data.mesocycleName).toBeNull()
        expect(res.data.recentSessions.map(s => s.id)).toEqual(['b1', 'b2'])
        expect(res.data.recentSessions.every(s => s.source === 'blank')).toBe(true)
    })

    it('surfaces a failed read when no block is active', async () => {
        seed({ mesocycles: [], microcycles: [] })
        current.fake.failNext('workouts', 'select', { message: 'nope' })
        expect(await getTrainingOverview()).toEqual({ success: false, error: 'nope' })
    })
})
