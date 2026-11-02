import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { blankSessionsSince, loadRecentBlankSessions } from '../recent-blank-sessions'

const blank = {
    id: 'b1', user_id: 'u1', source: 'blank', is_completed: true, name: 'Blank session', modality: 'LIFTING',
    scheduled_date: '2026-11-02', actual_duration_minutes: 45,
}

function seed(tables: Record<string, unknown[]>) {
    current.fake = createFakeSupabase({ tables: tables as never })
}

beforeEach(() => seed({ workouts: [], exercise_sets: [], cardio_logs: [], session_assessments: [] }))

describe('blankSessionsSince', () => {
    it('reaches back one week from the week start', () => {
        expect(blankSessionsSince('2026-11-09')).toBe('2026-11-02')
    })

    it('falls back to a week before now with no week start', () => {
        expect(blankSessionsSince(null, new Date('2026-11-09T12:00:00.000Z'))).toBe('2026-11-02')
    })
})

describe('loadRecentBlankSessions', () => {
    it('summarizes lifting per movement, with its score', async () => {
        seed({
            workouts: [blank],
            exercise_sets: [
                { workout_id: 'b1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 60 },
                { workout_id: 'b1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 80 },
            ],
            cardio_logs: [],
            session_assessments: [{ workout_id: 'b1', user_id: 'u1', score: 7 }],
        })
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([{
            date: '2026-11-02', name: 'Blank session', modality: 'LIFTING', durationMinutes: 45,
            movements: [{ name: 'Sled Drag', sets: 2, topWeightKg: 80, totalReps: 20 }],
            cardio: null, score: 7,
        }])
    })

    it('reads cardio from its log, with no sets', async () => {
        seed({
            workouts: [{ ...blank, modality: 'CARDIO', name: 'Run' }],
            exercise_sets: [],
            cardio_logs: [{ workout_id: 'b1', distance_km: 5, avg_heart_rate_bpm: null, perceived_effort_rpe: 6 }],
            session_assessments: [],
        })
        const [row] = await loadRecentBlankSessions('u1', '2026-11-01')
        expect(row.cardio).toEqual({ distanceKm: 5, avgHeartRateBpm: null, rpe: 6 })
    })

    it('skips open sessions, programmed workouts and anything before the window', async () => {
        seed({
            workouts: [
                { ...blank, id: 'open', is_completed: false },
                { ...blank, id: 'prog', source: 'programmed' },
                { ...blank, id: 'old', scheduled_date: '2026-09-01' },
            ],
            exercise_sets: [], cardio_logs: [], session_assessments: [],
        })
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([])
    })

    it('degrades to none on a failed read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        current.fake.failNext('workouts', 'select')
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([])
    })
})
