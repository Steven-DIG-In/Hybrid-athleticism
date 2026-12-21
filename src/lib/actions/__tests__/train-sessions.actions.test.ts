/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath } from 'next/cache'
import { createFakeSupabase, type FakeRpcApi, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { getProgram } from '@/lib/train/catalogue'
import { guidanceOf, type ProgramDefinition, type ProgramState } from '@/lib/train/format'
import { advance, prescribe, start } from '@/lib/train/runner'
import { applyTimeOff } from '@/lib/train/time-off'
import { sessionLines } from '@/lib/garmin/text'
import { sameJson } from '../train-sessions.helpers'
import type { ActionResult } from '@/lib/types/training.types'

const { current } = vi.hoisted(() => ({ current: { client: null as unknown } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const { loadingOverride } = vi.hoisted(() => ({ loadingOverride: { value: null as unknown } }))
vi.mock('../train-programs.helpers', async importOriginal => {
    const actual = await importOriginal<typeof import('../train-programs.helpers')>()
    return { ...actual, loadingFrom: (s: Parameters<typeof actual.loadingFrom>[0]) => (loadingOverride.value as any) ?? actual.loadingFrom(s) }
})
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.client) }))

import {
    clearTrainSet,
    correctTrainSession,
    discardTrainSession,
    finishTrainSession,
    getEnrolmentPage,
    getTrainHome,
    getTrainSession,
    moveTrainSession,
    saveTrainSet,
    startTrainSession,
} from '../train-sessions.actions'
import { saveTrainFeeling } from '../train-feelings-save.helpers'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const MON = '2026-12-14'
const TUE = '2026-12-15'
const WED = '2026-12-16'
const FRI = '2026-12-18'
const loading = { step: 2.5, min: 20 }
const bests = { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }
const madcowState = () => start(madcow, { bests, rowed: [] })
const peteState = () => start(pete, { bests: {}, rowed: [{ meters: 10000, seconds: 2400 }] })

const enrolment = (over: Record<string, unknown> = {}) => ({
    id: 'e1', user_id: 'u1', program_key: 'madcow-5x5', program_version: 1, domain: 'strength',
    status: 'active', inputs: {}, state: madcowState(), revision: 3,
    started_on: '2026-12-01', ended_at: null, created_at: '2026-12-01T08:00:00Z', ...over,
})
const rowing = (over: Record<string, unknown> = {}) =>
    enrolment({ id: 'e2', program_key: 'pete-plan', domain: 'rower', state: peteState(), ...over })
const concept2 = getProgram('concept2-2k-12-week') as ProgramDefinition
const concept2State = (over: Partial<ProgramState> = {}): ProgramState => ({
    ...start(concept2, { bests: {}, rowed: [] }), ...over,
})
/** The last session of Concept2 is the second test, at index 35. */
const lastOfConcept2 = () => rowing({
    id: 'e3', program_key: 'concept2-2k-12-week', state: concept2State({ cursor: 35, lastSessionOn: '2026-12-10' }),
})
const settings = { user_id: 'u1', days_per_week: 4, levels: {}, weight_step_kg: 2.5 }

/** Mimics train_start_session in migration 029: same checks, same writes. */
const trainStart = (args: any, api: FakeRpcApi) => {
    const e = api.rows('program_enrolments').find(r => r.id === args.p_enrolment_id && r.user_id === api.userId)
    if (!e) throw new Error('enrolment not found')
    if (e.status !== 'active') throw new Error('enrolment not active')
    if (e.revision !== args.p_expected_revision) throw new Error('enrolment changed')
    if (api.rows('workouts').some(w => w.user_id === api.userId && w.source === 'train' && !w.is_completed)) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
    }
    e.revision += 1
    const id = `w-${api.rows('workouts').length + 1}`
    api.rows('workouts').push({
        id, user_id: api.userId, source: 'train', name: args.p_workout.name, modality: args.p_workout.modality,
        scheduled_date: args.p_workout.scheduled_date, is_allocated: true, is_completed: false,
        microcycle_id: null, session_inventory_id: null, completed_at: null, completed_date: null,
        actual_duration_minutes: null,
    })
    args.p_sets.forEach((s: any, i: number) => api.rows('exercise_sets').push({
        id: `${id}-s${i + 1}`, workout_id: id, user_id: api.userId, ...s,
        actual_reps: null, actual_weight_kg: null, logged_at: null, is_pr: false,
    }))
    api.rows('program_sessions').push({
        id: `ps-${id}`, user_id: api.userId, enrolment_id: e.id, workout_id: id, ...args.p_session,
        state_after: null, outcome: null, reasons: null, finished_at: null, created_at: new Date().toISOString(),
    })
    return id
}

/** Mimics train_save_result in migrations 029 and 033: same checks, same writes. */
const trainSave = (args: any, api: FakeRpcApi) => {
    const mine = (table: string) => api.rows(table).filter(r => r.user_id === api.userId)
    const s = mine('program_sessions').find(r => r.workout_id === args.p_workout_id)
    if (!s) throw new Error('session not found')
    const e = mine('program_enrolments').find(r => r.id === s.enrolment_id)
    if (!e) throw new Error('enrolment not found')
    const w = mine('workouts').find(r => r.id === args.p_workout_id && r.source === 'train')
    if (!w) throw new Error('session not found')
    if (args.p_mode === 'finish') {
        if (s.finished_at) return null
        if (!args.p_completion?.completed_at || !args.p_completion?.completed_date) throw new Error('completion missing')
    } else {
        if (e.status === 'finished') {
            if (s.state_after?.finished !== true) throw new Error('enrolment not active')
            if (args.p_state_after?.finished !== true) throw new Error('program stays finished')
        } else if (e.status !== 'active') throw new Error('enrolment not active')
        if (!w.is_completed || !s.finished_at) throw new Error('session not correctable')
        const siblings = mine('program_sessions').filter(r => r.enrolment_id === e.id)
        if (siblings.some(r => !r.finished_at)) throw new Error('session still open')
        if (siblings.some(r => r.finished_at > s.finished_at)) throw new Error('session not correctable')
        if (!sameJson(e.state, s.state_after)) throw new Error('session not correctable')
    }
    for (const given of args.p_sets ?? []) {
        const set = mine('exercise_sets').find(r => r.id === given.id && r.workout_id === w.id)
        if (!set) throw new Error('set not found')
        Object.assign(set, {
            actual_reps: given.reps, actual_weight_kg: given.weight_kg,
            logged_at: set.logged_at ?? new Date().toISOString(),
        })
    }
    if (args.p_cardio) {
        const log = mine('cardio_logs').find(r => r.workout_id === w.id)
        if (log) Object.assign(log, args.p_cardio, { device_source: 'train' })
        else api.rows('cardio_logs').push({ id: `c-${w.id}`, workout_id: w.id, user_id: api.userId, ...args.p_cardio, device_source: 'train' })
    }
    if (args.p_mode === 'finish') {
        Object.assign(w, {
            is_completed: true, completed_at: args.p_completion.completed_at,
            completed_date: args.p_completion.completed_date,
            actual_duration_minutes:
                args.p_completion.duration_minutes === null ? null : Math.round(args.p_completion.duration_minutes),
        })
    } else if (args.p_cardio) {
        w.actual_duration_minutes = Math.round(args.p_cardio.duration_minutes)
    }
    Object.assign(s, {
        outcome: args.p_outcome, state_after: args.p_state_after, reasons: args.p_reasons,
        finished_at: s.finished_at ?? new Date().toISOString(),
    })
    e.state = args.p_state_after
    e.revision += 1
    if (e.status === 'active' && args.p_state_after?.finished === true) Object.assign(e, { status: 'finished', ended_at: new Date().toISOString() })
    return null
}

let fake: FakeSupabase
type Options = {
    userId?: string | null
    onFrom?: (table: string) => void
    start?: (args: any, api: FakeRpcApi) => unknown
    save?: (args: any, api: FakeRpcApi) => unknown
}
function setup(tables: Record<string, any[]> = {}, o: Options = {}) {
    fake = createFakeSupabase({
        userId: o.userId === undefined ? 'u1' : o.userId,
        tables: { train_settings: [settings], program_enrolments: [enrolment(), rowing()], ...structuredClone(tables) },
        rpcs: { train_start_session: (o.start ?? trainStart) as never, train_save_result: (o.save ?? trainSave) as never },
    })
    current.client = o.onFrom
        ? { ...fake.client, from: (t: string) => { o.onFrom!(t); return fake.client.from(t) } }
        : fake.client
    return fake
}
const clock = (iso: string) => vi.setSystemTime(new Date(iso))
const find = (table: string, id: string): any => fake.rows(table).find(r => r.id === id)
const session = (workoutId: string): any => fake.rows('program_sessions').find(r => r.workout_id === workoutId)
const calls = (name: string) => fake.rpcCalls.filter(c => c.name === name)
function ok<T>(r: ActionResult<T>): T {
    if (!r.success) throw new Error(`expected success, got: ${r.error}`)
    return r.data
}
const error = (message: string) => ({ success: false, error: message })
const setId = (workoutId: string, name: string, number: number): string =>
    fake.rows('exercise_sets').find(s => s.workout_id === workoutId && s.exercise_name === name && s.set_number === number)!.id

const begin = async (over: Record<string, unknown> = {}) =>
    ok(await startTrainSession({ enrolmentId: 'e1', sessionKey: 'a', variant: 'full', today: MON, ...over })).workoutId
const beginRow = (over: Record<string, unknown> = {}) => begin({ enrolmentId: 'e2', sessionKey: 'w1-speed', ...over })
const log = async (workoutId: string, name: string, number: number, reps: number, weightKg: number, today = MON) =>
    ok(await saveTrainSet({ workoutId, setId: setId(workoutId, name, number), reps, weightKg, today }))
/** A set of another, older workout. */
const before = (kg: number, exercise_name = 'Back Squat') => ({
    id: `old-${kg}`, workout_id: 'old', user_id: 'u1', exercise_name, set_number: 1,
    actual_reps: 5, actual_weight_kg: kg, logged_at: '2026-11-01T10:00:00.000Z', is_pr: true,
})
const rowLog = (over: Record<string, unknown> = {}) =>
    ({ kind: 'row', avgPace: 118, finished: true, minutes: 41, meters: null, avgHr: null, rpe: null, ...over }) as any

/** A finished day A: squat made, bench missed, row not done. */
async function finishedA() {
    const id = await begin()
    await log(id, 'Back Squat', 5, 5, 92.5)
    await log(id, 'Bench Press', 5, 3, 75)
    ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
    return id
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    clock('2026-12-14T18:00:00Z')
    vi.mocked(revalidatePath).mockClear()
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})
const refreshed = () => vi.mocked(revalidatePath).mock.calls.map(c => c[0])

describe('not signed in', () => {
    it('every action returns an error and writes nothing', async () => {
        setup({}, { userId: null })
        const results = await Promise.all([
            getTrainHome(MON),
            startTrainSession({ enrolmentId: 'e1', sessionKey: 'a', variant: 'full', today: MON }),
            getTrainSession('w-1'),
            saveTrainSet({ workoutId: 'w-1', setId: 's', reps: 5, weightKg: 100, today: MON }),
            clearTrainSet({ workoutId: 'w-1', setId: 's' }),
            finishTrainSession('w-1', { kind: 'lifting' }, MON),
            correctTrainSession('w-1', { kind: 'lifting' }, []),
            discardTrainSession('w-1'),
            getEnrolmentPage('e1'),
            moveTrainSession({ enrolmentId: 'e1', from: MON, to: TUE, today: MON }),
        ])
        for (const r of results) expect(r).toEqual(error('Not authenticated'))
        expect(fake.writes).toEqual([])
        expect(fake.rpcCalls).toEqual([])
    })
})

