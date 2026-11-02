import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath } from 'next/cache'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current, setTrainingMax, advanceBlockPointer, recalibrateFromTopSet } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    setTrainingMax: vi.fn(),
    advanceBlockPointer: vi.fn(),
    recalibrateFromTopSet: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('../training-maxes.actions', () => ({ setTrainingMax }))
vi.mock('../block-pointer.actions', () => ({ advanceBlockPointer }))
vi.mock('../recalibrate-from-top-set.actions', () => ({ recalibrateFromTopSet }))

import {
    acceptMaxChange,
    addBlankSet,
    deleteBlankSet,
    discardBlankSession,
    endBlankSession,
    getCurrentMaxes,
    getOpenBlankSession,
    startBlankSession,
} from '../blank-session.actions'

const openWorkout = {
    id: 'b1', user_id: 'u1', source: 'blank', modality: 'LIFTING', microcycle_id: null,
    session_inventory_id: null, is_completed: false, scheduled_date: '2026-11-02',
    created_at: '2026-11-02T18:00:00.000Z', name: 'Blank session',
}
const setInput = {
    clientSetId: 'set-1', workoutId: 'b1', exerciseName: 'Back Squat',
    actualReps: 5, actualWeightKg: 100, rirActual: 2, localDate: '2026-11-02',
}
const loggedSet = (over: Record<string, unknown> = {}) => ({
    id: 's1', workout_id: 'b1', user_id: 'u1', exercise_name: 'Back Squat', set_number: 1,
    actual_reps: 5, actual_weight_kg: 100, rir_actual: 2, logged_at: '2026-11-02T18:40:00.000Z',
    ...over,
})

function seed(tables: Record<string, Record<string, unknown>[]> = {}, userId?: string | null) {
    current.fake = createFakeSupabase({
        userId,
        tables: { workouts: [], exercise_sets: [], profiles: [{ id: 'u1', training_maxes: {} }], ...tables },
    })
    return current.fake
}

beforeEach(() => {
    vi.clearAllMocks()
    seed()
})

describe('startBlankSession', () => {
    it('creates a blank workout with no block link, on the client local date', async () => {
        const res = await startBlankSession('2026-11-02')
        expect(res.success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            source: 'blank', microcycle_id: null, session_inventory_id: null,
            modality: 'LIFTING', scheduled_date: '2026-11-02', is_completed: false,
        })
    })

    it('resumes the open session instead of opening a second', async () => {
        seed({ workouts: [openWorkout] })
        expect(await startBlankSession('2026-11-03')).toEqual({ success: true, data: { workoutId: 'b1' } })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })

    it('surfaces a failed insert', async () => {
        current.fake.failNext('workouts', 'insert', { message: 'db down' })
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'db down' })
    })

    it('surfaces a failed open-session read rather than opening a duplicate', async () => {
        current.fake.failNext('workouts', 'select', { message: 'read failed' })
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'read failed' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it('rejects a malformed date', async () => {
        expect((await startBlankSession('tomorrow')).success).toBe(false)
    })

    it('refuses an unauthenticated caller', async () => {
        seed({}, null)
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'Not authenticated' })
    })
})

describe('getOpenBlankSession', () => {
    it('ignores finished sessions and programmed workouts', async () => {
        seed({
            workouts: [
                { ...openWorkout, id: 'done', is_completed: true },
                { ...openWorkout, id: 'prog', source: 'programmed', microcycle_id: 'm1' },
            ],
        })
        expect(await getOpenBlankSession()).toEqual({ success: true, data: null })
    })

    it('returns the open session with its sets', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        const res = await getOpenBlankSession()
        expect(res.success && res.data?.exercise_sets).toHaveLength(1)
    })
})

