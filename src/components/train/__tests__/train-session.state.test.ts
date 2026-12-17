import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { ProgramDefinition } from '@/lib/train/format'
import { prescribe, start } from '@/lib/train/runner'
import { NOTHING_LOGGED, plannedSets } from '@/lib/actions/train-sessions.helpers'
import type { ExerciseSet } from '@/lib/types/database.types'
import {
    canFinish,
    correctionFrom,
    canUndo,
    failureText,
    firstOpenItem,
    finishQuestion,
    hasUnsavedSets,
    readSet,
    refusal,
    setLabel,
    setsFromSession,
    stepText,
    tickAction,
    trainSetsReducer,
    type SetAction,
    type TrainSet,
} from '../train-session.state'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
const loading = { step: 2.5, min: 20 }
const rxFor = (sessionKey: string, variant: 'full' | 'short' = 'full') => prescribe(madcow, state, { sessionKey, variant, loading })
const rx = rxFor('a')

type Log = { reps: number; weight: number; isPr?: boolean }
/** The rows the server made for a session; `logs` fills some of them in, by place in the plan. */
const rowsFor = (prescription = rx, logs: Record<number, Log> = {}) =>
    plannedSets(prescription).map((s, i) => ({
        id: `s${i}`,
        exercise_name: s.exerciseName,
        set_number: s.setNumber,
        target_reps: s.reps,
        target_weight_kg: s.weight,
        actual_reps: logs[i]?.reps ?? null,
        actual_weight_kg: logs[i]?.weight ?? null,
        logged_at: logs[i] ? '2026-12-14T18:00:00Z' : null,
        is_pr: logs[i]?.isPr ?? false,
    })) as unknown as ExerciseSet[]

const sets = (logs: Record<number, Log> = {}, prescription = rx) => setsFromSession(prescription, rowsFor(prescription, logs))
const run = (from: TrainSet[], ...actions: SetAction[]) => actions.reduce(trainSetsReducer, from)
const save = (id: string, no: number, reps = 5, weight = 47.5): SetAction => ({ type: 'save', id, no, reps, weight, day: '2026-12-14' })
const saved = (id: string, no: number, isPr = false): SetAction => ({ type: 'saved', id, no, isPr })
const failed = (id: string, no: number): SetAction => ({ type: 'failed', id, no, error: 'No luck.' })
const type = (id: string, field: 'weight' | 'reps', text: string): SetAction => ({ type: 'type', id, field, text })
const open = (id: string): SetAction => ({ type: 'open', id })
/** Every set logged exactly as planned. */
const allDone = (prescription = rx) =>
    Object.fromEntries(plannedSets(prescription).map((s, i) => [i, { reps: s.reps, weight: s.weight }]))

describe('setsFromSession', () => {
    it('starts every set planned, with its target reps and weight filled in', () => {
        const all = sets()
        expect(all).toHaveLength(15)
        expect(all.every(s => s.status === 'planned' && !s.editing)).toBe(true)
        expect(all[4]).toMatchObject({
            id: 's4', item: 0, setNumber: 5, progresses: true, weightText: '92.5', repsText: '5', isPr: false,
        })
        expect(all[5]).toMatchObject({ item: 1, setNumber: 1 })
    })

    it('a logged set starts saved, with what was lifted', () => {
        const all = sets({ 4: { reps: 3, weight: 90, isPr: true } })
        expect(all[4]).toMatchObject({ status: 'saved', weightText: '90', repsText: '3', isPr: true })
        expect(all[3].status).toBe('planned')
    })

    it('a set logged with 0 reps is saved, not planned', () => {
        expect(sets({ 0: { reps: 0, weight: 50 } })[0]).toMatchObject({ status: 'saved', repsText: '0' })
    })

    it('marks no set that counts on the heavy day', () => {
        expect(sets({}, rxFor('c')).some(s => s.progresses)).toBe(false)
    })

    it('for a correction, a set that was never logged starts empty', () => {
        const all = setsFromSession(rx, rowsFor(rx, { 0: { reps: 5, weight: 50 } }), { correcting: true })
        expect(all[0]).toMatchObject({ weightText: '50', repsText: '5' })
        expect(all[1]).toMatchObject({ weightText: '', repsText: '', status: 'planned' })
    })
})