describe('startTrainSession', () => {
    it('makes one call, with the workout, its sets and where the program stood', async () => {
        setup()
        const id = await begin()
        expect(fake.rpcCalls).toHaveLength(1)
        const args = fake.rpcCalls[0].args
        expect(args).toMatchObject({
            p_enrolment_id: 'e1', p_expected_revision: 3,
            p_workout: { name: 'Madcow 5x5: A, medium', modality: 'LIFTING', scheduled_date: MON },
            p_session: { session_key: 'a', cycle: 1, variant: 'full', optional: false, state_before: madcowState() },
        })
        expect(args.p_session.prescription).toEqual(prescribe(madcow, madcowState(), { variant: 'full', loading }))
        expect(args.p_sets).toHaveLength(15)
        expect(args.p_sets[4]).toEqual({
            exercise_name: 'Back Squat', muscle_group: 'Quads', set_number: 5, target_reps: 5, target_weight_kg: 92.5,
        })
        expect(args.p_sets[5]).toMatchObject({ exercise_name: 'Bench Press', muscle_group: 'Chest', set_number: 1 })
        expect(find('workouts', id)).toMatchObject({ source: 'train', microcycle_id: null, session_inventory_id: null })
        expect(fake.writes).toEqual([])
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })

    it('names the short version and gives it only the first lift', async () => {
        setup()
        await begin({ variant: 'short' })
        const args = fake.rpcCalls[0].args
        expect(args.p_workout.name).toBe('Madcow 5x5: A, medium (short)')
        expect(args.p_session.variant).toBe('short')
        expect(new Set(args.p_sets.map((s: any) => s.exercise_name))).toEqual(new Set(['Back Squat']))
    })

    it('a row is CARDIO, has no sets, and starts from targets already slowed for time off', async () => {
        const state = { ...peteState(), paces: { 'w1-speed': 110 }, lastSessionOn: '2026-11-28' }
        setup({ program_enrolments: [rowing({ state })] })
        await beginRow()
        const args = fake.rpcCalls[0].args
        const slowed = applyTimeOff(pete, state, MON).state
        expect(slowed.paces['w1-speed']).toBe(112)
        expect(args.p_session.state_before).toEqual(slowed)
        expect(args.p_session.prescription.items[0]).toMatchObject({
            targetPace: 112, why: 'Hold 1:52.0, then row the last one as fast as you can. The target is slower than last time because you were away.',
        })
        expect(args.p_workout.modality).toBe('CARDIO')
        expect(args.p_sets).toEqual([])
        expect(find('program_enrolments', 'e2').state).toEqual(state)
    })

    it('uses the saved weight step', async () => {
        setup({ train_settings: [{ ...settings, weight_step_kg: 5 }] })
        await begin()
        expect(fake.rpcCalls[0].args.p_session.prescription.loading).toEqual({ step: 5, min: 20 })
    })

    it('takes only the next core session or an optional one', async () => {
        setup()
        const refused = error('That session is not next in this program.')
        for (const sessionKey of ['b', 'c', 'nope', '']) {
            expect(await startTrainSession({ enrolmentId: 'e1', sessionKey, variant: 'full', today: MON })).toEqual(refused)
        }
        expect(await startTrainSession({ enrolmentId: 'e2', sessionKey: 'w1-endurance', variant: 'full', today: MON })).toEqual(refused)
        expect(fake.rpcCalls).toEqual([])
        await beginRow({ sessionKey: 'steady' })
        expect(fake.rpcCalls[0].args.p_session).toMatchObject({ session_key: 'steady', optional: true })
    })

    it('refuses a bad date or version', async () => {
        setup()
        expect(await startTrainSession({ enrolmentId: 'e1', sessionKey: 'a', variant: 'full', today: '2026-02-30' })).toEqual(error('Invalid date'))
        expect(await startTrainSession({ enrolmentId: 'e1', sessionKey: 'a', variant: 'half' as never, today: MON }))
            .toEqual(error('Choose the full or the short session.'))
        expect(fake.rpcCalls).toEqual([])
    })

    it('refuses a program that is not active, not there, or someone else\'s', async () => {
        setup({ program_enrolments: [enrolment({ status: 'paused' }), enrolment({ id: 'other', user_id: 'u2' })] })
        const go = (enrolmentId: string) => startTrainSession({ enrolmentId, sessionKey: 'a', variant: 'full', today: MON })
        expect(await go('e1')).toEqual(error('That program is not active.'))
        expect(await go('gone')).toEqual(error('That program was not found.'))
        expect(await go('other')).toEqual(error('That program was not found.'))
        expect(fake.rpcCalls).toEqual([])
    })

    it('returns the session already open, whichever program it belongs to, with no new call', async () => {
        setup()
        const id = await begin()
        expect(await begin()).toBe(id)
        expect(await beginRow()).toBe(id)
        expect(calls('train_start_session')).toHaveLength(1)
    })

    it('returns the open session even when the program cannot be read', async () => {
        setup()
        const id = await begin()
        fake.failNext('program_enrolments', 'select')
        expect(await begin()).toBe(id)
    })

    it('is not stopped by someone else\'s open session, a finished one or a blank one', async () => {
        const w = { user_id: 'u1', source: 'train', is_completed: false, name: 'x', scheduled_date: MON }
        setup({ workouts: [{ ...w, id: 'x1', user_id: 'u2' }, { ...w, id: 'x2', is_completed: true }, { ...w, id: 'x3', source: 'blank' }] })
        expect(await begin()).toBe('w-4')
    })

    it.each([
        ['enrolment changed', undefined],
        ['duplicate key value violates unique constraint', '23505'],
    ])('a start that lost the race (%s) returns the one that won', async (message, code) => {
        // The winner commits after our first look and before our call. A raise undoes only our own writes.
        const raced = setup({}, { start: () => { throw Object.assign(new Error(message), code ? { code } : {}) } })
        const rpc = raced.client.rpc
        current.client = {
            ...raced.client,
            rpc: (name: string, args: any) => {
                raced.rows('workouts').push({ id: 'winner', user_id: 'u1', source: 'train', is_completed: false })
                return rpc(name, args)
            },
        }
        expect(await begin()).toBe('winner')
    })

    it('says what went wrong when no session turns out to be open', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({}, { start: () => { throw new Error('enrolment changed') } })
        const go = () => startTrainSession({ enrolmentId: 'e1', sessionKey: 'a', variant: 'full', today: MON })
        expect(await go()).toEqual(error('Your program changed on another screen. Reload and try again.'))
        setup({}, { start: () => { throw Object.assign(new Error('duplicate key'), { code: '23505' }) } })
        expect(await go()).toEqual(error('Could not save. Try again.'))
        expect(refreshed()).toEqual([])
    })
})

describe('saveTrainSet', () => {
    it('saves reps, weight, the time and whether it is a best', async () => {
        setup()
        const id = await begin()
        clock('2026-12-14T18:10:00Z')
        expect(await log(id, 'Back Squat', 1, 5, 45)).toEqual({ isPr: true })
        expect(find('exercise_sets', setId(id, 'Back Squat', 1))).toMatchObject({
            actual_reps: 5, actual_weight_kg: 45, is_pr: true, logged_at: '2026-12-14T18:10:00.000Z', target_weight_kg: 45,
        })
        for (const w of fake.writes.filter(x => x.table === 'exercise_sets')) {
            expect(Object.keys(w.payload as object).sort()).toEqual(['actual_reps', 'actual_weight_kg', 'is_pr', 'logged_at'])
        }
    })

    it('saving again overwrites reps and weight, keeps the first time and never competes with itself', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 1, 5, 45)
        clock('2026-12-14T18:30:00Z')
        expect(await log(id, 'Back Squat', 1, 4, 45)).toMatchObject({ isPr: true })
        expect(find('exercise_sets', setId(id, 'Back Squat', 1))).toMatchObject({
            actual_reps: 4, is_pr: true, logged_at: '2026-12-14T18:00:00.000Z',
        })
    })

    it('0 reps is saved, is never a best, and does not stand in the way of one', async () => {
        setup()
        const id = await begin()
        expect(await log(id, 'Back Squat', 5, 0, 92.5)).toEqual({ isPr: false })
        expect(find('exercise_sets', setId(id, 'Back Squat', 5))).toMatchObject({ actual_reps: 0, is_pr: false })
        expect(await log(id, 'Back Squat', 4, 5, 92.5)).toEqual({ isPr: true })
    })

    it('a best keeps its badge when saved again after an equal, later set', async () => {
        setup()
        const id = await begin()
        expect(await log(id, 'Back Squat', 4, 5, 92.5)).toEqual({ isPr: true })
        clock('2026-12-14T18:10:00Z')
        expect(await log(id, 'Back Squat', 5, 5, 92.5)).toEqual({ isPr: false })
        clock('2026-12-14T18:20:00Z')
        expect(await log(id, 'Back Squat', 4, 6, 92.5)).toMatchObject({ isPr: true })
        expect(await log(id, 'Back Squat', 5, 6, 92.5)).toMatchObject({ isPr: false })
    })

    it('a typo fixed gives the badge to the set that earned it', async () => {
        setup({ exercise_sets: [before(90)] })
        const id = await begin()
        const [third, fourth] = [3, 4].map(n => setId(id, 'Back Squat', n))
        expect(await log(id, 'Back Squat', 3, 5, 150)).toEqual({ isPr: true }) // he meant 80
        clock('2026-12-14T18:10:00Z')
        expect(await log(id, 'Back Squat', 4, 5, 95)).toEqual({ isPr: false })
        clock('2026-12-14T18:20:00Z')
        expect(await log(id, 'Back Squat', 3, 5, 80)).toEqual({ isPr: false, badges: { [third]: false, [fourth]: true } })
        expect([third, fourth].map(i => find('exercise_sets', i).is_pr)).toEqual([false, true])
    })

    it('a set made heavier takes the badge from an equal one after it, and from no other lift', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 3, 5, 80)
        await log(id, 'Back Squat', 4, 5, 90)
        await log(id, 'Bench Press', 1, 5, 40)
        await log(id, 'Back Squat', 3, 5, 90)
        const badge = (name: string, n: number) => find('exercise_sets', setId(id, name, n)).is_pr
        expect([badge('Back Squat', 3), badge('Back Squat', 4), badge('Bench Press', 1)]).toEqual([true, false, true])
    })

    it('a set judged again is compared only with what had been lifted elsewhere by then', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 3, 5, 80)
        clock('2026-12-15T18:00:00Z')
        fake.rows('exercise_sets').push({ ...before(100), logged_at: '2026-12-15T10:00:00Z' })
        expect(await log(id, 'Back Squat', 3, 6, 80)).toMatchObject({ isPr: true })
        expect(await log(id, 'Back Squat', 4, 5, 95)).toEqual({ isPr: false })
    })

    it('a first save reads the sets and the history once each, and writes one set', async () => {
        const reads: string[] = []
        setup({}, { onFrom: table => reads.push(table) })
        const id = await begin()
        await log(id, 'Back Squat', 1, 5, 45)
        reads.length = 0
        fake.writes.length = 0
        await log(id, 'Back Squat', 2, 5, 57.5)
        expect(reads).toEqual(['workouts', 'exercise_sets', 'exercise_sets', 'exercise_sets']) // the last is the save
        expect(fake.writes).toHaveLength(1)
    })

    it('knows a lift by its other names in the history', async () => {
        setup({ exercise_sets: [before(100, 'Bent-Over Barbell Row')] })
        const id = await begin()
        expect(await log(id, 'Barbell Row', 1, 5, 60)).toEqual({ isPr: false })
        expect(await log(id, 'Barbell Row', 1, 5, 62.5)).toMatchObject({ isPr: false })
        expect(await log(id, 'Barbell Row', 2, 5, 102.5)).toEqual({ isPr: true })
    })

    it('only the first logged set moves the day', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 1, 5, 45, TUE)
        expect(find('workouts', id).scheduled_date).toBe(TUE)
        await log(id, 'Back Squat', 2, 5, 57.5, '2026-12-16')
        await log(id, 'Back Squat', 1, 5, 47.5, '2026-12-16')
        expect(find('workouts', id).scheduled_date).toBe(TUE)
    })

    it('refuses bad numbers and dates before touching anything', async () => {
        setup()
        const id = await begin()
        const base = { workoutId: id, setId: setId(id, 'Back Squat', 1), reps: 5, weightKg: 45, today: MON }
        expect(await saveTrainSet({ ...base, reps: 101 })).toEqual(error('Reps must be a whole number from 0 to 100.'))
        expect(await saveTrainSet({ ...base, weightKg: 501 })).toEqual(error('Weight must be between 0 and 500 kg.'))
        expect(await saveTrainSet({ ...base, today: '14/12/2026' })).toEqual(error('Invalid date'))
        expect(fake.writes).toEqual([])
    })

    it('refuses a set of another workout or user, and any workout that is not an open Train session of yours', async () => {
        setup()
        const id = await begin()
        const other = { exercise_name: 'Back Squat', set_number: 1, logged_at: null }
        fake.rows('exercise_sets').push(
            { ...other, id: 'elsewhere', workout_id: 'blank', user_id: 'u1' },
            { ...other, id: 'theirs', workout_id: id, user_id: 'u2' },
        )
        fake.rows('workouts').push(
            { id: 'blank', user_id: 'u1', source: 'blank', is_completed: false },
            { id: 'not-mine', user_id: 'u2', source: 'train', is_completed: false },
        )
        const save = (workoutId: string, set: string) => saveTrainSet({ workoutId, setId: set, reps: 5, weightKg: 45, today: TUE })
        for (const set of ['elsewhere', 'theirs', 'gone']) {
            expect(await save(id, set)).toEqual(error('That set is not part of this session.'))
        }
        for (const w of ['blank', 'not-mine', 'gone']) {
            expect(await save(w, 'elsewhere')).toEqual(error('That session was not found.'))
        }
        expect(fake.writes).toEqual([])
    })

    it('refuses a finished session', async () => {
        setup()
        const id = await finishedA()
        fake.writes.length = 0
        expect(await saveTrainSet({ workoutId: id, setId: setId(id, 'Back Squat', 1), reps: 5, weightKg: 45, today: MON }))
            .toEqual(error('This session is already finished.'))
        expect(fake.writes).toEqual([])
    })

    it('a failed history read leaves the badge as it was, and the set is still saved', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        let reads = -1 // counts only once armed below
        let failing = 0
        setup({}, {
            onFrom: table => {
                if (table === 'exercise_sets' && reads >= 0 && ++reads === failing) fake.failNext('exercise_sets', 'select')
            },
        })
        const id = await begin()
        expect(await log(id, 'Back Squat', 4, 5, 80)).toEqual({ isPr: true })
        // Saved again: the session's sets, the save, the exercise's sets, the history.
        for (const [nth, reps] of [[3, 6], [4, 7]]) {
            ;[reads, failing] = [0, nth]
            expect(await log(id, 'Back Squat', 4, reps, 80)).toMatchObject({ isPr: true })
            expect(find('exercise_sets', setId(id, 'Back Squat', 4))).toMatchObject({ actual_reps: reps, is_pr: true })
        }
        // A first save: the session's sets, the history.
        ;[reads, failing] = [0, 2]
        expect(await log(id, 'Back Squat', 5, 5, 92.5)).toEqual({ isPr: false })
        expect(find('exercise_sets', setId(id, 'Back Squat', 5))).toMatchObject({ actual_reps: 5, is_pr: false })
        expect(logged).toHaveBeenCalledTimes(3)
    })

    it('does not say a set was saved when the write failed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await begin()
        fake.failNext('exercise_sets', 'update')
        expect(await saveTrainSet({ workoutId: id, setId: setId(id, 'Back Squat', 1), reps: 5, weightKg: 45, today: MON }))
            .toEqual(error('Could not save. Try again.'))
    })
})

