import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { ProgramDefinition } from '@/lib/train/format'
import { prescribe, start } from '@/lib/train/runner'
import { plannedSets } from '@/lib/actions/train-sessions.helpers'
import type { ExerciseSet } from '@/lib/types/database.types'
import { dayToSend, failureText, setsFromSession, trainSetsReducer, type SetAction, type TrainSet } from '../train-session.state'
import { forgetUnsaved, keepUnsaved, restoreUnsaved, type KeyStore } from '../unsaved-sets'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
const rx = prescribe(madcow, state, { variant: 'full', loading: { step: 2.5, min: 20 } })
/** The session as the server gives it, with set s0 logged as given. */
const opened = (log?: { reps: number; weight: number }) =>
    setsFromSession(rx, plannedSets(rx).map((s, i) => ({
        id: `s${i}`, exercise_name: s.exerciseName, set_number: s.setNumber,
        actual_reps: i === 0 ? log?.reps ?? null : null, actual_weight_kg: i === 0 ? log?.weight ?? null : null,
        logged_at: i === 0 && log ? '2026-12-14T18:00:00Z' : null, is_pr: i === 0 && !!log,
    })) as unknown as ExerciseSet[])
const run = (from: TrainSet[], ...actions: SetAction[]) => actions.reduce(trainSetsReducer, from)
const save = (reps: number, weight: number, day = '2026-12-14', no = 1): SetAction => ({ type: 'save', id: 's0', no, reps, weight, day })

function memory(seed: Record<string, string> = {}) {
    const data = new Map(Object.entries(seed))
    const store: KeyStore = {
        getItem: k => data.get(k) ?? null,
        setItem: (k, v) => { data.set(k, v) },
        removeItem: k => { data.delete(k) },
    }
    return { store, data }
}
const KEY = 'train-unsaved:w1'
const failed = () => run(opened(), save(4, 47.5), { type: 'failed', id: 's0', no: 1, error: 'No connection.' })

describe('keeping unsaved sets on the phone', () => {
    it('keeps sets that are saving or failed, with the day of the tap, and nothing else', () => {
        const { store, data } = memory()
        keepUnsaved(store, 'w1', run(opened(), save(4, 47.5)))
        expect(JSON.parse(data.get(KEY)!)).toEqual({ s0: { reps: 4, weight: 47.5, day: '2026-12-14' } })
        keepUnsaved(store, 'w1', failed())
        expect(JSON.parse(data.get(KEY)!)).toEqual({ s0: { reps: 4, weight: 47.5, day: '2026-12-14' } })
    })
    it('removes the entry once the set is saved, and leaves other workouts alone', () => {
        const { store, data } = memory({ 'train-unsaved:w2': '{}' })
        const saving = run(opened(), save(4, 47.5))
        keepUnsaved(store, 'w1', saving)
        keepUnsaved(store, 'w1', run(saving, { type: 'saved', id: 's0', no: 1, isPr: false }))
        expect([...data.keys()]).toEqual(['train-unsaved:w2'])
    })
    it('removes the entry as soon as the set is marked not done, and puts it back only if that fails', () => {
        const { store, data } = memory()
        const changed = run(opened({ reps: 5, weight: 80 }), save(4, 47.5), { type: 'failed', id: 's0', no: 1, error: 'No connection.' })
        keepUnsaved(store, 'w1', changed)
        expect(data.has(KEY)).toBe(true)
        const clearing = run(changed, { type: 'clear', id: 's0', no: 2 })
        keepUnsaved(store, 'w1', clearing)
        expect(data.size).toBe(0)
        keepUnsaved(store, 'w1', run(clearing, { type: 'cleared', id: 's0', no: 2 }))
        expect(data.size).toBe(0)
        keepUnsaved(store, 'w1', run(clearing, { type: 'clearFailed', id: 's0', no: 2, error: 'No connection.' }))
        expect(data.has(KEY)).toBe(true)
    })
    it('forgets a whole workout', () => {
        const { store, data } = memory({ [KEY]: '{}', 'train-unsaved:w2': '{}' })
        forgetUnsaved(store, 'w1')
        expect([...data.keys()]).toEqual(['train-unsaved:w2'])
    })
    it('never throws when storage is full, blocked or missing', () => {
        const boom = () => { throw new Error('blocked') }
        for (const store of [null, { getItem: boom, setItem: boom, removeItem: boom }]) {
            expect(() => keepUnsaved(store, 'w1', failed())).not.toThrow()
            expect(() => forgetUnsaved(store, 'w1')).not.toThrow()
            expect(restoreUnsaved(store, 'w1', opened())).toEqual(opened())
        }
    })
    it('when full, does not leave an older value behind as if it were the newest', () => {
        const { store, data } = memory({ [KEY]: '{"s0":{"reps":1,"weight":20,"day":"2026-12-01"}}' })
        keepUnsaved({ ...store, setItem: () => { throw new Error('full') } }, 'w1', failed())
        expect(data.has(KEY)).toBe(false)
    })
})