describe('addBlankSet', () => {
    beforeEach(() => { seed({ workouts: [openWorkout] }) })

    it('inserts actuals only, leaving every target null', async () => {
        const res = await addBlankSet(setInput)
        expect(res.success).toBe(true)
        const row = current.fake.rows('exercise_sets')[0]
        expect(row).toMatchObject({
            id: 'set-1', exercise_name: 'Back Squat', set_number: 1,
            actual_reps: 5, actual_weight_kg: 100, rir_actual: 2,
        })
        expect(row.logged_at).toBeTruthy()
        for (const col of ['target_reps', 'target_weight_kg', 'target_rir', 'notes']) {
            expect(row[col] ?? null).toBeNull()
        }
    })

    describe('session date', () => {
        const stale = { ...openWorkout, scheduled_date: '2026-10-30' }

        it('moves an empty session to the client local date when its first set lands', async () => {
            seed({ workouts: [stale] })
            expect((await addBlankSet({ ...setInput, localDate: '2026-11-02' })).success).toBe(true)
            expect(current.fake.rows('workouts')[0].scheduled_date).toBe('2026-11-02')
        })

        it('leaves a session with sets on its day, even if the next set lands days later', async () => {
            seed({ workouts: [stale], exercise_sets: [loggedSet({ id: 's0' })] })
            await addBlankSet({ ...setInput, localDate: '2026-11-02' })
            expect(current.fake.rows('workouts')[0].scheduled_date).toBe('2026-10-30')
            expect(current.fake.rows('exercise_sets')).toHaveLength(2)
        })

        it('counts sets of any movement as the session having sets', async () => {
            seed({ workouts: [stale], exercise_sets: [loggedSet({ id: 's0', exercise_name: 'Deadlift' })] })
            await addBlankSet({ ...setInput, exerciseName: 'Bench Press', localDate: '2026-11-02' })
            expect(current.fake.rows('workouts')[0].scheduled_date).toBe('2026-10-30')
        })

        it('writes nothing when the date is already right', async () => {
            seed({ workouts: [openWorkout] })
            await addBlankSet(setInput)
            expect(current.fake.writes.filter(w => w.table === 'workouts')).toEqual([])
        })

        it('keeps the set unsaved if the date cannot move, so a retry can', async () => {
            seed({ workouts: [stale] })
            current.fake.failNext('workouts', 'update', { message: 'date failed' })
            expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'date failed' })
            expect(current.fake.rows('exercise_sets')).toHaveLength(0)
        })

        it('surfaces a failed emptiness read rather than guessing', async () => {
            seed({ workouts: [stale] })
            current.fake.failNext('exercise_sets', 'select', { message: 'read failed' })
            expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'read failed' })
            expect(current.fake.rows('workouts')[0].scheduled_date).toBe('2026-10-30')
        })

        it('rejects a malformed date without writing', async () => {
            seed({ workouts: [stale] })
            expect((await addBlankSet({ ...setInput, localDate: 'today' })).success).toBe(false)
            expect(current.fake.rows('exercise_sets')).toHaveLength(0)
        })
    })

    it('numbers sets per movement', async () => {
        await addBlankSet(setInput)
        await addBlankSet({ ...setInput, clientSetId: 'set-2' })
        await addBlankSet({ ...setInput, clientSetId: 'set-3', exerciseName: 'Row' })
        expect(current.fake.rows('exercise_sets').map(s => s.set_number)).toEqual([1, 2, 1])
    })

    it('marks a heaviest-ever weight as a PR and a repeat as not', async () => {
        await addBlankSet(setInput)
        await addBlankSet({ ...setInput, clientSetId: 'set-2' })
        expect(current.fake.rows('exercise_sets').map(s => s.is_pr)).toEqual([true, false])
    })

    it('never marks a bodyweight set as a PR', async () => {
        await addBlankSet({ ...setInput, exerciseName: 'Pull-up', actualWeightKg: null })
        expect(current.fake.rows('exercise_sets')[0].is_pr).toBe(false)
    })

    it('joins existing history whatever the casing, and inherits its muscle group', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [
                loggedSet({ id: 'old', workout_id: 'other', exercise_name: 'Bench Press', muscle_group: 'chest' }),
            ],
        })
        await addBlankSet({ ...setInput, exerciseName: '  bench   press ' })
        expect(current.fake.rows('exercise_sets')[1]).toMatchObject({
            exercise_name: 'Bench Press', muscle_group: 'chest',
        })
    })

    it('treats LIKE wildcards in a name literally', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [loggedSet({ id: 'old', workout_id: 'other', exercise_name: 'Bench Press' })],
        })
        await addBlankSet({ ...setInput, exerciseName: 'Bench%' })
        expect(current.fake.rows('exercise_sets')[1].exercise_name).toBe('Bench%')
    })

    it('leaves muscle group null for a new movement', async () => {
        await addBlankSet({ ...setInput, exerciseName: 'Sled Drag' })
        expect(current.fake.rows('exercise_sets')[0].muscle_group).toBeNull()
    })

    it('is idempotent: a retry after a lost response neither duplicates nor fails', async () => {
        const first = await addBlankSet(setInput)
        const retry = await addBlankSet(setInput)
        expect(retry).toEqual(first)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('returns the failure so the client can keep the set and offer retry', async () => {
        current.fake.failNext('exercise_sets', 'insert', { message: 'network' })
        expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'network' })
    })

    it('still saves the set when the PR read fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        current.fake.failNext('exercise_sets', 'select')
        await addBlankSet(setInput)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it.each([
        ['zero reps', { actualReps: 0 }],
        ['fractional reps', { actualReps: 2.5 }],
        ['negative weight', { actualWeightKg: -5 }],
        ['an empty movement', { exerciseName: '   ' }],
    ])('rejects %s without writing', async (_label, over) => {
        const res = await addBlankSet({ ...setInput, ...over })
        expect(res.success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('refuses to add to a programmed workout', async () => {
        seed({ workouts: [{ ...openWorkout, source: 'programmed', microcycle_id: 'm1' }] })
        expect((await addBlankSet(setInput)).success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('refuses to add to a finished session', async () => {
        seed({ workouts: [{ ...openWorkout, is_completed: true }] })
        expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'This session has already ended' })
    })
})

describe('deleteBlankSet', () => {
    it('deletes the mistaken set', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        expect((await deleteBlankSet('b1', 's1')).success).toBe(true)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('leaves sets of a finished session alone', async () => {
        seed({ workouts: [{ ...openWorkout, is_completed: true }], exercise_sets: [loggedSet()] })
        expect((await deleteBlankSet('b1', 's1')).success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('surfaces a failed delete', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        current.fake.failNext('exercise_sets', 'delete', { message: 'nope' })
        expect(await deleteBlankSet('b1', 's1')).toEqual({ success: false, error: 'nope' })
    })
})

describe('endBlankSession', () => {
    const withSets = (maxes = {}) => seed({
        workouts: [openWorkout],
        exercise_sets: [loggedSet({ actual_weight_kg: 120, actual_reps: 3 })],
        profiles: [{ id: 'u1', training_maxes: maxes }],
        session_inventory: [{ id: 'inv1', user_id: 'u1', status: 'pending' }],
        block_pointer: [{ id: 'p1', user_id: 'u1', next_training_day: 2 }],
    })

    it('saves completion', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [loggedSet({ logged_at: '2026-11-02T18:00:00.000Z' }), loggedSet({ id: 's2' })],
        })
        expect((await endBlankSession('b1')).success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            is_completed: true,
            completed_date: '2026-11-02',
            completed_at: '2026-11-02T18:40:00.000Z',
            actual_duration_minutes: 40,
        })
    })

    it('NO TRAINING MAX WRITE: a heavy set changes nothing', async () => {
        withSets({ back_squat: { trainingMaxKg: 100 } })
        expect(await endBlankSession('b1')).toEqual({ success: true, data: null })
        expect(setTrainingMax).not.toHaveBeenCalled()
        expect(recalibrateFromTopSet).not.toHaveBeenCalled()
        expect(current.fake.wrote('profiles')).toBe(false)
        expect(current.fake.wrote('athlete_capabilities')).toBe(false)
        expect(current.fake.rows('profiles')[0].training_maxes).toEqual({ back_squat: { trainingMaxKg: 100 } })
    })

    it('BLOCK UNTOUCHED: no pointer advance, inventory or intervention writes', async () => {
        withSets()
        await endBlankSession('b1')
        expect(advanceBlockPointer).not.toHaveBeenCalled()
        expect(current.fake.wrote('session_inventory')).toBe(false)
        expect(current.fake.wrote('block_pointer')).toBe(false)
        expect(current.fake.wrote('ai_coach_interventions')).toBe(false)
        expect(current.fake.rows('session_inventory')[0].status).toBe('pending')
    })

    it('measures first set to last, however long the session sat open before them', async () => {
        seed({
            workouts: [{ ...openWorkout, created_at: '2026-10-30T07:00:00.000Z' }],
            exercise_sets: [
                loggedSet({ id: 's1', logged_at: '2026-11-02T18:05:00.000Z' }),
                loggedSet({ id: 's2', logged_at: '2026-11-02T18:40:00.000Z' }),
            ],
        })
        await endBlankSession('b1')
        expect(current.fake.rows('workouts')[0].actual_duration_minutes).toBe(35)
    })

    it('uses the last logged set, so a session left open overnight stays sane', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [loggedSet({ logged_at: '2026-11-02T18:00:00.000Z' }), loggedSet({ id: 's2' })],
        })
        vi.useFakeTimers({ now: new Date('2026-11-03T09:00:00.000Z') })
        await endBlankSession('b1')
        vi.useRealTimers()
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            actual_duration_minutes: 40, completed_date: '2026-11-02',
        })
    })

    it('refuses to end a session with no sets and leaves it open', async () => {
        seed({ workouts: [openWorkout] })
        const res = await endBlankSession('b1')
        expect(res).toEqual({ success: false, error: 'No sets logged. Add a set, or discard this session.' })
        expect(current.fake.rows('workouts')[0].is_completed).toBe(false)
    })

    it('a double tap succeeds without rewriting the saved session', async () => {
        withSets()
        await endBlankSession('b1')
        const writes = current.fake.writes.length
        expect((await endBlankSession('b1')).success).toBe(true)
        expect(current.fake.writes.length).toBe(writes)
    })

    it('surfaces a failed completion write', async () => {
        withSets()
        current.fake.failNext('workouts', 'update', { message: 'write failed' })
        expect(await endBlankSession('b1')).toEqual({ success: false, error: 'write failed' })
    })

    it('refuses a programmed workout', async () => {
        seed({ workouts: [{ ...openWorkout, source: 'programmed', microcycle_id: 'm1' }] })
        expect((await endBlankSession('b1')).success).toBe(false)
    })
})