describe('clearTrainSet', () => {
    const unlogged = { actual_reps: null, actual_weight_kg: null, logged_at: null, is_pr: false }
    const clear = (workoutId: string, name: string, number: number) =>
        clearTrainSet({ workoutId, setId: setId(workoutId, name, number) })

    it('takes a set back to planned, with its targets, and clearing twice succeeds', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        for (let i = 0; i < 2; i++) {
            expect((await clear(id, 'Back Squat', 5)).success).toBe(true)
            expect(find('exercise_sets', setId(id, 'Back Squat', 5))).toMatchObject({
                ...unlogged, target_reps: 5, target_weight_kg: 92.5,
            })
        }
        for (const w of fake.writes.filter(x => x.table === 'exercise_sets')) {
            expect(Object.keys(w.payload as object).sort()).toEqual(['actual_reps', 'actual_weight_kg', 'is_pr', 'logged_at'])
        }
    })

    it('judges the other sets of the exercise again', async () => {
        setup({ exercise_sets: [before(90)] })
        const id = await begin()
        await log(id, 'Back Squat', 3, 5, 150)
        await log(id, 'Back Squat', 4, 5, 95)
        const fourth = setId(id, 'Back Squat', 4)
        expect(find('exercise_sets', fourth).is_pr).toBe(false)
        expect(await clear(id, 'Back Squat', 3)).toEqual({ success: true, data: { badges: { [fourth]: true } } })
        expect(find('exercise_sets', fourth).is_pr).toBe(true)
    })

    it('a cleared set counts as not done, and the only one logged leaves nothing to finish', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        ok(await clear(id, 'Back Squat', 5))
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON))
            .toEqual(error('Log at least one set, or discard this session.'))
        await log(id, 'Bench Press', 1, 5, 37.5)
        const { reasons } = ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
        expect(reasons[0]).toBe('Back Squat: top set not done. The target stays at 92.5 kg.')
    })

    it('a failed read while judging still clears the set', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        let reads = -1
        setup({}, {
            onFrom: table => {
                // The session's sets, the clearing, the exercise's sets.
                if (table === 'exercise_sets' && reads >= 0 && ++reads === 3) fake.failNext('exercise_sets', 'select')
            },
        })
        const id = await begin()
        await log(id, 'Back Squat', 3, 5, 80)
        await log(id, 'Back Squat', 4, 5, 75)
        reads = 0
        expect(await clear(id, 'Back Squat', 3)).toEqual({ success: true, data: { badges: {} } })
        expect(find('exercise_sets', setId(id, 'Back Squat', 3))).toMatchObject(unlogged)
        expect(logged).toHaveBeenCalled()
    })

    it('refuses what saveTrainSet refuses', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await finishedA()
        const squat = setId(id, 'Back Squat', 5)
        expect(await clearTrainSet({ workoutId: id, setId: squat })).toEqual(error('This session is already finished.'))
        expect(find('exercise_sets', squat).actual_reps).toBe(5)

        setup()
        const open = await begin()
        fake.rows('exercise_sets').push(
            { id: 'elsewhere', workout_id: 'blank', user_id: 'u1', exercise_name: 'Back Squat' },
            { id: 'theirs', workout_id: open, user_id: 'u2', exercise_name: 'Back Squat' },
        )
        fake.rows('workouts').push(
            { id: 'blank', user_id: 'u1', source: 'blank', is_completed: false },
            { id: 'not-mine', user_id: 'u2', source: 'train', is_completed: false },
        )
        for (const set of ['elsewhere', 'theirs', 'gone']) {
            expect(await clearTrainSet({ workoutId: open, setId: set })).toEqual(error('That set is not part of this session.'))
        }
        for (const w of ['blank', 'not-mine', 'gone']) {
            expect(await clearTrainSet({ workoutId: w, setId: 'elsewhere' })).toEqual(error('That session was not found.'))
        }
        expect(fake.writes).toEqual([])
        fake.failNext('exercise_sets', 'update')
        expect(await clear(open, 'Back Squat', 1)).toEqual(error('Could not save. Try again.'))
    })
})

describe('finishTrainSession: lifting', () => {
    it('needs at least one logged set', async () => {
        setup()
        const id = await begin()
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON))
            .toEqual(error('Log at least one set, or discard this session.'))
        expect(calls('train_save_result')).toEqual([])
    })

    it('saves exactly what advance makes of the state the session started from', async () => {
        setup()
        const id = await finishedA()
        const rx = prescribe(madcow, madcowState(), { variant: 'full', loading })
        const expected = advance(madcow, madcowState(), rx, {
            kind: 'lifting', tops: { squat: { reps: 5, weight: 92.5 }, bench: { reps: 3, weight: 75 }, row: null },
        }, MON)
        expect(session(id)).toMatchObject({ state_after: expected.state, reasons: expected.reasons })
        expect(find('program_enrolments', 'e1')).toMatchObject({ state: expected.state, revision: 5 })
        expect(expected.state.lifts.squat).toMatchObject({ current: 92.5, next: 95 })
        expect(expected.state.lifts.bench.misses).toBe(1)
        expect(calls('train_save_result')[0].args).toMatchObject({ p_mode: 'finish', p_sets: [], p_cardio: null })
        expect(refreshed()).toEqual(['/train', '/dashboard', '/train', '/data', '/dashboard'])
    })

    it('uses the stored prescription, not one worked out again from newer settings', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        fake.rows('train_settings')[0].weight_step_kg = 10
        const { reasons } = ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
        expect(reasons[0]).toBe('Back Squat: all 5 at 92.5 kg. Next time 95 kg.')
    })

    it('started Monday, first set Tuesday, finished Wednesday: it happened on Tuesday', async () => {
        setup()
        const id = await begin()
        clock('2026-12-15T18:00:00Z')
        await log(id, 'Back Squat', 1, 5, 45, TUE)
        clock('2026-12-15T18:52:00Z')
        await log(id, 'Back Squat', 5, 5, 92.5, TUE)
        clock('2026-12-16T08:00:00Z')
        ok(await finishTrainSession(id, { kind: 'lifting' }, '2026-12-16'))
        expect(find('workouts', id)).toMatchObject({
            is_completed: true, completed_date: TUE, completed_at: '2026-12-16T08:00:00.000Z', actual_duration_minutes: 52,
        })
        expect(find('program_enrolments', 'e1').state.lastSessionOn).toBe(TUE)
    })

    it.each([
        ['2026-12-14T22:00:00Z', 240],
        ['2026-12-14T22:00:01Z', null],
        ['2026-12-16T18:00:00Z', null],
    ])('last set at %s: the duration is %s, because over 4 hours it is unknown', async (last, minutes) => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 1, 5, 45)
        clock(last)
        await log(id, 'Back Squat', 2, 5, 57.5)
        ok(await finishTrainSession(id, { kind: 'lifting' }, last.slice(0, 10)))
        expect(find('workouts', id)).toMatchObject({ is_completed: true, completed_date: MON, actual_duration_minutes: minutes })
    })

    it('one set lasts a minute', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 1, 5, 45)
        ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
        expect(find('workouts', id).actual_duration_minutes).toBe(1)
    })

    it('a second tap or a retry gets the same reasons and changes nothing', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        const first = await finishTrainSession(id, { kind: 'lifting' }, MON)
        const after = structuredClone(find('program_enrolments', 'e1'))
        expect(await finishTrainSession(id, { kind: 'lifting' }, TUE)).toEqual(first)
        expect(find('program_enrolments', 'e1')).toEqual(after)
        expect(find('workouts', id).completed_date).toBe(MON)
    })

    it('a finish that another tab beat returns what that tab saved', async () => {
        setup({}, {
            save: (args, api) => {
                trainSave({ ...args, p_reasons: ['saved by the other tab'] }, api)
                return trainSave(args, api)
            },
        })
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON))
            .toEqual({ success: true, data: { reasons: ['saved by the other tab'] } })
    })

    it('refuses the wrong kind of log, a bad date and a session that is not yours', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        expect(await finishTrainSession(id, rowLog(), MON)).toEqual(error('That log does not match this session.'))
        expect(await finishTrainSession(id, { kind: 'lifting' }, 'today')).toEqual(error('Invalid date'))
        fake.rows('program_sessions')[0].user_id = 'u2'
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON)).toEqual(error('That session was not found.'))
        expect(calls('train_save_result')).toEqual([])
    })

    it('turns a database error into plain words, and refreshes nothing', async () => {
        setup({}, { save: () => { throw new Error('enrolment not found') } })
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        vi.mocked(revalidatePath).mockClear()
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON)).toEqual(error('That program was not found.'))
        expect(refreshed()).toEqual([])
    })
})