describe('trainSetsReducer', () => {
    it('saves as shown: saving, then saved', () => {
        const one = run(sets(), save('s0', 1))
        expect(one[0]).toMatchObject({ status: 'saving', editing: false })
        expect(one[1].status).toBe('planned')
        expect(run(one, saved('s0', 1, true))[0]).toMatchObject({ status: 'saved', isPr: true, error: null })
    })

    it('a failed save keeps the typed values and can be tried again', () => {
        const out = run(sets(), open('s0'), type('s0', 'weight', '52,5'), type('s0', 'reps', '4'), save('s0', 1, 4, 52.5), failed('s0', 1))
        expect(out[0]).toMatchObject({ status: 'failed', weightText: '52.5', repsText: '4', failure: 'No luck.' })
        expect(readSet(out[0])).toEqual({ ok: true, reps: 4, weight: 52.5 })
        const again = run(out, save('s0', 2, 4, 52.5))
        expect(again[0]).toMatchObject({ status: 'saving', failure: null })
        expect(run(again, saved('s0', 2))[0]).toMatchObject({ status: 'saved', weightText: '52.5', repsText: '4' })
    })

    it('ignores the answer to an older save, whether it worked or not', () => {
        const newer = run(sets(), save('s0', 1, 5, 50), open('s0'), type('s0', 'weight', '55'), save('s0', 2, 5, 55))
        expect(run(newer, saved('s0', 1, true))).toEqual(newer)
        expect(run(newer, failed('s0', 1))).toEqual(newer)
        expect(run(newer, saved('s0', 2), failed('s0', 1))[0]).toMatchObject({ status: 'saved', weightText: '55' })
    })

    it('an answer that arrives while he is typing does not touch what he typed', () => {
        const typing = run(sets(), save('s0', 1, 5, 50), open('s0'), type('s0', 'weight', '55'), saved('s0', 1))
        expect(typing[0]).toMatchObject({ status: 'saved', editing: true, weightText: '55' })
        expect(run(typing, { type: 'cancel', id: 's0' })[0]).toMatchObject({ editing: false, weightText: '50' })
    })

    it('cancel goes back to the plan before the first save, and to what was saved after it', () => {
        const plan = run(sets(), open('s4'), type('s4', 'reps', '3'), { type: 'cancel', id: 's4' })
        expect(plan[4]).toMatchObject({ repsText: '5', weightText: '92.5', editing: false, status: 'planned' })
        const log = run(sets({ 4: { reps: 3, weight: 90 } }), open('s4'), type('s4', 'reps', '9'), { type: 'cancel', id: 's4' })
        expect(log[4]).toMatchObject({ repsText: '3', weightText: '90', status: 'saved' })
    })

    it('saving a saved set again overwrites it, and the old badge goes until the answer', () => {
        const out = run(sets({ 4: { reps: 5, weight: 92.5, isPr: true } }), open('s4'), type('s4', 'reps', '2'), save('s4', 1, 2, 92.5))
        expect(out[4]).toMatchObject({ status: 'saving', isPr: false, repsText: '2' })
    })

    it('a value it cannot read opens the set with the reason, and typing clears it', () => {
        const out = run(sets(), { type: 'invalid', id: 's0', error: 'Bad.' })
        expect(out[0]).toMatchObject({ editing: true, error: 'Bad.', status: 'planned' })
        expect(run(out, type('s0', 'reps', '5'))[0].error).toBeNull()
    })

    it('the answer to an earlier save leaves the editor\'s own message alone', () => {
        const wrong = run(sets(), save('s0', 1), open('s0'), type('s0', 'reps', 'x'), { type: 'invalid', id: 's0', error: 'Bad reps.' })
        expect(run(wrong, saved('s0', 1))[0]).toMatchObject({ status: 'saved', editing: true, error: 'Bad reps.', repsText: 'x' })
        const late = run(wrong, failed('s0', 1))[0]
        expect(late).toMatchObject({ status: 'failed', editing: true, error: 'Bad reps.', repsText: 'x' })
        expect(failureText(late)).toBe('Not saved. No luck.')
    })

    it('a failure always starts with Not saved, and says what to do once the editor is closed', () => {
        const editing = run(sets(), save('s0', 1), open('s0'), failed('s0', 1))
        expect(editing[0].error).toBeNull()
        expect(failureText(editing[0])).toBe('Not saved. No luck.')
        expect(failureText(run(editing, { type: 'cancel', id: 's0' })[0])).toBe('Not saved. No luck. Tap the tick to try again.')
        expect(failureText(sets()[0])).toBeNull()
    })

    it('close keeps what was typed', () => {
        const out = run(sets(), open('s0'), type('s0', 'reps', '7'), { type: 'close', id: 's0' })
        expect(out[0]).toMatchObject({ editing: false, repsText: '7' })
    })
})

