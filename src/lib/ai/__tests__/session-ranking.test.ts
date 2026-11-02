import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { generateStructuredResponse, garminSevenDayTrends } = vi.hoisted(() => ({
    generateStructuredResponse: vi.fn(),
    garminSevenDayTrends: vi.fn(),
}))
vi.mock('@/lib/ai/client', () => ({ generateStructuredResponse }))
vi.mock('@/lib/analytics/health/garmin-trends', () => ({ garminSevenDayTrends }))

import { loadRankingContext, scoreSession } from '../session-ranking'
import { buildRankingSystemPrompt, buildRankingUserPrompt, type RankingContext } from '../prompts/session-ranking'
import { SessionRankingSchema } from '../schemas/session-ranking'

const lifting = {
    id: 'b1', user_id: 'u1', name: 'Blank session', modality: 'LIFTING', source: 'blank',
    scheduled_date: '2026-11-02', is_completed: true,
}
const set = (over: Record<string, unknown>) => ({
    id: 's', workout_id: 'b1', user_id: 'u1', exercise_name: 'Back Squat', set_number: 1,
    actual_reps: 5, actual_weight_kg: 100, rir_actual: 2, is_pr: false,
    logged_at: '2026-11-02T18:00:00.000Z', ...over,
})
const activeBlock = {
    mesocycles: [{ id: 'm1', user_id: 'u1', name: 'Block 7', goal: 'STRENGTH', week_count: 6, is_active: true }],
    microcycles: [{
        id: 'mc3', user_id: 'u1', mesocycle_id: 'm1', week_number: 3, is_deload: false,
        start_date: '2026-10-29', end_date: '2026-11-04',
    }],
    session_inventory: [
        { user_id: 'u1', mesocycle_id: 'm1', week_number: 3, status: 'completed' },
        { user_id: 'u1', mesocycle_id: 'm1', week_number: 3, status: 'pending' },
    ],
}
const ctxBase: RankingContext = {
    workoutName: 'Blank session', modality: 'LIFTING', sessionDate: '2026-11-02',
    sets: [{ exerciseName: 'Back Squat', setNumber: 1, reps: 5, weightKg: 100, rirActual: 2, isPr: false }],
    cardio: null, history: [], recovery: null, block: null,
}

beforeEach(() => {
    vi.clearAllMocks()
    garminSevenDayTrends.mockResolvedValue({ last_synced: null, sleep_trend: 'flat', hrv_trend: 'flat', rhr_trend: 'flat' })
})

describe('SessionRankingSchema', () => {
    it('accepts a null weekFit', () => {
        expect(SessionRankingSchema.safeParse({ score: 7, verdict: 'Solid.', weekFit: null }).success).toBe(true)
    })

    it.each([[0], [11], [7.5]])('rejects a score of %s', score => {
        expect(SessionRankingSchema.safeParse({ score, verdict: 'x', weekFit: null }).success).toBe(false)
    })
})