describe('finishTrainSession: rowing', () => {
    it('intervals: today\'s date, the minutes given, and the average as the next target', async () => {
        setup()
        const id = await beginRow()
        const { reasons } = ok(await finishTrainSession(id, rowLog({ avgPace: 118.4, avgHr: 168, rpe: 9 }), TUE))
        expect(reasons).toEqual(['Average 1:58.4. That is your target next time.'])
        expect(find('workouts', id)).toMatchObject({ completed_date: TUE, actual_duration_minutes: 41 })
        expect(fake.rows('cardio_logs')).toEqual([expect.objectContaining({
            workout_id: id, user_id: 'u1', cardio_type: 'INTERVALS', device_source: 'train', duration_minutes: 41,
            distance_km: 4, avg_pace_sec_per_km: 236.8, avg_heart_rate_bpm: 168, perceived_effort_rpe: 9,
        })])
        expect(find('program_enrolments', 'e2').state).toMatchObject({
            cursor: 1, paces: { 'w1-speed': 118.4 }, lastSessionOn: TUE,
        })
        expect(find('program_enrolments', 'e1')).toMatchObject({ state: madcowState(), revision: 3 })
    })

    it('minutes are stored as the log has them, so an unchanged correction does not move them', async () => {
        setup()
        const id = await beginRow()
        ok(await finishTrainSession(id, rowLog({ minutes: 41.496 }), MON))
        expect(fake.rows('cardio_logs')[0].duration_minutes).toBe(41.5)
        expect(find('workouts', id).actual_duration_minutes).toBe(42)
        const { cardio } = ok(await getTrainSession(id))
        ok(await correctTrainSession(id, { kind: 'row', ...cardio! }, []))
        expect(find('workouts', id).actual_duration_minutes).toBe(42)
    })

    it('already finished: a plain retry is quiet, other numbers are said to be unused', async () => {
        setup()
        const id = await beginRow()
        const first = await finishTrainSession(id, rowLog({ minutes: 41.496, rpe: 8 }), MON)
        const before = structuredClone(fake.tables)
        const retry = (over: Record<string, unknown>) => finishTrainSession(id, rowLog({ minutes: 41.496, rpe: 8, ...over }), MON)
        expect(await retry({})).toStrictEqual(first)
        expect(await retry({ minutes: 41.5 })).toStrictEqual(first) // the same once rounded as it is stored
        const { reasons } = ok(first)
        for (const over of [{ avgPace: 117 }, { minutes: 43 }, { avgHr: 160 }, { rpe: 9 }, { finished: false }, { avgPace: null }]) {
            expect(await retry(over)).toEqual({ success: true, data: { reasons, numbersIgnored: true } })
        }
        expect(fake.tables).toEqual(before)
        expect(calls('train_save_result')).toHaveLength(1)
    })

    it('refuses a lifting log', async () => {
        setup()
        const id = await beginRow()
        expect(await finishTrainSession(id, { kind: 'lifting' }, MON)).toEqual(error('That log does not match this session.'))
    })

    it('marked finished without a pace is refused; stopped early keeps the target and moves on', async () => {
        setup()
        const id = await beginRow()
        expect(await finishTrainSession(id, rowLog({ avgPace: null }), MON)).toEqual(error('Enter your average pace.'))
        ok(await finishTrainSession(id, rowLog({ avgPace: 100, finished: false }), MON))
        expect(find('program_enrolments', 'e2').state).toMatchObject({ cursor: 1, paces: {} })
    })

    it.each([
        ['steady', 'full', { avgPace: null, meters: 10000, minutes: 45 }, 'STEADY'],
        ['hard-distance', 'full', { avgPace: null, meters: 6000, minutes: 24 }, 'HARD_DISTANCE'],
        ['w1-speed', 'short', { avgPace: null, minutes: 15 }, 'EASY'],
    ])('%s (%s) does not move the queue', async (sessionKey, variant, over, type) => {
        setup()
        const id = await beginRow({ sessionKey, variant })
        ok(await finishTrainSession(id, rowLog(over), MON))
        expect(fake.rows('cardio_logs')[0].cardio_type).toBe(type)
        expect(find('program_enrolments', 'e2').state).toMatchObject({ cursor: 0, paces: {}, lastSessionOn: MON })
    })

    it('time off is charged once: the state saved is the one it started from, advanced', async () => {
        const state = { ...peteState(), paces: { 'w1-speed': 110, 'w1-endurance': 115 }, lastSessionOn: '2026-11-28' }
        setup({ program_enrolments: [rowing({ state })] })
        const id = await beginRow()
        ok(await finishTrainSession(id, rowLog({ avgPace: 111 }), MON))
        expect(find('program_enrolments', 'e2').state.paces).toEqual({ 'w1-speed': 111, 'w1-endurance': 117 })
    })
})

describe('getTrainSession', () => {
    it('opens an open session with its sets in the order of the plan', async () => {
        setup()
        const id = await begin()
        fake.rows('exercise_sets').reverse()
        const data = ok(await getTrainSession(id))
        expect(data).toMatchObject({
            programName: 'Madcow 5x5', enrolmentId: 'e1', finished: false, correctable: false, reasons: [],
        })
        expect(data.rx).toEqual(session(id).prescription)
        expect(data.workout.id).toBe(id)
        expect(data.workout.exercise_sets.map(s => `${s.exercise_name} ${s.set_number}`)).toEqual(
            ['Back Squat', 'Bench Press', 'Barbell Row'].flatMap(n => [1, 2, 3, 4, 5].map(i => `${n} ${i}`)),
        )
        expect(data.guidance).toEqual(guidanceOf(getProgram('madcow-5x5', 1)!))
        expect(data.guidance!.beforeAndAfter[0]).toEqual({ text: 'The first three sets of each lift are like warm-ups.', from: 'source' })
    })

    it('gives a session the guidance of its own program version', async () => {
        setup()
        const id = await beginRow()
        const data = ok(await getTrainSession(id))
        expect(data.guidance).toEqual(guidanceOf(getProgram('pete-plan', find('program_enrolments', 'e2').program_version)!))
    })

    describe('Garmin', () => {
        const activity = { user_id: 'u1', garmin_id: 1, duration_s: 3000, avg_hr: 120, max_hr: 150, calories: 400,
            training_load: null, aerobic_effect: null, anaerobic_effect: null, active_sets: null }

        it('a finished session carries the lines of its matched activity', async () => {
            setup()
            const id = await finishedA()
            fake.rows('garmin_activities').push({ ...activity, workout_id: id })
            expect(ok(await getTrainSession(id)).garmin).toEqual(sessionLines(activity))
        })

        it('is null without a matched activity', async () => {
            setup()
            const id = await finishedA()
            fake.rows('garmin_activities').push({ ...activity, workout_id: 'other' })
            expect(ok(await getTrainSession(id)).garmin).toBeNull()
        })

        it('an open session is not looked up at all', async () => {
            const reads: string[] = []
            setup({}, { onFrom: t => reads.push(t) })
            const id = await begin()
            fake.rows('garmin_activities').push({ ...activity, workout_id: id })
            expect(ok(await getTrainSession(id)).garmin).toBeNull()
            expect(reads).not.toContain('garmin_activities')
        })

        it('a failed read leaves the page loading', async () => {
            setup()
            const id = await finishedA()
            fake.failNext('garmin_activities', 'select')
            vi.spyOn(console, 'error').mockImplementation(() => {})
            const data = ok(await getTrainSession(id))
            expect(data.garmin).toBeNull()
            expect(data.finished).toBe(true)
        })
    })

    it('a finished session shows its reasons and can be corrected', async () => {
        setup()
        const id = await finishedA()
        const data = ok(await getTrainSession(id))
        expect(data).toMatchObject({ finished: true, correctable: true })
        expect(data.reasons).toEqual(session(id).reasons)
        expect(data.reasons.length).toBeGreaterThan(0)
        expect(data.guidance).toBeNull()
    })

    it('compares the state ignoring key order, as the database does', async () => {
        setup()
        const id = await finishedA()
        const e = find('program_enrolments', 'e1')
        e.state = Object.fromEntries(Object.entries(e.state).reverse())
        expect(ok(await getTrainSession(id)).correctable).toBe(true)
    })

    it.each([
        ['the program is paused', () => { find('program_enrolments', 'e1').status = 'paused' }],
        ['the state has moved on', () => { find('program_enrolments', 'e1').state = madcowState() }],
        ['a later session is finished', () => {
            fake.rows('program_sessions').push({ id: 'later', user_id: 'u1', enrolment_id: 'e1', workout_id: 'x', finished_at: '2026-12-16T10:00:00Z' })
        }],
        ['a session of it is open', () => {
            fake.rows('program_sessions').push({ id: 'open', user_id: 'u1', enrolment_id: 'e1', workout_id: 'x', finished_at: null })
        }],
    ])('cannot be corrected once %s', async (_, change) => {
        setup()
        const id = await finishedA()
        change()
        expect(ok(await getTrainSession(id)).correctable).toBe(false)
        expect(await correctTrainSession(id, { kind: 'lifting' }, [])).toEqual(error('This session can no longer be corrected.'))
        expect(calls('train_save_result')).toHaveLength(1)
    })

    it('an open session of another program does not block a correction', async () => {
        setup()
        const id = await finishedA()
        await beginRow()
        expect(ok(await getTrainSession(id)).correctable).toBe(true)
    })

    it('finds only your own Train sessions', async () => {
        setup({ workouts: [{ id: 'blank', user_id: 'u1', source: 'blank' }, { id: 'theirs', user_id: 'u2', source: 'train' }] })
        fake.rows('program_sessions').push({ id: 'p', user_id: 'u2', enrolment_id: 'e9', workout_id: 'theirs' })
        for (const id of ['blank', 'theirs', 'gone']) {
            expect(await getTrainSession(id)).toEqual(error('That session was not found.'))
        }
    })
})

