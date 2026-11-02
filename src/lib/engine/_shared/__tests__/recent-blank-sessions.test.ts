import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import {
    blankSessionsSince, blankSessionsSinceBlockStart, loadRecentBlankSessions, MAX_BLANK_SESSIONS_FETCHED,
} from '../recent-blank-sessions'

const blank = {
    id: 'b1', user_id: 'u1', source: 'blank', is_completed: true, name: 'Blank session', modality: 'LIFTING',
    scheduled_date: '2026-11-02', actual_duration_minutes: 45,
}

function seed(tables: Record<string, unknown[]>) {
    current.fake = createFakeSupabase({ tables: tables as never })
}

beforeEach(() => seed({ workouts: [], exercise_sets: [], cardio_logs: [], session_assessments: [] }))
afterEach(() => vi.restoreAllMocks())

describe('blankSessionsSince', () => {
    it('reaches back one week from the week start', () => {
        expect(blankSessionsSince('2026-11-09')).toBe('2026-11-02')
    })

    it('falls back to a week before now with no week start', () => {
        expect(blankSessionsSince(null, new Date('2026-11-09T12:00:00.000Z'))).toBe('2026-11-02')
    })
})

describe('blankSessionsSince across timezones', () => {
    it('steps in UTC, so a DST change in the server zone cannot move the date', () => {
        const original = process.env.TZ
        try {
            // New York leaves DST on 2026-11-01: stepping 7 local days back from this
            // instant lands an hour earlier in UTC, one calendar day too early.
            process.env.TZ = 'America/New_York'
            expect(blankSessionsSince('2026-11-04')).toBe('2026-10-28')
            expect(blankSessionsSince(null, new Date('2026-11-04T00:30:00.000Z'))).toBe('2026-10-28')
        } finally {
            if (original === undefined) delete process.env.TZ
            else process.env.TZ = original
        }
    })
})

describe('blankSessionsSinceBlockStart', () => {
    const now = new Date('2026-11-02T12:00:00.000Z')

    it('starts at the previous block when that is within eight weeks', () => {
        expect(blankSessionsSinceBlockStart('2026-10-05', now)).toBe('2026-10-05')
    })

    it('caps a longer look-back at eight weeks before today', () => {
        expect(blankSessionsSinceBlockStart('2026-08-01', now)).toBe('2026-09-07')
    })

    it('falls back to eight weeks before today with no previous block', () => {
        expect(blankSessionsSinceBlockStart(null, now)).toBe('2026-09-07')
        expect(blankSessionsSinceBlockStart(undefined, now)).toBe('2026-09-07')
    })

    it('counts the eight weeks in UTC across a DST change', () => {
        const original = process.env.TZ
        try {
            process.env.TZ = 'America/New_York'
            expect(blankSessionsSinceBlockStart(null, new Date('2026-11-04T00:30:00.000Z'))).toBe('2026-09-09')
        } finally {
            if (original === undefined) delete process.env.TZ
            else process.env.TZ = original
        }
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

    it('keeps the sessions, without scores, when only the score read fails', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        seed({
            workouts: [blank],
            exercise_sets: [{ workout_id: 'b1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 60 }],
            cardio_logs: [],
            session_assessments: [{ workout_id: 'b1', user_id: 'u1', score: 7 }],
        })
        current.fake.failNext('session_assessments', 'select')
        const rows = await loadRecentBlankSessions('u1', '2026-11-01')
        expect(rows).toHaveLength(1)
        expect(rows[0].score).toBeNull()
        expect(rows[0].movements).toEqual([{ name: 'Sled Drag', sets: 1, topWeightKg: 60, totalReps: 10 }])
        expect(logged).toHaveBeenCalled()
    })

    it('degrades to none when the client itself throws, so generation is never blocked', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(current.fake.client, 'from').mockImplementation(() => { throw new Error('connection reset') })
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([])
        expect(logged).toHaveBeenCalled()
    })

    it('says so when more sessions exist than it reads, rather than dropping them quietly', async () => {
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const total = MAX_BLANK_SESSIONS_FETCHED + 3
        seed({
            workouts: Array.from({ length: total }, (_, i) => ({ ...blank, id: `b${i}`, scheduled_date: '2026-11-02' })),
            exercise_sets: [], cardio_logs: [], session_assessments: [],
        })
        const rows = await loadRecentBlankSessions('u1', '2026-11-01')
        expect(rows).toHaveLength(MAX_BLANK_SESSIONS_FETCHED)
        expect(warned).toHaveBeenCalledWith(expect.stringContaining('3 older'))
    })
})
