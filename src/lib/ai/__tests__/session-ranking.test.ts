import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase as createBareFake, type FakeSupabaseOptions } from '@/lib/__tests__/helpers/fake-supabase'

/**
 * Every set and log belongs to a workout in the database (foreign key). The history reads
 * join that workout, so a fixture that names a workout_id without a row for it is not a
 * state the database can be in. Any missing parent is added here as a programmed workout.
 */
function createFakeSupabase(options: FakeSupabaseOptions = {}) {
    const tables = { ...(options.tables ?? {}) }
    const workouts = [...(tables.workouts ?? [])]
    const known = new Set(workouts.map(w => w.id))
    for (const child of [...(tables.exercise_sets ?? []), ...(tables.cardio_logs ?? [])]) {
        if (child.workout_id && !known.has(child.workout_id)) {
            known.add(child.workout_id)
            workouts.push({ id: child.workout_id, user_id: 'u1', source: 'programmed' })
        }
    }
    return createBareFake({ ...options, tables: { ...tables, workouts } })
}

const { generateStructuredResponse, garminSevenDayTrends } = vi.hoisted(() => ({
    generateStructuredResponse: vi.fn(),
    garminSevenDayTrends: vi.fn(),
}))
vi.mock('@/lib/ai/client', () => ({ generateStructuredResponse }))
vi.mock('@/lib/analytics/health/garmin-trends', () => ({ garminSevenDayTrends }))