describe('getTrainSession: what was rowed, to fill the correction form', () => {
    it('is null for lifting and for an open row', async () => {
        setup()
        expect(ok(await getTrainSession(await finishedA())).cardio).toBeNull()
        const open = await beginRow()
        expect(ok(await getTrainSession(open)).cardio).toBeNull()
    })

    it.each([
        ['intervals finished', 'w1-speed', 'full', { avgPace: 118.4, minutes: 41.5, meters: 3900, avgHr: 168, rpe: 8.5 },
            { finished: true, avgPace: 118.4, minutes: 41.5, meters: null, avgHr: 168, rpe: 8.5 }],
        ['intervals not finished', 'w1-speed', 'full', { finished: false, avgPace: 119.3, minutes: 20, meters: 2500 },
            { finished: false, avgPace: 119.3, minutes: 20, meters: 2500, avgHr: null, rpe: null }],
        ['intervals not finished, nothing else given', 'w1-speed', 'full', { finished: false, avgPace: null, minutes: 20 },
            { finished: false, avgPace: null, minutes: 20, meters: null, avgHr: null, rpe: null }],
        ['steady', 'steady', 'full', { avgPace: null, minutes: 45.25, meters: 10001 },
            { finished: true, avgPace: null, minutes: 45.25, meters: 10001, avgHr: null, rpe: null }],
        ['easy', 'w1-speed', 'short', { avgPace: null, minutes: 15 },
            { finished: true, avgPace: null, minutes: 15, meters: null, avgHr: null, rpe: null }],
        ['easy with everything given', 'w1-speed', 'short', { avgPace: 140, minutes: 15, meters: 3200, avgHr: 130, rpe: 3 },
            { finished: true, avgPace: 140, minutes: 15, meters: 3200, avgHr: 130, rpe: 3 }],
    ])('%s: comes back as it was typed, and sending it back changes nothing', async (_, sessionKey, variant, typed, expected) => {
        setup()
        const id = await beginRow({ sessionKey, variant })
        ok(await finishTrainSession(id, rowLog(typed), MON))
        const stored = () => structuredClone({
            cardio: fake.rows('cardio_logs'), session: session(id),
            state: find('program_enrolments', 'e2').state, workout: find('workouts', id),
        })
        const before = stored()
        const { cardio } = ok(await getTrainSession(id))
        expect(cardio).toEqual(expected)
        ok(await correctTrainSession(id, { kind: 'row', ...cardio! }, []))
        expect(stored()).toEqual(before)
    })

    it('copes with more than one log, and with none', async () => {
        setup()
        const id = await beginRow()
        ok(await finishTrainSession(id, rowLog(), MON))
        fake.rows('cardio_logs').push({ ...fake.rows('cardio_logs')[0], id: 'second' })
        expect(ok(await getTrainSession(id)).cardio).toMatchObject({ avgPace: 118, minutes: 41 })
        fake.rows('cardio_logs').length = 0
        expect(ok(await getTrainSession(id)).cardio).toBeNull()
    })
})

describe('correctTrainSession', () => {
    it('recalculates from where the session started, keeping its day', async () => {
        setup()
        const id = await finishedA()
        clock('2026-12-16T09:00:00Z')
        const bench = setId(id, 'Bench Press', 5)
        const { reasons } = ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: bench, reps: 5, weightKg: 75 }]))
        const rx = prescribe(madcow, madcowState(), { variant: 'full', loading })
        const expected = advance(madcow, madcowState(), rx, {
            kind: 'lifting', tops: { squat: { reps: 5, weight: 92.5 }, bench: { reps: 5, weight: 75 }, row: null },
        }, MON)
        expect(reasons).toEqual(expected.reasons)
        expect(find('program_enrolments', 'e1').state).toEqual(expected.state)
        expect(expected.state.cursor).toBe(1)
        expect(session(id).state_after).toEqual(expected.state)
        expect(find('workouts', id).completed_date).toBe(MON)
        expect(find('exercise_sets', bench).actual_reps).toBe(5)
        expect(calls('train_save_result')[1].args).toMatchObject({
            p_mode: 'correct', p_sets: [{ id: bench, reps: 5, weight_kg: 75 }], p_cardio: null,
        })
        expect(fake.writes.filter(w => w.table !== 'exercise_sets')).toEqual([])
        expect(refreshed().slice(-3)).toEqual(['/train', '/data', '/dashboard'])
    })

    it('correcting stopped early to all reps moves on once', async () => {
        setup()
        const id = await beginRow()
        ok(await finishTrainSession(id, rowLog({ avgPace: 130, finished: false }), MON))
        const stoppedState = find('program_enrolments', 'e2').state
        expect(stoppedState.cursor).toBe(session(id).state_before.cursor + 1)
        expect(stoppedState.paces).toEqual(session(id).state_before.paces)
        ok(await correctTrainSession(id, { kind: 'row', ...rowLog({ avgPace: 118, finished: true }) }, []))
        const after = find('program_enrolments', 'e2').state
        expect(after.cursor).toBe(session(id).state_before.cursor + 1)
        expect(after.paces['w1-speed']).toBe(118)
    })

    it('can be corrected twice', async () => {
        setup()
        const id = await finishedA()
        const bench = setId(id, 'Bench Press', 5)
        ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: bench, reps: 5, weightKg: 75 }]))
        ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: bench, reps: 2, weightKg: 75 }]))
        expect(find('program_enrolments', 'e1').state.lifts.bench).toMatchObject({ misses: 1, last: { outcome: 'missed', reps: 2 } })
    })

    it('a set left out the first time can be added', async () => {
        setup()
        const id = await finishedA()
        ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: setId(id, 'Barbell Row', 5), reps: 5, weightKg: 65 }]))
        expect(find('program_enrolments', 'e1').state.lifts.row).toMatchObject({ last: { outcome: 'made', reps: 5 } })
    })

    it('works out the bests again for the sets that changed, against what came before them', async () => {
        setup()
        const id = await begin()
        for (const [n, kg, minute] of [[3, 70, '10'], [4, 80, '20'], [5, 92.5, '30']] as const) {
            clock(`2026-12-14T18:${minute}:00Z`)
            await log(id, 'Back Squat', n, 5, kg)
        }
        ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
        const ids = [3, 4, 5].map(n => setId(id, 'Back Squat', n))
        // Nothing was lifted at 92.5. The fourth set was 82.5, still the best of its moment.
        ok(await correctTrainSession(id, { kind: 'lifting' }, [
            { id: ids[0], reps: 5, weightKg: 70 },
            { id: ids[1], reps: 5, weightKg: 82.5 },
            { id: ids[2], reps: 0, weightKg: 92.5 },
        ]))
        expect(ids.map(i => find('exercise_sets', i).is_pr)).toEqual([true, true, false])
        const badges = fake.writes.filter(w => w.table === 'exercise_sets' && !('actual_reps' in (w.payload as object)))
        expect(badges.map(w => w.payload)).toEqual([{ is_pr: false }]) // only the badge that changed
    })

    it('a typo fixed in a correction gives the badge to the set that earned it', async () => {
        setup({ exercise_sets: [before(90)] })
        const id = await begin()
        const [third, fourth] = [3, 4].map(n => setId(id, 'Back Squat', n))
        await log(id, 'Back Squat', 3, 5, 150)
        clock('2026-12-14T18:10:00Z')
        await log(id, 'Back Squat', 4, 5, 95)
        ok(await finishTrainSession(id, { kind: 'lifting' }, MON))
        ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: third, reps: 5, weightKg: 80 }]))
        expect([third, fourth].map(i => find('exercise_sets', i).is_pr)).toEqual([false, true])
    })

    it('two equal sets first logged in a correction: the first one gets the badge', async () => {
        setup()
        const id = await finishedA()
        const [third, fourth] = [3, 4].map(n => setId(id, 'Barbell Row', n))
        fake.rows('exercise_sets').reverse()
        ok(await correctTrainSession(id, { kind: 'lifting' }, [
            { id: fourth, reps: 5, weightKg: 60 }, { id: third, reps: 5, weightKg: 60 },
        ]))
        expect([third, fourth].map(i => find('exercise_sets', i).is_pr)).toEqual([true, false])
    })

    it('a failed read while judging leaves the badge as it was', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await finishedA()
        const squat = setId(id, 'Back Squat', 5)
        expect(find('exercise_sets', squat).is_pr).toBe(true)
        fake.failNext('exercise_sets', 'select', { message: 'read failed' })
        ok(await correctTrainSession(id, { kind: 'lifting' }, [{ id: squat, reps: 6, weightKg: 92.5 }]))
        expect(find('exercise_sets', squat)).toMatchObject({ actual_reps: 6, is_pr: true })
        expect(logged).toHaveBeenCalled()
    })

    it('judges the bests even when the reasons cannot be read back', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({}, {
            save: (args, api) => {
                if (args.p_mode === 'correct') fake.failNext('program_sessions', 'select')
                return trainSave(args, api)
            },
        })
        const id = await finishedA()
        const squat = setId(id, 'Back Squat', 5)
        const r = await correctTrainSession(id, { kind: 'lifting' }, [{ id: squat, reps: 0, weightKg: 92.5 }])
        expect(r.success).toBe(false)
        expect(find('exercise_sets', squat)).toMatchObject({ actual_reps: 0, is_pr: false })
    })

    it('a best that cannot be saved is logged, not shown', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await finishedA()
        fake.failNext('exercise_sets', 'update', { message: 'badge' })
        const r = await correctTrainSession(id, { kind: 'lifting' }, [{ id: setId(id, 'Bench Press', 5), reps: 0, weightKg: 75 }])
        expect(r.success).toBe(true)
        expect(logged).toHaveBeenCalled()
    })

    it('refuses a set that is not in the session, a set sent twice and bad numbers', async () => {
        setup()
        const id = await finishedA()
        const bench = setId(id, 'Bench Press', 5)
        fake.rows('exercise_sets').push({ id: 'elsewhere', workout_id: 'x', user_id: 'u1' })
        const fix = (sets: { id: string; reps: number; weightKg: number }[]) => correctTrainSession(id, { kind: 'lifting' }, sets)
        const notPart = error('That set is not part of this session.')
        expect(await fix([{ id: 'elsewhere', reps: 5, weightKg: 75 }])).toEqual(notPart)
        expect(await fix([{ id: bench, reps: 5, weightKg: 75 }, { id: bench, reps: 4, weightKg: 75 }])).toEqual(notPart)
        expect(await fix([{ id: bench, reps: -1, weightKg: 75 }])).toEqual(error('Reps must be a whole number from 0 to 100.'))
        expect(calls('train_save_result')).toHaveLength(1)
    })

    it('refuses an open session', async () => {
        setup()
        const id = await begin()
        expect(await correctTrainSession(id, { kind: 'lifting' }, [])).toEqual(error('This session can no longer be corrected.'))
    })

    it('a row: the new pace becomes the target and the log is rewritten, not added', async () => {
        setup()
        const id = await beginRow()
        ok(await finishTrainSession(id, rowLog({ avgPace: 118 }), TUE))
        const { reasons } = ok(await correctTrainSession(id, rowLog({ avgPace: 121.5, minutes: 43 }), []))
        expect(reasons).toEqual(['Average 2:01.5. That is your target next time.'])
        expect(find('program_enrolments', 'e2').state).toMatchObject({
            cursor: 1, paces: { 'w1-speed': 121.5 }, lastSessionOn: TUE,
        })
        expect(fake.rows('cardio_logs')).toHaveLength(1)
        expect(fake.rows('cardio_logs')[0]).toMatchObject({ avg_pace_sec_per_km: 243, duration_minutes: 43 })
        expect(find('workouts', id)).toMatchObject({ actual_duration_minutes: 43, completed_date: TUE })
        expect(await correctTrainSession(id, rowLog({ avgPace: null }), [])).toEqual(error('Enter your average pace.'))
    })

    it('shows the database\'s refusal in plain words', async () => {
        let refuse = false
        setup({}, { save: (args, api) => { if (refuse) throw new Error('session not correctable'); return trainSave(args, api) } })
        const id = await finishedA()
        refuse = true
        expect(await correctTrainSession(id, { kind: 'lifting' }, [])).toEqual(error('This session can no longer be corrected.'))
    })
})

