import { describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { isWeightPR, judgeWeightPR } from '../pr-detection.helpers'

const prior = (weight: number | null, over: Record<string, unknown> = {}) => ({
    id: `s-${weight}`, user_id: 'u1', exercise_name: 'Back Squat', actual_weight_kg: weight, ...over,
})

function check(rows: Record<string, unknown>[], weightKg: number | null, exercise = 'Back Squat') {
    const fake = createFakeSupabase({ tables: { exercise_sets: rows } })
    return { result: isWeightPR(fake.client as never, 'u1', exercise, weightKg) }
}

describe('isWeightPR', () => {
    it('counts the first logged weight for a movement as a PR', async () => {
        expect(await check([], 60).result).toBe(true)
    })

    it('counts a heavier weight as a PR and an equal or lighter one as not', async () => {
        const rows = [prior(100), prior(90)]
        expect(await check(rows, 102.5).result).toBe(true)
        expect(await check(rows, 100).result).toBe(false)
        expect(await check(rows, 80).result).toBe(false)
    })

    it('only compares the same movement and the same athlete', async () => {
        const rows = [prior(200, { exercise_name: 'Deadlift' }), prior(200, { user_id: 'u2' })]
        expect(await check(rows, 60).result).toBe(true)
    })

    it('compares with every name it is given', async () => {
        const fake = createFakeSupabase({ tables: { exercise_sets: [prior(100, { exercise_name: 'Bent-Over Barbell Row' })] } })
        const judge = (name: string | string[], kg: number) => judgeWeightPR(fake.client as never, 'u1', name, kg)
        expect(await judge('Barbell Row', 60)).toBe(true)
        expect(await judge(['Barbell Row', 'Bent-Over Barbell Row'], 60)).toBe(false)
        expect(await judge(['Barbell Row', 'Bent-Over Barbell Row'], 102.5)).toBe(true)
    })

    it.each([[null], [0]])('never counts a bodyweight set (%s) as a PR, even with no history', async weight => {
        expect(await check([], weight).result).toBe(false)
    })

    it('returns false and logs when the history read fails, rather than blocking the set', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        const fake = createFakeSupabase({ tables: { exercise_sets: [] } })
        fake.failNext('exercise_sets', 'select', { message: 'read failed' })
        expect(await isWeightPR(fake.client as never, 'u1', 'Back Squat', 100)).toBe(false)
        expect(logged).toHaveBeenCalledOnce()
        logged.mockRestore()
    })

    it('judgeWeightPR tells a failed read apart from "not a best"', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        const fake = createFakeSupabase({ tables: { exercise_sets: [prior(100)] } })
        const judge = (kg: number) => judgeWeightPR(fake.client as never, 'u1', 'Back Squat', kg)
        expect([await judge(90), await judge(110)]).toEqual([false, true])
        fake.failNext('exercise_sets', 'select')
        expect(await judge(110)).toBeNull()
        expect(logged).toHaveBeenCalledExactlyOnceWith('[judgeWeightPR] read failed', expect.anything())
        logged.mockRestore()
    })

    describe('leaving a set out', () => {
        const at = (id: string, weight: number, logged_at: string, over: Record<string, unknown> = {}) =>
            prior(weight, { id, logged_at, actual_reps: 5, ...over })
        const pr = (rows: Record<string, unknown>[], weight: number, ...rest: [(string | string[])?, string?]) => {
            const fake = createFakeSupabase({ tables: { exercise_sets: rows } })
            return isWeightPR(fake.client as never, 'u1', 'Back Squat', weight, ...rest)
        }

        it('does not compare a set with itself', async () => {
            const rows = [at('a', 100, '2026-12-01T10:00:00Z'), at('b', 90, '2026-11-01T10:00:00Z')]
            expect(await pr(rows, 100)).toBe(false)
            expect(await pr(rows, 100, 'a')).toBe(true)
            expect(await pr(rows, 90, 'a')).toBe(false)
        })

        it('does not let a weight that never moved stand as the best', async () => {
            const rows = [at('a', 100, '2026-12-01T10:00:00Z', { actual_reps: 0 })]
            expect(await pr(rows, 100, 'b')).toBe(true)
            // The older callers pass no set and keep the comparison they always had.
            expect(await pr(rows, 100)).toBe(false)
        })

        it('can leave several sets out', async () => {
            const rows = [at('a', 100, '2026-12-01T10:00:00Z'), at('b', 100, '2026-12-01T10:00:00Z')]
            expect(await pr(rows, 100, 'a')).toBe(false)
            expect(await pr(rows, 100, ['a', 'b'])).toBe(true)
        })

        it('can compare only with what was logged by a given time', async () => {
            const rows = [at('a', 80, '2026-12-01T10:00:00Z'), at('later', 120, '2026-12-01T10:20:00Z')]
            expect(await pr(rows, 100, 'mine', '2026-12-01T10:10:00Z')).toBe(true)
            expect(await pr(rows, 100, 'mine')).toBe(false)
        })
    })
})