import { loadRankingContext, scoreSession } from '../session-ranking'
import {
    buildRankingSystemPrompt, buildRankingUserPrompt, formatPace, type RankingContext,
} from '../prompts/session-ranking'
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
const cardioLog = (over: Record<string, unknown>) => ({
    workout_id: 'p', user_id: 'u1', duration_minutes: 40, distance_km: 7, avg_pace_sec_per_km: 342.9,
    avg_heart_rate_bpm: 150, logged_at: '2026-10-25T08:00:00.000Z', raw_data_json: { sport: 'running' }, ...over,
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
                    set({ id: 'future', workout_id: 'p4', logged_at: '2026-11-03T08:00:00.000Z', actual_weight_kg: 140 }),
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

    describe('Train sessions never reach the scoring history', () => {
        const parent = (id: string, source: string, modality = 'LIFTING') => ({
            id, user_id: 'u1', name: id, modality, source, scheduled_date: '2026-10-20', is_completed: true,
        })

        it('leaves a Train set out of what is sent, and keeps blank and programmed history', async () => {
            const { client } = createFakeSupabase({
                tables: {
                    workouts: [lifting, parent('tr', 'train'), parent('bl', 'blank'), parent('pr', 'programmed')],
                    exercise_sets: [
                        set({}),
                        set({ id: 'train-set', workout_id: 'tr', logged_at: '2026-10-21T18:00:00.000Z', actual_weight_kg: 777 }),
                        set({ id: 'blank-set', workout_id: 'bl', logged_at: '2026-10-20T18:00:00.000Z', actual_weight_kg: 90 }),
                        set({ id: 'prog-set', workout_id: 'pr', logged_at: '2026-10-19T18:00:00.000Z', actual_weight_kg: 85 }),
                    ],
                },
            })
            const ctx = await loadRankingContext(client as never, 'u1', 'b1')
            expect(ctx.history.map(h => h.detail)).toEqual([
                '1 sets, 5 total reps, top 90kg',
                '1 sets, 5 total reps, top 85kg',
            ])
            expect(buildRankingUserPrompt(ctx, new Date('2026-11-02T20:00:00Z'))).not.toContain('777')
        })

        it('does not let Train sets use up the 500-row limit', async () => {
            const trainSets = Array.from({ length: 500 }, (_, i) =>
                set({ id: `t${i}`, workout_id: 'tr', logged_at: '2026-10-25T18:00:00.000Z' }))
            const { client } = createFakeSupabase({
                tables: {
                    workouts: [lifting, parent('tr', 'train'), parent('bl', 'blank')],
                    exercise_sets: [set({}), ...trainSets, set({ id: 'blank-set', workout_id: 'bl', logged_at: '2026-10-20T18:00:00.000Z', actual_weight_kg: 90 })],
                },
            })
            expect((await loadRankingContext(client as never, 'u1', 'b1')).history).toEqual([
                { date: '2026-10-20', label: 'Back Squat', detail: '1 sets, 5 total reps, top 90kg' },
            ])
        })

        it('leaves a Train rowing log out of cardio history, and keeps blank and programmed logs', async () => {
            const row = (id: string, source: string) => parent(id, source, 'CARDIO')
            const { client } = createFakeSupabase({
                tables: {
                    workouts: [{ ...lifting, modality: 'CARDIO' }, row('tr', 'train'), row('bl', 'blank'), row('pr', 'programmed')],
                    cardio_logs: [
                        cardioLog({ workout_id: 'b1', logged_at: '2026-11-02T08:00:00.000Z', raw_data_json: { sport: 'rowing', laps: [] } }),
                        cardioLog({ workout_id: 'tr', logged_at: '2026-10-30T08:00:00.000Z', distance_km: 9.9, raw_data_json: { sport: 'rowing' } }),
                        cardioLog({ workout_id: 'bl', logged_at: '2026-10-27T08:00:00.000Z', distance_km: 6, raw_data_json: { sport: 'rowing' } }),
                        cardioLog({ workout_id: 'pr', logged_at: '2026-10-26T08:00:00.000Z', distance_km: 5, raw_data_json: { sport: 'rowing' } }),
                    ],
                },
            })
            const ctx = await loadRankingContext(client as never, 'u1', 'b1')
            expect(ctx.history.map(h => h.date)).toEqual(['2026-10-27', '2026-10-26'])
            expect(JSON.stringify(ctx.history)).not.toContain('9.9')
        })

        it('does not let Train rowing logs use up the cardio row limit', async () => {
            const trainLogs = Array.from({ length: 100 }, (_, i) =>
                cardioLog({ workout_id: 'tr', logged_at: '2026-10-30T08:00:00.000Z', id: `t${i}`, raw_data_json: { sport: 'rowing' } }))
            const { client } = createFakeSupabase({
                tables: {
                    workouts: [{ ...lifting, modality: 'CARDIO' }, parent('tr', 'train', 'CARDIO'), parent('bl', 'blank', 'CARDIO')],
                    cardio_logs: [
                        cardioLog({ workout_id: 'b1', logged_at: '2026-11-02T08:00:00.000Z', raw_data_json: { sport: 'rowing', laps: [] } }),
                        ...trainLogs,
                        cardioLog({ workout_id: 'bl', logged_at: '2026-10-27T08:00:00.000Z', raw_data_json: { sport: 'rowing' } }),
                    ],
                },
            })
            expect((await loadRankingContext(client as never, 'u1', 'b1')).history.map(h => h.date)).toEqual(['2026-10-27'])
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
                    cardioLog({ workout_id: 'p1' }),
                ],
            },
        })
        const ctx = await loadRankingContext(client as never, 'u1', 'b1')
        expect(ctx.cardio).toMatchObject({ sport: 'running', distanceKm: 5, avgHeartRateBpm: null, lapCount: 2 })
        expect(ctx.history).toEqual([
            { date: '2026-10-25', label: 'running', detail: '40 min, 7 km, 5:43/km, avg HR 150' },
        ])
    })

    describe('cardio history is like for like and bounded by the session date', () => {
        const history = [
            cardioLog({ workout_id: 'run' }),
            cardioLog({
                workout_id: 'ride', distance_km: 30, duration_minutes: 60, avg_pace_sec_per_km: 120,
                logged_at: '2026-10-27T08:00:00.000Z', raw_data_json: { sport: 'cycling' },
            }),
            cardioLog({ workout_id: 'programmed', logged_at: '2026-10-28T08:00:00.000Z', raw_data_json: null }),
            cardioLog({ workout_id: 'later-run', logged_at: '2026-11-03T08:00:00.000Z' }),
            cardioLog({ workout_id: 'old-run', logged_at: '2026-08-01T08:00:00.000Z' }),
        ]
        const sessionLog = (sport: string) => cardioLog({
            workout_id: 'b1', logged_at: '2026-11-02T08:00:00.000Z', raw_data_json: { sport, laps: [] },
        })

        it('compares a run only with earlier runs', async () => {
            const { client } = createFakeSupabase({
                tables: { workouts: [{ ...lifting, modality: 'CARDIO' }], cardio_logs: [sessionLog('running'), ...history] },
            })
            expect((await loadRankingContext(client as never, 'u1', 'b1')).history).toEqual([
                { date: '2026-10-25', label: 'running', detail: '40 min, 7 km, 5:43/km, avg HR 150' },
            ])
        })

        it('compares a ride only with earlier rides', async () => {
            const { client } = createFakeSupabase({
                tables: { workouts: [{ ...lifting, modality: 'CARDIO' }], cardio_logs: [sessionLog('cycling'), ...history] },
            })
            expect((await loadRankingContext(client as never, 'u1', 'b1')).history).toEqual([
                { date: '2026-10-27', label: 'cycling', detail: '60 min, 30 km, 2:00/km, avg HR 150' },
            ])
        })
    })

    it('measures history from the session date, so a back-dated session sees its own period', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [{ ...lifting, scheduled_date: '2026-06-01' }],
                exercise_sets: [
                    set({ logged_at: '2026-06-01T18:00:00.000Z' }),
                    set({ id: 'in', workout_id: 'p1', logged_at: '2026-05-10T18:00:00.000Z', actual_weight_kg: 95 }),
                    set({ id: 'before', workout_id: 'p2', logged_at: '2026-03-01T18:00:00.000Z' }),
                    set({ id: 'after', workout_id: 'p3', logged_at: '2026-06-15T18:00:00.000Z', actual_weight_kg: 120 }),
                ],
            },
        })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).history).toEqual([
            { date: '2026-05-10', label: 'Back Squat', detail: '1 sets, 5 total reps, top 95kg' },
        ])
    })

    it('keeps history up to the end of the session date, not past it', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [lifting],
                exercise_sets: [
                    set({}),
                    set({ id: 'earlier', workout_id: 'p1', logged_at: '2026-11-02T06:00:00.000Z', actual_weight_kg: 80 }),
                    set({ id: 'next-day', workout_id: 'p2', logged_at: '2026-11-03T00:00:00.000Z', actual_weight_kg: 140 }),
                ],
            },
        })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).history).toEqual([
            { date: '2026-11-02', label: 'Back Squat', detail: '1 sets, 5 total reps, top 80kg' },
        ])
    })

    it.each([
        ['an empty lifting session', { workouts: [lifting], exercise_sets: [] }],
        ['a cardio session with no log', { workouts: [{ ...lifting, modality: 'CARDIO' }], cardio_logs: [] }],
    ])('refuses %s as nothing logged', async (_name, tables) => {
        const { client } = createFakeSupabase({ tables })
        await expect(loadRankingContext(client as never, 'u1', 'b1')).rejects.toThrow('Nothing logged')
    })

    it('refuses a programmed session, which is not off-programme', async () => {
        const { client } = createFakeSupabase({
            tables: { workouts: [{ ...lifting, source: 'programmed', microcycle_id: 'mc1' }], exercise_sets: [set({})] },
        })
        await expect(loadRankingContext(client as never, 'u1', 'b1')).rejects.toThrow('off-programme')
    })

    it("refuses another athlete's session", async () => {
        const { client } = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        await expect(loadRankingContext(client as never, 'u2', 'b1')).rejects.toThrow('Session not found')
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

    describe('recovery is only used when it is from around the session date', () => {
        const trends = (lastSynced: string) => garminSevenDayTrends.mockResolvedValue({
            last_synced: lastSynced, sleep_trend: 'up', hrv_trend: 'flat', rhr_trend: 'down',
        })
        const ctxFor = async (sessionDate: string) => {
            const { client } = createFakeSupabase({
                tables: { workouts: [{ ...lifting, scheduled_date: sessionDate }], exercise_sets: [set({})] },
            })
            return loadRankingContext(client as never, 'u1', 'b1')
        }

        it.each(['2026-10-31', '2026-11-02', '2026-11-04'])('keeps trends last synced %s for a session on 2026-11-02', async day => {
            trends(day)
            expect((await ctxFor('2026-11-02')).recovery).toEqual({
                lastSynced: day, sleepTrend: 'up', hrvTrend: 'flat', restingHrTrend: 'down',
            })
        })

        it.each(['2026-10-28', '2026-11-05'])('drops trends last synced %s for a session on 2026-11-02', async day => {
            trends(day)
            expect((await ctxFor('2026-11-02')).recovery).toBeNull()
        })

        it('drops this week\'s trends for an old session', async () => {
            trends('2026-11-02')
            expect((await ctxFor('2026-06-01')).recovery).toBeNull()
        })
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

    it.each([[342.9, '5:43/km'], [359.6, '6:00/km'], [360, '6:00/km'], [299.4, '4:59/km']])(
        'formats a pace of %s s/km as %s, never rolling seconds over to 60',
        (sec, text) => expect(formatPace(sec)).toBe(text),
    )

    it('says the history is the weeks before the session, not before today', () => {
        expect(buildRankingUserPrompt(ctxBase, now)).toContain('8 WEEKS BEFORE THIS SESSION')
    })

    it('demands intent, with no sample verdict to copy', () => {
        const system = buildRankingSystemPrompt()
        expect(system).not.toMatch(/for example|e\.g\.|such as/i)
    })
})