describe('a set logged by mistake', () => {
    const clear = (id: string, no: number): SetAction => ({ type: 'clear', id, no })
    const cleared = (id: string, no: number): SetAction => ({ type: 'cleared', id, no })
    const notCleared = (id: string, no: number): SetAction => ({ type: 'clearFailed', id, no, error: 'No connection.' })
    const logged = () => sets({ 4: { reps: 3, weight: 90, isPr: true } })

    it('waits for the answer, then is planned again with its targets', () => {
        const waiting = run(logged(), open('s4'), type('s4', 'weight', '95'), clear('s4', 1))
        expect(waiting[4]).toMatchObject({ clearing: true, editing: false, weightText: '90' })
        expect(tickAction(waiting[4])).toBe('wait')
        expect(canFinish(waiting)).toEqual({ ok: false, reason: 'A set is still being saved. Wait a moment.', item: waiting[4].item })
        expect(run(waiting, cleared('s4', 1))[4]).toEqual({ ...sets()[4], saveNo: 1 })
    })

    it('a late answer to an earlier save does not bring it back', () => {
        const twice = run(sets(), save('s0', 1), save('s0', 2, 4, 50), saved('s0', 2), clear('s0', 3))
        for (const late of [saved('s0', 1, true), failed('s0', 1)]) {
            expect(run(twice, late)).toEqual(twice)
            const planned = run(twice, cleared('s0', 3))
            expect(run(planned, late)).toEqual(planned)
            expect(planned[0]).toMatchObject({ status: 'planned', isPr: false, weightText: '45' })
        }
    })

    it('when it fails the set stays as it was, says so, and Finish waits for an answer from him', () => {
        const out = run(logged(), open('s4'), clear('s4', 1), notCleared('s4', 1))
        expect(out[4]).toMatchObject({
            status: 'saved', clearing: false, editing: true, isPr: true, weightText: '90', error: 'Still logged. No connection.',
        })
        expect(tickAction(out[4])).toBe('clear')
        expect(canUndo(out[4])).toBe(true)
        expect(canFinish(out)).toEqual({ ok: false, reason: 'You changed a set but did not tick it. Tick it, or undo the change.', item: out[4].item })
        expect(canFinish(run(out, { type: 'cancel', id: 's4' }))).toMatchObject({ ok: true })
    })

    it('logged again before the answer: the new save wins', () => {
        const out = run(logged(), clear('s4', 1), open('s4'), save('s4', 2, 5, 92.5), cleared('s4', 1), saved('s4', 2))
        expect(out[4]).toMatchObject({ status: 'saved', clearing: false, weightText: '92.5', repsText: '5' })
    })

    it('what he types while it is being taken back stays', () => {
        const out = run(logged(), clear('s4', 1), open('s4'), type('s4', 'reps', '2'), cleared('s4', 1))
        expect(out[4]).toMatchObject({ status: 'planned', editing: true, repsText: '2', base: { weight: '92.5', reps: '5' } })
    })
})

describe('badges judged again', () => {
    it('move between saved sets, and leave one alone that is being saved', () => {
        const all = run(sets({ 0: { reps: 5, weight: 150, isPr: true }, 1: { reps: 5, weight: 95 } }), save('s2', 1))
        const out = trainSetsReducer(all, { type: 'badges', badges: { s0: false, s1: true, s2: true } })
        expect(out.slice(0, 4).map(s => s.isPr)).toEqual([false, true, false, false])
    })
})