describe('a program that ends', () => {
    const testLog = () => rowLog({ avgPace: 105, minutes: 7, seconds: 420, meters: 2000 })
    const finishLast = async () => {
        setup({ program_enrolments: [lastOfConcept2()] })
        const id = await begin({ enrolmentId: 'e3', sessionKey: 'w12-d3' })
        ok(await finishTrainSession(id, testLog(), MON))
        return id
    }

    it('finishing the last session of a plan saves a state that says finished', async () => {
        const id = await finishLast()
        const save = calls('train_save_result')[0].args
        expect(save.p_state_after.finished).toBe(true)
        expect(find('program_enrolments', 'e3')).toMatchObject({ status: 'finished' })
        expect(session(id).state_after.finished).toBe(true)
    })

    it('the session that finished a program can be corrected on the finished enrolment', async () => {
        const id = await finishLast()
        expect(ok(await getTrainSession(id))).toMatchObject({ finished: true, correctable: true, endsProgram: true })
        ok(await correctTrainSession(id, testLog(), []))
        expect(find('program_enrolments', 'e3')).toMatchObject({ status: 'finished' })
    })

    it('refuses not finished when correcting the session that finished the program', async () => {
        const id = await finishLast()
        const before = calls('train_save_result').length
        expect(await correctTrainSession(id, { ...testLog(), finished: false }, [])).toEqual(
            error('This session finished the program, so it stays finished.'),
        )
        expect(calls('train_save_result')).toHaveLength(before)
        expect(find('program_enrolments', 'e3').state.finished).toBe(true)
    })

    const runEnrolment = (key: string, def: ProgramDefinition, cursor: number) => enrolment({
        id: 'e4', program_key: key, domain: 'run',
        state: { ...start(def, { bests: {}, rowed: [] }), cursor, lastSessionOn: '2026-12-10' },
    })

    it('a stopped last run of a plan can be corrected to stopped: only a stopped test or race stays unfinished', async () => {
        const couch = getProgram('nhs-couch-to-5k') as ProgramDefinition
        setup({ program_enrolments: [runEnrolment('nhs-couch-to-5k', couch, 26)] })
        const id = await begin({ enrolmentId: 'e4', sessionKey: 'w9-r3' })
        const walk = { kind: 'row', avgPace: null, finished: true, minutes: 30, meters: null, avgHr: null, rpe: null }
        ok(await finishTrainSession(id, walk as any, MON))
        expect(find('program_enrolments', 'e4')).toMatchObject({ status: 'finished' })
        ok(await correctTrainSession(id, { ...walk, finished: false } as any, []))
        expect(find('program_enrolments', 'e4')).toMatchObject({ status: 'finished' })
        expect(session(id).outcome.finished).toBe(false)
    })

    it('a final race still cannot be corrected to stopped', async () => {
        const higdon = getProgram('higdon-intermediate-5k') as ProgramDefinition
        setup({ program_enrolments: [runEnrolment('higdon-intermediate-5k', higdon, higdon.sessions.length - 1)] })
        const key = higdon.sessions[higdon.sessions.length - 1].key
        const id = await begin({ enrolmentId: 'e4', sessionKey: key })
        const race = { kind: 'row', avgPace: null, finished: true, minutes: 25, seconds: 1500, meters: null, avgHr: null, rpe: null }
        ok(await finishTrainSession(id, race as any, MON))
        expect(find('program_enrolments', 'e4')).toMatchObject({ status: 'finished' })
        expect(await correctTrainSession(id, { ...race, finished: false } as any, [])).toEqual(
            error('This session finished the program, so it stays finished.'),
        )
    })

    it('an ordinary finished session does not end the program', async () => {
        setup()
        const id = await finishedA()
        expect(ok(await getTrainSession(id)).endsProgram).toBe(false)
    })

    it('the home card offers only this week\'s optional session', async () => {
        setup({ program_enrolments: [rowing({ id: 'e3', program_key: 'concept2-2k-12-week', state: concept2State({ cursor: 3 }) })] })
        const home = ok(await getTrainHome(MON))
        expect(home.programs[0].optional.map(o => o.sessionKey)).toEqual(['w1-steady'])
        expect(home.programs[0].weeks).toBe(12)
    })

    it('a program without weeks shows no week count and all its optional sessions', async () => {
        setup()
        const home = ok(await getTrainHome(MON))
        expect(home.programs.map(p => p.weeks)).toEqual([null, null])
        expect(home.programs[1].optional.map(o => o.sessionKey)).toEqual(pete.optional.map(s => s.key))
    })

    it('starting another week\'s optional session is refused', async () => {
        setup({ program_enrolments: [rowing({ id: 'e3', program_key: 'concept2-2k-12-week', state: concept2State({ cursor: 3 }) })] })
        expect(await startTrainSession({ enrolmentId: 'e3', sessionKey: 'w2-steady', variant: 'full', today: MON })).toEqual(
            error('That session is not next in this program.'),
        )
        expect(calls('train_start_session')).toEqual([])
        await begin({ enrolmentId: 'e3', sessionKey: 'w1-steady' })
        expect(calls('train_start_session')[0].args.p_session).toMatchObject({ session_key: 'w1-steady', optional: true })
    })

    it('a finished program offers no session', async () => {
        setup({ program_enrolments: [rowing({ id: 'e3', program_key: 'concept2-2k-12-week', status: 'finished', state: concept2State({ cursor: 36, finished: true }) })] })
        expect(await startTrainSession({ enrolmentId: 'e3', sessionKey: 'w12-steady', variant: 'full', today: MON })).toEqual(
            error('That program is not active.'),
        )
    })
})

describe('discardTrainSession', () => {
    it('deletes only the workout, and leaves the program where it was', async () => {
        setup()
        const id = await begin()
        await log(id, 'Back Squat', 5, 5, 92.5)
        fake.rows('workouts').push({ id: 'blank', user_id: 'u1', source: 'blank', is_completed: false })
        fake.writes.length = 0
        expect(await discardTrainSession(id)).toEqual({ success: true, data: null })
        expect(fake.writes).toEqual([{ table: 'workouts', op: 'delete', payload: [id] }])
        expect(find('program_enrolments', 'e1').state).toEqual(madcowState())
        expect(refreshed()).toEqual(['/train', '/dashboard', '/train', '/dashboard'])
    })

    it('a second tap on a session already gone succeeds', async () => {
        setup()
        const id = await begin()
        ok(await discardTrainSession(id))
        expect(await discardTrainSession(id)).toEqual({ success: true, data: null })
    })

    it('refuses a finished session and a blank one, and never touches someone else\'s', async () => {
        setup()
        const id = await finishedA()
        fake.rows('workouts').push(
            { id: 'blank', user_id: 'u1', source: 'blank', is_completed: false },
            { id: 'theirs', user_id: 'u2', source: 'train', is_completed: false },
        )
        expect(await discardTrainSession(id)).toEqual(error('This session is already finished.'))
        expect(await discardTrainSession('blank')).toEqual(error('That session was not found.'))
        // Not visible to this user, so the same as gone.
        expect(await discardTrainSession('theirs')).toEqual({ success: true, data: null })
        expect(fake.rows('workouts')).toHaveLength(3)
    })
})

