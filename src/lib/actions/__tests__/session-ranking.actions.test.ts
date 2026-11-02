import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current, loadRankingContext, scoreSession } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    loadRankingContext: vi.fn(),
    scoreSession: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('@/lib/ai/session-ranking', () => ({ loadRankingContext, scoreSession }))

import { getSessionRanking, rankSession } from '../session-ranking.actions'

const scored = { score: 8, verdict: 'Up on last week.', weekFit: null, model: 'test-model' }

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    current.fake = createFakeSupabase({
        tables: { workouts: [{ id: 'b1', user_id: 'u1', is_completed: true }], session_assessments: [] },
        unique: { session_assessments: [['workout_id']] },
    })
    loadRankingContext.mockResolvedValue({})
    scoreSession.mockResolvedValue({ success: true, data: scored })
})

describe('rankSession', () => {
    it('stores score, verdict, week fit, time and model', async () => {
        expect((await rankSession('b1')).success).toBe(true)
        expect(current.fake.rows('session_assessments')[0]).toMatchObject({
            workout_id: 'b1', user_id: 'u1', score: 8, verdict: 'Up on last week.',
            week_fit: null, ranking_model: 'test-model',
        })
        expect(current.fake.rows('session_assessments')[0].ranked_at).toBeTruthy()
    })

    it('RANKING FAILURE LEAVES THE SESSION SAVED: model failure writes nothing', async () => {
        scoreSession.mockResolvedValue({ success: false, error: 'overloaded' })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'overloaded' })
        expect(current.fake.wrote('workouts')).toBe(false)
        expect(current.fake.rows('workouts')[0].is_completed).toBe(true)
        expect(current.fake.rows('session_assessments')).toHaveLength(0)
    })

    it('turns a thrown context failure into a retryable result', async () => {
        loadRankingContext.mockRejectedValue(new Error('history read failed'))
        expect(await rankSession('b1')).toEqual({ success: false, error: 'history read failed' })
        expect(current.fake.wrote('workouts')).toBe(false)
    })

    it('surfaces a failed save', async () => {
        current.fake.failNext('session_assessments', 'upsert', { message: 'nope' })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'nope' })
    })

    it('a retry replaces the score without adding a row or wiping athlete feedback', async () => {
        current.fake.rows('session_assessments').push({
            id: 'a1', workout_id: 'b1', user_id: 'u1', overall_feeling: 'great', score: 3,
            verdict: 'Old.', ranked_at: '2026-11-02T19:00:00.000Z',
        })
        await rankSession('b1', { force: true })
        expect(scoreSession).toHaveBeenCalledTimes(1)
        expect(current.fake.rows('session_assessments')).toHaveLength(1)
        expect(current.fake.rows('session_assessments')[0]).toMatchObject({ overall_feeling: 'great', score: 8 })
    })

    it("writes nothing for another athlete's session, and never calls the model", async () => {
        const actual = await vi.importActual<typeof import('@/lib/ai/session-ranking')>('@/lib/ai/session-ranking')
        loadRankingContext.mockImplementation(actual.loadRankingContext)
        current.fake = createFakeSupabase({
            userId: 'u2',
            tables: {
                workouts: [{
                    id: 'b1', user_id: 'u1', name: 'Blank session', modality: 'LIFTING', source: 'blank',
                    scheduled_date: '2026-11-02', is_completed: true,
                }],
                session_assessments: [],
            },
        })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'Session not found' })
        expect(scoreSession).not.toHaveBeenCalled()
        expect(current.fake.wrote('session_assessments')).toBe(false)
        expect(current.fake.wrote('workouts')).toBe(false)
    })

    it('refuses an unauthenticated caller', async () => {
        current.fake = createFakeSupabase({ userId: null })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'Not authenticated' })
    })
})

describe('rankSession auto path', () => {
    const stored = {
        id: 'a1', workout_id: 'b1', user_id: 'u1', score: 7, verdict: 'Solid.',
        week_fit: null, ranked_at: '2026-11-02T19:00:00.000Z',
    }

    it('BACK TO ?rank=1: a scored session returns its score, with no model call and no write', async () => {
        current.fake.rows('session_assessments').push(stored)
        expect(await rankSession('b1')).toEqual({
            success: true,
            data: { score: 7, verdict: 'Solid.', weekFit: null, rankedAt: stored.ranked_at },
        })
        expect(loadRankingContext).not.toHaveBeenCalled()
        expect(scoreSession).not.toHaveBeenCalled()
        expect(current.fake.wrote('session_assessments')).toBe(false)
        expect(current.fake.rows('session_assessments')[0]).toEqual(stored)
    })

    it('cannot re-spend on a failed read: it fails closed, and the page read is not what guards it', async () => {
        current.fake.rows('session_assessments').push(stored)
        current.fake.failNext('session_assessments', 'select', { message: 'read failed' })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'read failed' })
        expect(scoreSession).not.toHaveBeenCalled()
        expect(current.fake.wrote('session_assessments')).toBe(false)
    })

    it('scores a session with no assessment yet', async () => {
        expect((await rankSession('b1')).success).toBe(true)
        expect(scoreSession).toHaveBeenCalledTimes(1)
    })

    it('scores a session whose assessment row has no score', async () => {
        current.fake.rows('session_assessments').push({ id: 'a1', workout_id: 'b1', user_id: 'u1', score: null })
        await rankSession('b1')
        expect(scoreSession).toHaveBeenCalledTimes(1)
    })

    it('a forced retry calls the model and rewrites the score', async () => {
        current.fake.rows('session_assessments').push(stored)
        await rankSession('b1', { force: true })
        expect(scoreSession).toHaveBeenCalledTimes(1)
        expect(current.fake.rows('session_assessments')[0].score).toBe(8)
    })

    it('a forced retry still scores an unscored session after a failed read', async () => {
        current.fake.failNext('session_assessments', 'select', { message: 'read failed' })
        expect((await rankSession('b1', { force: true })).success).toBe(true)
    })
})

describe('getSessionRanking', () => {
    it('is null for a session not yet ranked', async () => {
        expect(await getSessionRanking('b1')).toEqual({ success: true, data: null })
    })

    it('is null for an assessment row with no score', async () => {
        current.fake.rows('session_assessments').push({ workout_id: 'b1', user_id: 'u1', overall_feeling: 'great' })
        expect(await getSessionRanking('b1')).toEqual({ success: true, data: null })
    })

    it('returns the stored ranking', async () => {
        current.fake.rows('session_assessments').push({
            workout_id: 'b1', user_id: 'u1', score: 7, verdict: 'Fine.', week_fit: 'Good.', ranked_at: '2026-11-02T20:00:00Z',
        })
        expect(await getSessionRanking('b1')).toEqual({
            success: true,
            data: { score: 7, verdict: 'Fine.', weekFit: 'Good.', rankedAt: '2026-11-02T20:00:00Z' },
        })
    })

    it('surfaces a failed read', async () => {
        current.fake.failNext('session_assessments', 'select', { message: 'nope' })
        expect(await getSessionRanking('b1')).toEqual({ success: false, error: 'nope' })
    })
})