describe('tickAction', () => {
    it('saves a planned set, tries a failed one again, takes a saved one back, and waits for one being saved', () => {
        const planned = sets()
        expect(tickAction(planned[0])).toBe('save')
        const saving = run(planned, save('s0', 1))
        expect(tickAction(saving[0])).toBe('wait')
        expect(tickAction(run(saving, failed('s0', 1))[0])).toBe('save')
        expect(tickAction(run(saving, saved('s0', 1))[0])).toBe('clear')
    })
    it('saves a saved set again once its numbers were changed', () => {
        const changed = run(sets(), save('s0', 1), saved('s0', 1), type('s0', 'reps', '4'))
        expect(tickAction(changed[0])).toBe('save')
        expect(canUndo(changed[0])).toBe(true)
        expect(tickAction(run(changed, { type: 'cancel', id: 's0' })[0])).toBe('clear')
    })
})

describe('firstOpenItem', () => {
    it('is the first lift with a set to do, so he comes back to where he was', () => {
        expect(firstOpenItem(sets())).toBe(0)
        const first = sets().filter(s => s.item === 0)
        const done = Object.fromEntries(first.map((_, i) => [i, { reps: 5, weight: 50 }]))
        expect(firstOpenItem(sets(done))).toBe(1)
        expect(firstOpenItem(sets(allDone()))).toBe(0)
    })
})

describe('reading and stepping numbers', () => {
    const typed = (weight: string, reps: string) => readSet(run(sets(), type('s0', 'weight', weight), type('s0', 'reps', reps))[0])

    it('accepts a comma', () => {
        expect(typed('62,5', '5')).toEqual({ ok: true, reps: 5, weight: 62.5 })
    })
    it('refuses what is not a number, and uses the server\'s limits', () => {
        expect(typed('', '5')).toEqual({ ok: false, error: 'Enter the weight as a number, like 62.5.' })
        expect(typed('60', 'five')).toEqual({ ok: false, error: 'Enter the reps as a whole number.' })
        expect(typed('60', '4.5')).toEqual({ ok: false, error: 'Reps must be a whole number from 0 to 100.' })
        expect(typed('600', '5')).toEqual({ ok: false, error: 'Weight must be between 0 and 500 kg.' })
    })
    it('steps by the plate jump, never under zero, without stray decimals', () => {
        expect(stepText('62,5', 2.5, 60)).toBe('65')
        expect(stepText('61.25', 1.25, 60)).toBe('62.5')
        expect(stepText('1', -2.5, 60)).toBe('0')
        expect(stepText('0.1', 0.2, 60)).toBe('0.3')
    })
    it('an empty or unreadable field steps to the planned number first', () => {
        expect(stepText('', 2.5, 92.5)).toBe('92.5')
        expect(stepText('abc', -1, 5)).toBe('5')
    })
    it('labels a set as it stands', () => {
        expect(setLabel(sets()[4])).toBe('92.5 kg × 5')
        expect(setLabel(setsFromSession(rx, rowsFor(), { correcting: true })[4])).toBe('Not logged')
    })
})

describe('canFinish', () => {
    const done = () => sets(allDone())

    it('refuses while a set is saving or failed', () => {
        const saving = run(done(), save('s0', 1))
        expect(canFinish(saving)).toEqual({ ok: false, reason: 'A set is still being saved. Wait a moment.', item: 0 })
        expect(canFinish(run(saving, failed('s0', 1)))).toEqual({
            ok: false, reason: 'A set is not saved. Tap its tick to try again before you finish.', item: 0,
        })
    })
    it('refuses while a change is typed but not saved', () => {
        const opened = run(done(), open('s0'))
        expect(canFinish(opened)).toEqual({ ok: true, unlogged: 0 })
        expect(canFinish(run(opened, type('s0', 'reps', '4')))).toEqual({
            ok: false, reason: 'You changed a set but did not tick it. Tick it, or undo the change.', item: 0,
        })
    })
    it('allows planned sets to be left, and counts them', () => {
        expect(canFinish(done())).toEqual({ ok: true, unlogged: 0 })
        expect(canFinish(sets({ 0: { reps: 5, weight: 50 } }))).toEqual({ ok: true, unlogged: 14 })
    })
    it('needs at least one logged set, as the server does', () => {
        expect(canFinish(sets())).toEqual({ ok: false, reason: NOTHING_LOGGED })
    })
})