describe('getTrainHome', () => {
    it('shows every active program, strength first, with its next session both ways', async () => {
        setup({
            program_enrolments: [
                rowing(), enrolment({ state: { ...madcowState(), cursor: 1, lastSessionOn: '2026-12-12' } }),
                enrolment({ id: 'old', status: 'stopped' }), enrolment({ id: 'p1', status: 'paused' }),
                enrolment({ id: 'theirs', user_id: 'u2' }),
            ],
        })
        const home = ok(await getTrainHome(MON))
        expect(home).toMatchObject({
            openWorkoutId: null, settingsSaved: true, paused: [{ enrolmentId: 'p1', name: 'Madcow 5x5' }],
        })
        expect(home.programs.map(p => p.enrolmentId)).toEqual(['e1', 'e2'])
        const [strength, rower] = home.programs
        expect(strength).toMatchObject({
            name: 'Madcow 5x5', shortName: 'MC', programKey: 'madcow-5x5', programVersion: 1, domain: 'strength', spacing: madcow.spacing, lastSessionOn: '2026-12-12',
            full: { sessionKey: 'b', variant: 'full' }, short: { sessionKey: 'b', variant: 'short' },
            optional: [], timeOffNote: null, restart: null, drops: [],
        })
        expect(strength.full.items).toHaveLength(3)
        expect(strength.short.items).toHaveLength(1)
        expect(rower.optional.map(o => o.sessionKey)).toEqual(['hard-distance', 'steady'])
        expect(fake.writes).toEqual([])
        expect(fake.rpcCalls).toEqual([])
    })

    it('shows the open session and the program it belongs to', async () => {
        setup()
        const id = await beginRow()
        expect(ok(await getTrainHome(MON))).toMatchObject({ openWorkoutId: id, openEnrolmentId: 'e2' })
    })

    it('slows the rower for time off on screen only', async () => {
        const state = { ...peteState(), paces: { 'w1-speed': 110 }, lastSessionOn: '2026-11-28' }
        setup({ program_enrolments: [rowing({ state })] })
        const [p] = ok(await getTrainHome(MON)).programs
        expect(p.timeOffNote).toBe('2 full weeks away, so targets are 2.0 s per 500 m slower.')
        expect(p.full.items[0]).toMatchObject({ targetPace: 112 })
        expect(p.lastSessionOn).toBe('2026-11-28')
        expect(find('program_enrolments', 'e2').state).toEqual(state)
    })

    it('offers a restart after three weeks, and a drop in weights the bar can hold', async () => {
        const state: ProgramState = { ...madcowState(), lastSessionOn: '2026-11-20' }
        state.lifts.bench = { current: 76.25, next: 76.25, misses: 3, last: { outcome: 'missed', reps: 3 } }
        setup({ program_enrolments: [enrolment({ state })] })
        const [p] = ok(await getTrainHome(MON)).programs
        expect(p.restart).toEqual({ days: 24 })
        expect(p.drops).toEqual([{ lift: 'bench', name: 'Bench Press', from: 75, to: 60, misses: 3 }])
    })

    it('rounds a drop offer on that lift\'s own bar', async () => {
        loadingOverride.value = { kind: 'plates', plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: { press: 15 }, defaultBar: 20 }
        try {
            const state = madcowState()
            for (const k of ['squat', 'press']) state.lifts[k] = { current: 77.5, next: 77.5, misses: 3, last: { outcome: 'missed', reps: 3 } }
            setup({ program_enrolments: [enrolment({ state })] })
            const drops = ok(await getTrainHome(MON)).programs[0].drops
            expect(drops.find(d => d.lift === 'squat')?.from).toBe(80)
            expect(drops.find(d => d.lift === 'press')?.from).toBe(77.5)
        } finally {
            loadingOverride.value = null
        }
    })

    it.each([20, 21.25])('leaves out a drop from %s kg that the bar cannot show', async next => {
        const state = madcowState()
        state.lifts.press = { current: next, next, misses: 3, last: { outcome: 'missed', reps: 3 } }
        setup({ program_enrolments: [enrolment({ state })] })
        expect(ok(await getTrainHome(MON)).programs[0].drops).toEqual([])
    })

    it('lists programs that ended, newest end first, at most 10', async () => {
        const ended = (i: number) => enrolment({
            id: `x${i}`, status: i % 2 ? 'stopped' : 'finished', started_on: '2026-11-03',
            ended_at: `2026-12-${String(i).padStart(2, '0')}T23:30:00+00:00`,
        })
        setup({
            program_enrolments: [
                ended(3), ended(12), ended(1), ...[2, 4, 5, 6, 7, 8, 9, 10, 11].map(ended), enrolment(),
                enrolment({ id: 'p1', status: 'paused' }), { ...ended(13), user_id: 'u2' },
            ],
        })
        const { past } = ok(await getTrainHome(MON))
        expect(past.map(p => p.enrolmentId)).toEqual(['x12', 'x11', 'x10', 'x9', 'x8', 'x7', 'x6', 'x5', 'x4', 'x3'])
        expect(past[0]).toEqual({ enrolmentId: 'x12', name: 'Madcow 5x5', startedOn: '2026-11-03', endedOn: '2026-12-12' })
    })

    it('says when settings were never saved', async () => {
        setup({ train_settings: [], program_enrolments: [], profiles: [{ id: 'u1', available_days: 3 }] })
        expect(ok(await getTrainHome(MON))).toEqual({ openWorkoutId: null, openEnrolmentId: null, settingsSaved: false, programs: [], paused: [], past: [],
            days: { strength: [], rower: [], run: [] }, plan: [], finished: [], daysKnown: true,
        })
    })

    it.each(['program_enrolments', 'workouts', 'train_settings'])('a failed read of %s is an error, not an empty page', async table => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        fake.failNext(table, 'select')
        expect((await getTrainHome(MON)).success).toBe(false)
    })

    it('gives the days picked for every kind of training', async () => {
        setup({
            train_days: [
                { user_id: 'u1', domain: 'strength', days: [1, 3, 5] }, { user_id: 'u2', domain: 'rower', days: [2] },
                { user_id: 'u1', domain: 'yoga', days: [7] },
            ],
        })
        expect(ok(await getTrainHome(MON)).days).toEqual({ strength: [1, 3, 5], rower: [], run: [] })
    })

    it.each([
        ['the days', 'train_days'], ['the moves', 'train_day_moves'], ['the finished sessions', 'program_sessions'],
    ])('when %s cannot be read he can still train: no days, and it says they are not known', async (_, table) => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [{ user_id: 'u1', domain: 'strength', days: [1, 3, 5] }] })
        await finishedA()
        const known = ok(await getTrainHome(MON))
        expect(known).toMatchObject({ daysKnown: true, days: { strength: [1, 3, 5] }, finished: [{ date: MON, domain: 'strength' }] })
        expect(known.plan[0]).toMatchObject({ date: WED, sessionKey: 'b' })
        expect(log).not.toHaveBeenCalled()

        fake.failNext(table, 'select')
        const home = ok(await getTrainHome(MON))
        expect(home).toMatchObject({ daysKnown: false, days: { strength: [], rower: [], run: [] }, plan: [], finished: [] })
        expect(home.programs.map(p => p.enrolmentId)).toEqual(['e1', 'e2'])
        expect(log).toHaveBeenCalledTimes(1)
    })

    const days = (domain: string, picked: number[]) => ({ user_id: 'u1', domain, days: picked })
    const move = (domain: string, from_date: string, to_date: string, user_id = 'u1') => ({ user_id, domain, from_date, to_date })

    it('lists what was finished since the Monday 8 weeks ago, whatever the program, in date order', async () => {
        const stored = (id: string, enrolment_id: string, session_key: string, completed_date: string | null, over: Record<string, unknown> = {}) => ({
            ps: {
                id: `ps-${id}`, user_id: 'u1', enrolment_id, workout_id: id, session_key, variant: 'full', optional: false,
                finished_at: completed_date && `${completed_date}T10:00:00Z`, ...over,
            },
            w: { id, user_id: 'u1', source: 'train', is_completed: completed_date !== null, completed_date },
        })
        const rows = [
            stored('tomorrow', 'e1', 'c', '2026-12-17'),
            stored('too-old', 'e1', 'a', '2026-10-18'),
            stored('first', 'old', 'a', '2026-10-19'),
            stored('optional', 'e2', 'steady', TUE, { optional: true }),
            stored('short', 'e1', 'b', WED, { variant: 'short' }),
            stored('open', 'e1', 'c', null),
            stored('theirs', 'e9', 'a', MON, { user_id: 'u2' }),
            stored('gone', 'gone', 'x1', MON),
        ]
        setup({
            program_enrolments: [enrolment(), rowing(), enrolment({ id: 'old', status: 'stopped' }), enrolment({ id: 'gone', status: 'stopped', program_key: 'gone' })],
            program_sessions: rows.map(r => r.ps), workouts: rows.map(r => r.w),
        })
        vi.spyOn(console, 'error').mockImplementation(() => {}) // for the program that is gone
        const madcowRow = { domain: 'strength', programKey: 'madcow-5x5', programVersion: 1 }
        const peteRow = { domain: 'rower', programKey: 'pete-plan', programVersion: 1 }
        expect(ok(await getTrainHome(WED)).finished).toEqual([
            { ...madcowRow, date: '2026-10-19', enrolmentId: 'old', sessionKey: 'a', name: 'A, medium', workoutId: 'first', completed: true },
            { ...madcowRow, date: MON, enrolmentId: 'gone', sessionKey: 'x1', name: 'x1', workoutId: 'gone', programKey: 'gone', completed: true },
            { ...peteRow, date: TUE, enrolmentId: 'e2', sessionKey: 'steady', name: 'Steady distance', workoutId: 'optional', completed: true },
            { ...madcowRow, date: WED, enrolmentId: 'e1', sessionKey: 'b', name: 'B, light', workoutId: 'short', completed: true },
            { ...madcowRow, date: '2026-12-17', enrolmentId: 'e1', sessionKey: 'c', name: 'C, heavy', workoutId: 'tomorrow', completed: true },
        ])
    })

    it('says whether a finished session was completed: only a stopped test is not', async () => {
        const stored = (id: string, outcome: unknown, prescription: unknown = { items: [{ kind: 'intervals' }] }) => ({
            ps: {
                id: `ps-${id}`, user_id: 'u1', enrolment_id: 'e2', workout_id: id, session_key: 'steady', variant: 'full', optional: false,
                finished_at: `${MON}T10:00:00Z`, outcome, prescription,
            },
            w: { id, user_id: 'u1', source: 'train', is_completed: true, completed_date: MON },
        })
        const test = { items: [{ kind: 'test' }] }
        const rows = [
            stored('test-no', { kind: 'cardio', finished: false }, test), stored('test-yes', { kind: 'cardio', finished: true }, test),
            stored('row-no', { kind: 'row', finished: false }), stored('row-yes', { kind: 'row', finished: true }),
            stored('lift', { kind: 'lifting', sets: [] }), stored('none', null),
        ]
        setup({ program_enrolments: [rowing()], program_sessions: rows.map(r => r.ps), workouts: rows.map(r => r.w) })
        const done = Object.fromEntries(ok(await getTrainHome(MON)).finished.map(f => [f.workoutId, f.completed]))
        expect(done).toEqual({ 'test-no': false, 'test-yes': true, 'row-no': true, 'row-yes': true, lift: true, none: true })
    })

    it('plans every active program 8 weeks on, in date order, strength first on one day', async () => {
        setup({
            program_enrolments: [rowing(), enrolment(), enrolment({ id: 'p1', status: 'paused' })],
            train_days: [days('strength', [1, 3]), days('rower', [1, 2, 4])],
            train_day_moves: [move('strength', WED, TUE), move('rower', TUE, WED, 'u2'), move('yoga', MON, TUE)],
        })
        const { plan } = ok(await getTrainHome(MON))
        expect(plan.slice(0, 6).map(s => `${s.date} ${s.enrolmentId} ${s.domain} ${s.sessionKey}`)).toEqual([
            `${MON} e1 strength a`, `${MON} e2 rower w1-speed`,
            `${TUE} e1 strength b`, `${TUE} e2 rower steady`,
            '2026-12-17 e2 rower w1-endurance', '2026-12-21 e1 strength c',
        ])
        expect(plan[2]).toEqual({
            enrolmentId: 'e1', domain: 'strength', date: TUE, from: WED, sessionKey: 'b', name: 'B, light',
            extra: false, isNext: false, earliest: TUE, latest: '2026-12-20',
        })
        expect(plan.at(-1)!.date).toBe('2027-02-08')
    })

    it('a session of a stopped program uses up the day for the one that replaced it', async () => {
        setup({ train_days: [days('strength', [1, 3])] })
        await finishedA()
        fake.rows('program_enrolments').find(r => r.id === 'e1')!.status = 'stopped'
        fake.rows('program_enrolments').push(enrolment({ id: 'new' }))
        expect(ok(await getTrainHome(MON)).plan[0]).toMatchObject({ enrolmentId: 'new', date: WED, sessionKey: 'a', earliest: TUE })
    })

    it('reads everything at once: no table waits for another', async () => {
        setup()
        const asked: string[] = []
        const never = new Promise(() => {})
        current.client = {
            ...fake.client,
            from: (table: string) => {
                asked.push(table)
                return Object.assign(fake.client.from(table), { then: never.then.bind(never), maybeSingle: () => never })
            },
        }
        void getTrainHome(MON)
        await new Promise(resolve => setTimeout(resolve))
        expect(asked.sort()).toEqual(['program_enrolments', 'program_sessions', 'train_day_moves', 'train_days', 'train_settings', 'workouts'])
    })

    it('refuses a bad date', async () => {
        setup()
        expect(await getTrainHome('2026-13-01')).toEqual(error('Invalid date'))
    })
})

describe('moveTrainSession', () => {
    const tables = (moves: Record<string, unknown>[] = []) => ({
        train_days: [{ user_id: 'u1', domain: 'strength', days: [1, 3, 5] }, { user_id: 'u1', domain: 'rower', days: [1, 3, 5] }],
        train_day_moves: moves,
    })
    const stored = (from_date: string, to_date: string, over: Record<string, unknown> = {}) =>
        ({ id: `m-${from_date}`, user_id: 'u1', domain: 'strength', from_date, to_date, ...over })
    const go = (from: string, to: string, over: Record<string, unknown> = {}) =>
        moveTrainSession({ enrolmentId: 'e1', from, to, today: MON, ...over })
    const moves = () => fake.rows('train_day_moves').map(r => `${r.user_id} ${r.domain} ${r.from_date} ${r.to_date}`)
    const done = { success: true, data: null }
    const outside = error('Choose a day after this program\'s session before it, and before its next one.')

    it('saves the move, and the plan then has the session on its new day', async () => {
        setup(tables())
        expect(await go(WED, TUE)).toEqual(done)
        expect(moves()).toEqual([`u1 strength ${WED} ${TUE}`])
        expect(refreshed()).toEqual(['/train', '/dashboard'])
        const { plan } = ok(await getTrainHome(MON))
        expect(plan.filter(s => s.enrolmentId === 'e1').slice(0, 3).map(s => `${s.date} ${s.sessionKey}`))
            .toEqual([`${MON} a`, `${TUE} b`, `${FRI} c`])
        expect(find('program_enrolments', 'e1')).toEqual(enrolment())
    })

    it('a second move of the same session replaces the first', async () => {
        setup(tables([stored(WED, TUE)]))
        expect(await go(WED, '2026-12-17')).toEqual(done)
        expect(moves()).toEqual([`u1 strength ${WED} 2026-12-17`])
    })

    it('moving it back removes the row, and nobody else\'s', async () => {
        setup(tables([
            stored(WED, TUE), stored(FRI, '2026-12-19'), stored(WED, TUE, { id: 'row', domain: 'rower' }), stored(WED, TUE, { id: 'theirs', user_id: 'u2' }),
        ]))
        expect(await go(WED, WED)).toEqual(done)
        expect(moves()).toEqual([`u1 strength ${FRI} 2026-12-19`, `u1 rower ${WED} ${TUE}`, `u2 strength ${WED} ${TUE}`])
    })

    it('refuses a day on or past the sessions around it, and the past', async () => {
        setup(tables())
        for (const to of [MON, FRI, '2026-12-21', '2026-12-11']) expect(await go(WED, to)).toEqual(outside)
        expect(await go(MON, '2026-12-13')).toEqual(outside)
        expect(moves()).toEqual([])
        expect(refreshed()).toEqual([])
    })

    it('counts today as used up once he has trained', async () => {
        setup(tables())
        await finishedA()
        expect(await go(WED, MON)).toEqual(outside)
        expect(await go(WED, TUE)).toEqual(done)
    })

    it('a session put off and then done on its own day is gone, and its new day is free', async () => {
        setup(tables([stored(WED, '2026-12-17')]))
        clock(`${WED}T18:00:00Z`)
        const id = await begin({ today: WED })
        await log(id, 'Back Squat', 5, 5, 92.5, WED)
        ok(await finishTrainSession(id, { kind: 'lifting' }, WED))
        expect(ok(await getTrainHome(WED)).plan.find(s => s.enrolmentId === 'e1')).toMatchObject({ date: FRI, sessionKey: 'b' })
        expect(await go(WED, '2026-12-17', { today: WED })).toEqual(error('That session is no longer on that day. Reload and try again.'))
        expect(await go(FRI, '2026-12-17', { today: WED })).toEqual(done)
    })

    it('the other program does not stand in the way', async () => {
        setup(tables([stored(WED, TUE, { domain: 'rower' })]))
        expect(await go(WED, TUE)).toEqual(done)
    })

    it('says so when there is no session from that day', async () => {
        setup(tables([stored(WED, TUE)]))
        const gone = error('That session is no longer on that day. Reload and try again.')
        expect(await go(TUE, WED)).toEqual(gone)
        expect(await go(MON, TUE, { today: TUE })).toEqual(gone)
    })

    it('refuses bad dates, and a program that is not his or not active', async () => {
        setup({ ...tables(), program_enrolments: [enrolment({ status: 'paused' }), enrolment({ id: 'theirs', user_id: 'u2' })] })
        expect(await go('x', TUE)).toEqual(error('Invalid date'))
        expect(await go(WED, '2026-02-30')).toEqual(error('Invalid date'))
        expect(await go(WED, TUE, { today: '' })).toEqual(error('Invalid date'))
        expect(await go(WED, TUE)).toEqual(error('That program is not active.'))
        expect(await go(WED, TUE, { enrolmentId: 'theirs' })).toEqual(error('That program was not found.'))
        expect(fake.writes).toEqual([])
    })

    it.each(['program_enrolments', 'train_days', 'train_day_moves', 'program_sessions'])(
        'never moves on a guess: a failed read of %s is an error', async table => {
            vi.spyOn(console, 'error').mockImplementation(() => {})
            setup(tables())
            fake.failNext(table, 'select')
            expect(await go(WED, TUE)).toEqual(error('Could not save. Try again.'))
            expect(fake.writes).toEqual([])
        },
    )

    it.each([['upsert', TUE], ['delete', WED]] as const)('a failed %s is an error', async (op, to) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup(tables())
        fake.failNext('train_day_moves', op)
        expect(await go(WED, to)).toEqual(error('Could not save. Try again.'))
        expect(refreshed()).toEqual([])
    })
})

