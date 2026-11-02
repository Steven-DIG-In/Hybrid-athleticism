import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { getMovementSuggestions } from '../blank-session.actions'

const loggedSet = (over: Record<string, unknown>) => ({
    workout_id: 'b1', user_id: 'u1', actual_reps: 5, logged_at: '2026-11-02T18:40:00.000Z', ...over,
})

function seed(tables: Record<string, Record<string, unknown>[]>) {
    current.fake = createFakeSupabase({ tables })
}

beforeEach(() => seed({ exercise_sets: [] }))

describe('getMovementSuggestions', () => {
    it('returns distinct names, most recent first, collapsing case variants', async () => {
        seed({
            exercise_sets: [
                loggedSet({ id: '1', exercise_name: 'Squat', logged_at: '2026-10-01T00:00:00Z', muscle_group: 'legs' }),
                loggedSet({ id: '2', exercise_name: 'Bench Press', logged_at: '2026-10-03T00:00:00Z', muscle_group: 'chest' }),
                loggedSet({ id: '3', exercise_name: 'bench press', logged_at: '2026-10-02T00:00:00Z' }),
                loggedSet({ id: '4', exercise_name: 'Planned Only', actual_reps: null }),
            ],
        })
        expect(await getMovementSuggestions()).toEqual({
            success: true,
            data: [
                { name: 'Bench Press', muscleGroup: 'chest' },
                { name: 'Squat', muscleGroup: 'legs' },
            ],
        })
    })

    it('surfaces a failed read', async () => {
        current.fake.failNext('exercise_sets', 'select', { message: 'nope' })
        expect(await getMovementSuggestions()).toEqual({ success: false, error: 'nope' })
    })
})