describe('discardBlankSession', () => {
    it('deletes the workout and its sets', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        expect((await discardBlankSession('b1')).success).toBe(true)
        expect(current.fake.rows('workouts')).toHaveLength(0)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('revalidates nothing: a revalidate would re-render the deleted workout in the response', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        await discardBlankSession('b1')
        expect(revalidatePath).not.toHaveBeenCalled()
    })

    it.each([
        ['a finished session', { is_completed: true }],
        ['a programmed workout', { source: 'programmed', microcycle_id: 'm1' }],
    ])('refuses %s', async (_label, over) => {
        seed({ workouts: [{ ...openWorkout, ...over }], exercise_sets: [loggedSet()] })
        expect((await discardBlankSession('b1')).success).toBe(false)
        expect(current.fake.rows('workouts')).toHaveLength(1)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('stops if the set delete fails, leaving the session resumable', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        current.fake.failNext('exercise_sets', 'delete', { message: 'nope' })
        expect(await discardBlankSession('b1')).toEqual({ success: false, error: 'nope' })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })
})

describe('getCurrentMaxes', () => {
    it('reads the athlete maxes', async () => {
        seed({ profiles: [{ id: 'u1', training_maxes: { back_squat: { trainingMaxKg: 100 } } }] })
        expect(await getCurrentMaxes()).toEqual({ success: true, data: { back_squat: { trainingMaxKg: 100 } } })
    })

    it('reports a failed read, so the page can skip the prompt rather than break', async () => {
        current.fake.failNext('profiles', 'select', { message: 'read failed' })
        expect(await getCurrentMaxes()).toEqual({ success: false, error: 'read failed' })
    })

    it('refuses an unauthenticated caller', async () => {
        seed({}, null)
        expect(await getCurrentMaxes()).toEqual({ success: false, error: 'Not authenticated' })
    })
})

describe('acceptMaxChange', () => {
    it('calls setTrainingMax once with the accepted value', async () => {
        setTrainingMax.mockResolvedValue({ trainingMaxKg: 119, updatedAt: 'now', source: 'intervention_response' })
        expect((await acceptMaxChange('Back Squat', 119)).success).toBe(true)
        expect(setTrainingMax).toHaveBeenCalledExactlyOnceWith({
            exercise: 'Back Squat', trainingMaxKg: 119, source: 'intervention_response',
        })
    })

    it('reports a lift that carries no max', async () => {
        setTrainingMax.mockResolvedValue(null)
        expect((await acceptMaxChange('Curl', 20)).success).toBe(false)
    })

    it('turns a thrown write into a visible failure', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setTrainingMax.mockRejectedValue(new Error('db'))
        expect(await acceptMaxChange('Back Squat', 119)).toEqual({ success: false, error: 'Could not update the training max' })
    })

    it('rejects a nonsense value without writing', async () => {
        expect((await acceptMaxChange('Back Squat', 0)).success).toBe(false)
        expect(setTrainingMax).not.toHaveBeenCalled()
    })
})