describe('getEnrolmentPage', () => {
    it('lifting: finished sessions newest first, and the heaviest set of each lift in this enrolment', async () => {
        setup()
        const first = await finishedA()
        clock('2026-12-16T18:00:00Z')
        const second = await begin({ sessionKey: 'b', today: '2026-12-16' })
        await log(second, 'Back Squat', 1, 8, 92.5, '2026-12-16')
        await log(second, 'Overhead Press', 4, 0, 60, '2026-12-16')
        await log(second, 'Overhead Press', 3, 5, 40, '2026-12-16')
        ok(await finishTrainSession(second, { kind: 'lifting' }, '2026-12-16'))
        clock('2026-12-18T18:00:00Z')
        const open = await begin({ sessionKey: 'c', today: '2026-12-18' })
        await log(open, 'Bench Press', 1, 5, 150, '2026-12-18')
        fake.rows('workouts').push({ id: 'blank', user_id: 'u1', source: 'blank', completed_date: MON })
        fake.rows('exercise_sets').push({
            id: 'x', workout_id: 'blank', user_id: 'u1', exercise_name: 'Back Squat', actual_reps: 5, actual_weight_kg: 180,
        })

        const page = ok(await getEnrolmentPage('e1'))
        expect(page.def.key).toBe('madcow-5x5')
        expect(page.status).toBe('active')
        expect(page.loading).toEqual(loading)
        expect(page.state).toEqual(find('program_enrolments', 'e1').state)
        expect(page.history).toEqual([
            { workoutId: second, date: '2026-12-16', name: 'B, light', variant: 'full', reasons: session(second).reasons, feeling: null },
            { workoutId: first, date: MON, name: 'A, medium', variant: 'full', reasons: session(first).reasons, feeling: null },
        ])
        expect(page.bests).toEqual([
            { label: 'Back Squat', value: '92.5 kg × 8', date: '2026-12-16' },
            { label: 'Bench Press', value: '75 kg × 3', date: MON },
            { label: 'Overhead Press', value: '40 kg × 5', date: '2026-12-16' },
        ])
    })

    it('rowing: the fastest finished average of each interval session', async () => {
        const stored = (id: string, key: string, date: string, outcome: unknown) => ({
            ps: {
                id: `ps-${id}`, user_id: 'u1', enrolment_id: 'e2', workout_id: id, session_key: key, variant: 'full',
                prescription: { name: key }, outcome, reasons: [], finished_at: `${date}T10:00:00Z`,
            },
            w: { id, user_id: 'u1', source: 'train', is_completed: true, completed_date: date },
        })
        const pace = (avgPace: number | null, finished = true) => ({ kind: 'intervals', avgPace, finished })
        const rows = [
            stored('r1', 'w1-speed', '2026-11-01', pace(119)),
            stored('r2', 'w1-speed', '2026-11-22', pace(117.3)),
            stored('r3', 'w1-speed', '2026-12-13', pace(117.3)),
            stored('r4', 'w1-speed', '2026-12-14', pace(100, false)),
            stored('r5', 'w1-endurance', '2026-11-04', pace(null, false)),
            stored('r6', 'w2-speed', '2026-11-08', { kind: 'untimed' }),
            stored('r7', 'w2-endurance', '2026-11-10', pace(121)),
        ]
        setup({ program_sessions: rows.map(r => r.ps), workouts: rows.map(r => r.w) })
        expect(ok(await getEnrolmentPage('e2')).bests).toEqual([
            { label: 'Week 1 speed: 8 x 500 m', value: '1:57.3', date: '2026-11-22' },
            { label: 'Week 2 endurance: 4 x 2,000 m', value: '2:01.0', date: '2026-11-10' },
        ])
    })

    it('gives the days picked for its kind of training', async () => {
        setup({ train_days: [{ user_id: 'u1', domain: 'rower', days: [2, 4] }] })
        expect(ok(await getEnrolmentPage('e2')).days).toEqual([2, 4])
        expect(ok(await getEnrolmentPage('e1')).days).toEqual([])
    })

    it('when the days cannot be read the page still opens, with null and not an empty list', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [{ user_id: 'u1', domain: 'strength', days: [1] }] })
        fake.failNext('train_days', 'select')
        const page = ok(await getEnrolmentPage('e1'))
        expect(page.days).toBeNull()
        expect(page.def.key).toBe('madcow-5x5')
        expect(log).toHaveBeenCalledTimes(1)
    })

    it('shows at most 50 sessions', async () => {
        const n = Array.from({ length: 60 }, (_, i) => i)
        const day = (i: number) => new Date(Date.UTC(2026, 8, 1 + i)).toISOString()
        setup({
            workouts: n.map(i => ({ id: `w${i}`, user_id: 'u1', source: 'train', completed_date: day(i).slice(0, 10) })),
            program_sessions: n.map(i => ({
                id: `p${i}`, user_id: 'u1', enrolment_id: 'e1', workout_id: `w${i}`, variant: 'full',
                prescription: { name: 'A, medium' }, reasons: [], finished_at: day(i),
            })),
        })
        const { history } = ok(await getEnrolmentPage('e1'))
        expect(history).toHaveLength(50)
        expect(history[0].workoutId).toBe('w59')
    })

    it('finds only your own', async () => {
        setup({ program_enrolments: [enrolment({ user_id: 'u2' })] })
        expect(await getEnrolmentPage('e1')).toEqual(error('That program was not found.'))
    })
})

describe('what a failed read says', () => {
    it('screens that only read say it could not load; a save says it could not save', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await begin()
        const reads: [string, () => Promise<ActionResult<unknown>>][] = [
            ['workouts', () => getTrainHome(MON)],
            ['program_sessions', () => getTrainSession(id)],
            ['program_enrolments', () => getEnrolmentPage('e1')],
        ]
        for (const [table, read] of reads) {
            fake.failNext(table, 'select')
            expect(await read()).toEqual(error('Could not load. Try again.'))
        }
        fake.failNext('workouts', 'select')
        expect(await saveTrainSet({ workoutId: id, setId: 's', reps: 5, weightKg: 45, today: MON }))
            .toEqual(error('Could not save. Try again.'))
    })
})

describe('how it felt', () => {
    const feel = (workoutId: string, over: Record<string, unknown> = {}) =>
        saveTrainFeeling({ workoutId, part: 'squat', face: 4, note: '', ...over } as any)

    it('saves a lift and the session apart, and reads both back', async () => {
        setup()
        const id = await begin()
        expect(ok(await getTrainSession(id)).feelings).toEqual({})
        ok(await feel(id, { note: '  Left knee tight 🦵 ' }))
        ok(await feel(id, { part: 'session', face: 2 }))
        expect(ok(await getTrainSession(id)).feelings).toEqual({
            squat: { face: 4, note: 'Left knee tight 🦵' }, session: { face: 2, note: '' },
        })
    })

    it('a second answer replaces the first, and an empty one takes it away', async () => {
        setup()
        const id = await begin()
        ok(await feel(id))
        ok(await feel(id, { face: null, note: 'only a note' }))
        expect(fake.rows('train_feelings')).toHaveLength(1)
        expect(fake.rows('train_feelings')[0]).toMatchObject({ user_id: 'u1', face: null, note: 'only a note' })
        ok(await feel(id, { face: null, note: '   ' }))
        expect(fake.rows('train_feelings')).toEqual([])
    })

    it('can be said after the session, and changes nothing about the program', async () => {
        setup()
        const id = await finishedA()
        const before = structuredClone([fake.rows('program_enrolments'), fake.rows('program_sessions'), fake.rows('exercise_sets')])
        ok(await feel(id, { part: 'session', face: 1, note: 'Slept badly' }))
        expect([fake.rows('program_enrolments'), fake.rows('program_sessions'), fake.rows('exercise_sets')]).toEqual(before)
        expect(ok(await getEnrolmentPage('e1')).history[0].feeling).toEqual({ face: 1, note: 'Slept badly' })
    })

    it('a lift is not shown as how the session felt', async () => {
        setup()
        const id = await finishedA()
        ok(await feel(id))
        expect(ok(await getEnrolmentPage('e1')).history[0].feeling).toBeNull()
    })

    it('refuses a lift that is not in the session, a wrong face, a long note and someone else\'s session', async () => {
        setup()
        const id = await begin()
        for (const bad of [{ part: 'deadlift' }, { part: '' }, { face: 6 }, { face: 2.5 }, { note: 'x'.repeat(1001) }]) {
            expect((await feel(id, bad)).success, JSON.stringify(bad).slice(0, 30)).toBe(false)
        }
        fake.rows('program_sessions')[0].user_id = 'u2'
        expect(await feel(id)).toEqual(error('That session was not found.'))
        expect(fake.rows('train_feelings')).toEqual([])
    })

    it('never keeps him from training: a failed read hides it and nothing else', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        const id = await finishedA()
        const { client } = fake
        current.client = { ...client, from: (t: string) => { if (t === 'train_feelings') throw new Error('no table'); return client.from(t) } }
        expect(ok(await getTrainSession(id)).feelings).toBeNull()
        expect(ok(await getEnrolmentPage('e1')).history[0]).toMatchObject({ workoutId: id, feeling: null })
    })
})

describe('isolation from the old planner', () => {
    it('a whole session writes nothing to blocks, inventory or the profile', async () => {
        setup()
        await finishedA()
        const rowId = await beginRow()
        ok(await finishTrainSession(rowId, rowLog(), MON))
        expect(new Set(fake.writes.map(w => w.table))).toEqual(new Set(['exercise_sets']))
    })

    it.each([
        'train-sessions.actions', 'train-session-reads.helpers', 'train-session-save.helpers', 'train-db.helpers',
    ])('%s does not import the actions that complete workouts, move blocks or change maxes', file => {
        const source = readFileSync(join(process.cwd(), `src/lib/actions/${file}.ts`), 'utf8')
        expect(source).not.toMatch(/from '[^']*(workout\.actions|block-pointer|recalibrat|training-maxes|\/ai\/)/)
    })
})