describe('loadRankingContext', () => {
    it('collects the session, dated own history and the active week', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [lifting],
                exercise_sets: [
                    set({ id: 's1' }),
                    set({ id: 'old', workout_id: 'p1', logged_at: '2026-10-20T18:00:00.000Z', actual_weight_kg: 90 }),
                    set({ id: 'stale', workout_id: 'p2', logged_at: '2026-08-01T18:00:00.000Z' }),
                    set({ id: 'other', workout_id: 'p1', exercise_name: 'Curl', logged_at: '2026-10-20T18:00:00.000Z' }),
                    set({ id: 'planned', workout_id: 'p3', actual_reps: null, logged_at: '2026-10-21T18:00:00.000Z' }),
                ],
                ...activeBlock,
            },
        })
        const ctx = await loadRankingContext(client as never, 'u1', 'b1')
        expect(ctx.sets).toHaveLength(1)
        expect(ctx.history).toEqual([
            { date: '2026-10-20', label: 'Back Squat', detail: '1 sets, 5 total reps, top 90kg' },
        ])
        expect(ctx.block).toMatchObject({
            blockName: 'Block 7', weekNumber: 3, sessionsThisWeek: 2, completedThisWeek: 1,
        })
    })

    it('has no block when none is active', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).block).toBeNull()
    })

    it('has no block when the session date falls outside every week of the active block', async () => {
        const { client } = createFakeSupabase({
            tables: { workouts: [{ ...lifting, scheduled_date: '2025-01-01' }], exercise_sets: [set({})], ...activeBlock },
        })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).block).toBeNull()
    })

    it('reads cardio from the log and history from other logs', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [{ ...lifting, modality: 'CARDIO' }],
                cardio_logs: [
                    {
                        workout_id: 'b1', user_id: 'u1', duration_minutes: 30, distance_km: 5, avg_pace_sec_per_km: 360,
                        avg_heart_rate_bpm: null, max_heart_rate_bpm: null, perceived_effort_rpe: null,
                        logged_at: '2026-11-02T08:00:00.000Z',
                        raw_data_json: { sport: 'running', laps: [{}, {}] },
                    },
                    {
                        workout_id: 'p1', user_id: 'u1', duration_minutes: 40, distance_km: 7, avg_pace_sec_per_km: 342.9,
                        avg_heart_rate_bpm: 150, logged_at: '2026-10-25T08:00:00.000Z',
                    },
                ],
            },
        })
        const ctx = await loadRankingContext(client as never, 'u1', 'b1')
        expect(ctx.cardio).toMatchObject({ sport: 'running', distanceKm: 5, avgHeartRateBpm: null, lapCount: 2 })
        expect(ctx.history).toEqual([
            { date: '2026-10-25', label: 'Cardio', detail: '40 min, 7 km, 343 s/km, avg HR 150' },
        ])
    })

    it('refuses an unfinished session', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: [{ ...lifting, is_completed: false }] } })
        await expect(loadRankingContext(client as never, 'u1', 'b1')).rejects.toThrow('not finished')
    })

    it('throws on a failed read rather than scoring with half the context', async () => {
        const fake = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        fake.failNext('mesocycles', 'select', { message: 'down' })
        await expect(loadRankingContext(fake.client as never, 'u1', 'b1')).rejects.toThrow('down')
    })

    it('scores without recovery data when Garmin fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        garminSevenDayTrends.mockRejectedValue(new Error('no garmin'))
        const { client } = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).recovery).toBeNull()
    })
})

describe('scoreSession', () => {
    const ai = (weekFit: string | null) => generateStructuredResponse.mockResolvedValue({
        success: true,
        data: { score: 8, verdict: 'Up on last week.', weekFit },
        metadata: { model: 'test-model' },
    })

    it('returns null weekFit with no active block, even if the model supplies one', async () => {
        ai('Sits well with the week.')
        const res = await scoreSession(ctxBase)
        expect(res.success && res.data.weekFit).toBeNull()
    })

    it('keeps weekFit when a block is active', async () => {
        ai('Sits well with the week.')
        const res = await scoreSession({
            ...ctxBase,
            block: {
                blockName: 'B', goal: 'STRENGTH', weekNumber: 1, totalWeeks: 4, isDeload: false,
                sessionsThisWeek: 2, completedThisWeek: 1,
            },
        })
        expect(res.success && res.data.weekFit).toBe('Sits well with the week.')
    })

    it('passes a model failure through as a failure', async () => {
        generateStructuredResponse.mockResolvedValue({ success: false, error: 'overloaded' })
        expect(await scoreSession(ctxBase)).toEqual({ success: false, error: 'overloaded' })
    })
})

describe('ranking prompts', () => {
    const now = new Date('2026-11-02T20:00:00.000Z')

    it('tells the model to leave weekFit null with no block', () => {
        expect(buildRankingUserPrompt(ctxBase, now)).toContain('No active training block. weekFit must be null.')
    })

    it('date-stamps the prompt and every history line', () => {
        const text = buildRankingUserPrompt({
            ...ctxBase,
            history: [{ date: '2026-10-20', label: 'Back Squat', detail: '3 sets' }],
        }, now)
        expect(text).toContain('Today is 2026-11-02.')
        expect(text).toContain('2026-10-20 Back Squat: 3 sets')
    })

    it('says heart rate is absent instead of inventing it', () => {
        const text = buildRankingUserPrompt({
            ...ctxBase,
            modality: 'CARDIO',
            sets: [],
            cardio: {
                sport: 'running', durationMinutes: 30, distanceKm: 5, avgPaceSecPerKm: 360,
                avgHeartRateBpm: null, maxHeartRateBpm: null, perceivedEffortRpe: null, lapCount: 3,
            },
        }, now)
        expect(text).toContain('Heart rate: not recorded in this file')
        expect(text).toContain('6:00/km')
    })

    it('demands intent, with no sample verdict to copy', () => {
        const system = buildRankingSystemPrompt()
        expect(system).not.toMatch(/for example|e\.g\.|such as/i)
    })
})
