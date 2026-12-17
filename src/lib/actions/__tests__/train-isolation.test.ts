import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current, setTrainingMax, advanceBlockPointer, generatePerformanceDeltas } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    setTrainingMax: vi.fn(),
    advanceBlockPointer: vi.fn(),
    generatePerformanceDeltas: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('../training-maxes.actions', () => ({ setTrainingMax }))
vi.mock('../block-pointer.actions', () => ({ advanceBlockPointer }))
vi.mock('../performance-deltas.actions', () => ({ generatePerformanceDeltas }))

import { resolveSessionPage } from '@/components/workout/blank-session.view'
import { recentSessionHref } from '@/components/data/recent-session'
import { recalibrateFromTopSet } from '../recalibrate-from-top-set.actions'
import { updateExerciseSet } from '../logging.actions'
import {
    completeWorkout, getTodaysWorkout, getWorkoutById, startWorkout, swapExercise, updateWorkoutDate,
} from '../workout.actions'

const REFUSAL = 'Open this session in Train.'
const today = new Date().toISOString().split('T')[0]

const trainWorkout = {
    id: 't1', user_id: 'u1', source: 'train', modality: 'LIFTING', microcycle_id: null,
    session_inventory_id: null, is_completed: false, scheduled_date: today, name: 'Madcow A',
}
const programmedWorkout = {
    id: 'p1', user_id: 'u1', source: 'programmed', modality: 'LIFTING', microcycle_id: 'mc1',
    session_inventory_id: null, is_completed: false, scheduled_date: '2026-12-01', name: 'Upper',
}
const blankWorkout = {
    id: 'b1', user_id: 'u1', source: 'blank', modality: 'LIFTING', microcycle_id: null,
    session_inventory_id: null, is_completed: false, scheduled_date: '2026-12-01', name: 'Blank',
}
const topSet = (workoutId: string) => ({
    id: `s-${workoutId}`, workout_id: workoutId, user_id: 'u1', exercise_name: 'Back Squat', set_number: 1,
    target_weight_kg: 100, target_reps: 5, actual_weight_kg: 120, actual_reps: 8, is_amrap: true,
    // What PostgREST returns for `workouts(source)` on the set's own workout.
    workouts: { source: workoutId === 't1' ? 'train' : 'programmed' },
})

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
    current.fake = createFakeSupabase({
        tables: {
            workouts: [trainWorkout, programmedWorkout, blankWorkout],
            exercise_sets: [topSet('t1'), topSet('p1')],
            profiles: [{ id: 'u1', training_maxes: { squat: { trainingMaxKg: 100 } } }],
            session_inventory: [], conditioning_logs: [],
            ...extra,
        },
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    seed()
})

describe('session pages', () => {
    it('sends a Train session to its own page, finished or not', () => {
        for (const is_completed of [false, true]) {
            expect(resolveSessionPage({ source: 'train', is_completed, modality: 'LIFTING' }, undefined)).toEqual({ kind: 'train' })
            expect(resolveSessionPage({ source: 'train', is_completed, modality: 'CARDIO' }, '1')).toEqual({ kind: 'train' })
        }
    })

    it('links a recent Train session to its Train page', () => {
        expect(recentSessionHref({ id: 'w1', source: 'train' })).toBe('/train/session/w1')
    })
})

describe('recalibrateFromTopSet', () => {
    it('does nothing for a Train workout: no summary, no writes, no training max', async () => {
        expect(await recalibrateFromTopSet('t1')).toEqual([])
        expect(setTrainingMax).not.toHaveBeenCalled()
        expect(current.fake.writes).toEqual([])
    })

    it('still recalibrates a programmed workout (control)', async () => {
        const summary = await recalibrateFromTopSet('p1')
        expect(summary.length).toBeGreaterThan(0)
    })
})

describe('actions on a Train workout write nothing', () => {
    it('completeWorkout', async () => {
        const res = await completeWorkout('t1', 45)
        expect(res).toEqual({ success: false, error: REFUSAL })
        expect(current.fake.writes).toEqual([])
        expect(advanceBlockPointer).not.toHaveBeenCalled()
        expect(current.fake.rows('workouts').find(w => w.id === 't1')!.is_completed).toBe(false)
    })

    it('startWorkout', async () => {
        seed({ workouts: [{ ...trainWorkout, scheduled_date: '2026-12-20' }] })
        expect(await startWorkout('t1')).toEqual({ success: false, error: REFUSAL })
        expect(current.fake.writes).toEqual([])
        expect(current.fake.rows('workouts')[0].scheduled_date).toBe('2026-12-20')
    })

    it('swapExercise', async () => {
        expect(await swapExercise('t1', 'Back Squat', 'Front Squat')).toEqual({ success: false, error: REFUSAL })
        expect(current.fake.writes).toEqual([])
        expect(current.fake.rows('exercise_sets').find(s => s.workout_id === 't1')!.exercise_name).toBe('Back Squat')
    })

    it('updateWorkoutDate', async () => {
        expect(await updateWorkoutDate('t1', '2026-12-30')).toEqual({ success: false, error: REFUSAL })
        expect(current.fake.writes).toEqual([])
    })

    it('updateExerciseSet', async () => {
        const res = await updateExerciseSet('s-t1', { actualReps: 5, actualWeightKg: 100 })
        expect(res).toEqual({ success: false, error: REFUSAL })
        expect(current.fake.writes).toEqual([])
    })
})

describe('the same actions still work for programmed and blank workouts', () => {
    it('completeWorkout completes a programmed workout', async () => {
        const res = await completeWorkout('p1', 45)
        expect(res.success).toBe(true)
        expect(current.fake.rows('workouts').find(w => w.id === 'p1')!.is_completed).toBe(true)
    })

    it('startWorkout, updateWorkoutDate and swapExercise work on a programmed workout', async () => {
        expect((await startWorkout('p1')).success).toBe(true)
        expect((await updateWorkoutDate('p1', '2026-12-30')).success).toBe(true)
        expect(await swapExercise('p1', 'Back Squat', 'Front Squat')).toEqual({ success: true, data: { updatedCount: 1 } })
    })

    it('updateExerciseSet logs a set of a programmed workout', async () => {
        expect((await updateExerciseSet('s-p1', { actualReps: 5, actualWeightKg: 100 })).success).toBe(true)
    })

    it('a blank workout is not refused', async () => {
        expect((await updateWorkoutDate('b1', '2026-12-30')).success).toBe(true)
    })

    it('an unknown workout keeps its own error, not the Train refusal', async () => {
        const res = await updateWorkoutDate('nope', '2026-12-30')
        expect(res.success).toBe(false)
        expect(res.success === false && res.error).not.toBe(REFUSAL)
    })
})

describe('readers', () => {
    it('getWorkoutById still returns a Train workout, for the Train page', async () => {
        const res = await getWorkoutById('t1')
        expect(res.success && res.data.id).toBe('t1')
    })

    it("getTodaysWorkout does not offer today's Train session as the programmed one", async () => {
        const res = await getTodaysWorkout()
        expect(res.success && res.data.workout).toBeNull()
    })
})