describe('refusal', () => {
    const refused = (all: TrainSet[]) => refusal(true, all)

    it('says nothing until Finish was refused', () => {
        expect(refusal(false, run(sets(), save('s0', 1)))).toBeNull()
    })
    it('a refusal goes when the set it was about is saved', () => {
        const saving = run(sets(), save('s0', 1))
        expect(refused(saving)).toBe('A set is still being saved. Wait a moment.')
        expect(refused(run(saving, saved('s0', 1)))).toBeNull()
    })
    it('a refusal goes when the change is cancelled', () => {
        const changed = run(sets(allDone()), open('s0'), type('s0', 'reps', '4'))
        expect(refused(changed)).toBe('You changed a set but did not tick it. Tick it, or undo the change.')
        expect(refused(run(changed, { type: 'cancel', id: 's0' }))).toBeNull()
    })
    it('follows the sets: from still saving to not saved', () => {
        expect(refused(run(sets(), save('s0', 1), failed('s0', 1)))).toBe('A set is not saved. Tap its tick to try again before you finish.')
    })
})

describe('finishQuestion', () => {
    it('says what happens to lifts whose counting set is missing', () => {
        const logs = allDone()
        for (const i of [11, 12, 13, 14]) delete logs[i]
        expect(finishQuestion(sets(logs))).toBe(
            'You have 4 sets left. Finish anyway? A lift keeps its weight if the set that counts is not done.')
    })
    it('says nothing about weights when every counting set is done, because those lifts still move', () => {
        const logs = allDone()
        delete logs[0]
        expect(finishQuestion(sets(logs))).toBe('You have 1 set left. Finish anyway?')
    })
    it('says nothing about weights on a day that moves none', () => {
        const heavy = rxFor('c')
        expect(finishQuestion(sets({ 0: { reps: 5, weight: 45 } }, heavy))).toBe('You have 17 sets left. Finish anyway?')
    })
    it('asks nothing when all sets are logged', () => {
        expect(finishQuestion(sets(allDone()))).toBeNull()
    })
})

describe('hasUnsavedSets', () => {
    it('is true while a set is saving or failed, and not for planned or saved ones', () => {
        expect(hasUnsavedSets(sets({ 0: { reps: 5, weight: 50 } }))).toBe(false)
        const saving = run(sets(), save('s0', 1))
        expect(hasUnsavedSets(saving)).toBe(true)
        expect(hasUnsavedSets(run(saving, failed('s0', 1)))).toBe(true)
        expect(hasUnsavedSets(run(saving, saved('s0', 1)))).toBe(false)
    })
})

describe('correctionFrom', () => {
    const logged = () => setsFromSession(rx, rowsFor(rx, { 0: { reps: 5, weight: 50 }, 4: { reps: 5, weight: 92.5 } }), { correcting: true })

    it('sends only the sets that changed, a newly logged one included', () => {
        const out = run(logged(), type('s4', 'reps', '3'), type('s5', 'weight', '37,5'), type('s5', 'reps', '5'))
        expect(correctionFrom(out)).toEqual({
            ok: true, changes: [{ id: 's4', reps: 3, weightKg: 92.5 }, { id: 's5', reps: 5, weightKg: 37.5 }],
        })
    })
    it('the same number written another way is not a change', () => {
        expect(correctionFrom(run(logged(), type('s4', 'weight', '92,50')))).toEqual({ ok: true, changes: [] })
    })
    it('names each set it cannot read: half filled in, or emptied', () => {
        const out = correctionFrom(run(logged(), type('s5', 'weight', '40'), type('s0', 'weight', '')))
        expect(out).toEqual({
            ok: false,
            errors: { s0: 'Enter the weight as a number, like 62.5.', s5: 'Enter the reps as a whole number.' },
        })
    })
})