describe('opening the session again', () => {
    const stored = (value: unknown) => memory({ [KEY]: JSON.stringify(value) }).store
    const entry = { reps: 4, weight: 47.5, day: '2026-12-14' }

    it('a set the server never got comes back as failed, with what he typed', () => {
        const [set, next] = restoreUnsaved(stored({ s0: entry }), 'w1', opened())
        expect(set).toMatchObject({ status: 'failed', weightText: '47.5', repsText: '4', day: '2026-12-14' })
        expect(failureText(set)).toBe('Not saved yet. Tap the tick to save it.')
        expect(next.status).toBe('planned')
    })
    it('a change the server never got comes back too', () => {
        const [set] = restoreUnsaved(stored({ s0: entry }), 'w1', opened({ reps: 5, weight: 47.5 }))
        expect(set).toMatchObject({ status: 'failed', repsText: '4', isPr: false })
    })
    it('and then says what is saved, until it is sent again', () => {
        const sets = restoreUnsaved(stored({ s0: entry }), 'w1', opened({ reps: 5, weight: 80 }))
        expect(failureText(sets[0])).toBe('Not saved yet. The saved set is 80 kg × 5. Tap the tick to replace it.')
        const editing = run(sets, { type: 'open', id: 's0' })
        expect(failureText(editing[0])).toBe('Not saved yet. The saved set is 80 kg × 5.')
        const again = run(sets, save(4, 47.5), { type: 'failed', id: 's0', no: 1, error: 'No connection.' })
        expect(failureText(again[0])).toBe('Not saved. No connection. Tap the tick to try again.')
    })
    it('a set that was saved after all, only its answer lost, is simply saved', () => {
        const sets = opened({ reps: 4, weight: 47.5 })
        expect(restoreUnsaved(stored({ s0: entry }), 'w1', sets)).toEqual(sets)
    })
    it('compares at the two decimals the server keeps', () => {
        const sets = opened({ reps: 4, weight: 47.33 })
        expect(restoreUnsaved(stored({ s0: { ...entry, weight: 47.333 } }), 'w1', sets)).toEqual(sets)
    })
    it.each([
        ['another session\'s set', { zz: entry }],
        ['reps that are no number', { s0: { ...entry, reps: 'x' } }],
        ['a weight out of range', { s0: { ...entry, weight: 900 } }],
        ['no real date', { s0: { ...entry, day: '2026-13-01' } }],
        ['nothing in it', { s0: null }],
        ['a list', [entry]],
        ['null', null],
    ])('drops an entry with %s', (_, value) => {
        const { store, data } = memory({ [KEY]: JSON.stringify(value) })
        const sets = restoreUnsaved(store, 'w1', opened())
        expect(sets).toEqual(opened())
        keepUnsaved(store, 'w1', sets)
        expect(data.size).toBe(0)
    })
    it('drops text that is not JSON', () => {
        expect(restoreUnsaved(memory({ [KEY]: '{oops' }).store, 'w1', opened())).toEqual(opened())
    })
    it('a second visit without saving keeps it', () => {
        const { store } = memory()
        keepUnsaved(store, 'w1', failed())
        const again = restoreUnsaved(store, 'w1', opened())
        keepUnsaved(store, 'w1', again)
        expect(restoreUnsaved(store, 'w1', opened())).toEqual(again)
    })
})

describe('dayToSend', () => {
    it('a retry sends the day of the first tap; changed first, or a new tap, the day of this one', () => {
        const [set] = failed()
        expect(dayToSend(set, { reps: 4, weight: 47.5 }, '2026-12-16')).toBe('2026-12-14')
        expect(dayToSend(set, { reps: 5, weight: 47.5 }, '2026-12-16')).toBe('2026-12-16')
        expect(dayToSend(opened()[0], { reps: 5, weight: 45 }, '2026-12-16')).toBe('2026-12-16')
        const [done] = run(failed(), save(4, 47.5, '2026-12-14', 2), { type: 'saved', id: 's0', no: 2, isPr: false })
        expect(dayToSend(done, { reps: 4, weight: 47.5 }, '2026-12-16')).toBe('2026-12-16')
    })
})
