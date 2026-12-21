import { describe, expect, it } from 'vitest'
import type { ProgramDefinition } from '@/lib/train/format'
import { prescribe, start } from '@/lib/train/runner'
import { outcomeFrom, rowInputFrom, type RowInput } from '@/lib/actions/train-sessions.helpers'
import { buildRowInput, chooseFinished, correctHint, effectiveMetres, FINISHED_NO, finishedLabel, finishedWords, metresAsked, firstWrongRowField, isRun, paceSentence, rowKind, initialRowFields, rowLogLines, shownMinutes, workedOutPace, type RowFields } from '../row-log.state'
import { higdonIntermediate5k } from '@/lib/train/catalogue/higdon-intermediate-5k'
import { getProgram } from '@/lib/train/catalogue'
import { runWalkProgram } from '@/lib/train/__tests__/fixtures/run-walk-program'

const pete = getProgram('pete-plan', 1) as ProgramDefinition
const state = start(pete, { bests: {}, rowed: [{ meters: 10000, seconds: 2476.9 }] })
const loading = { step: 2.5, min: 20 }
const rx = (sessionKey: string, variant: 'full' | 'short' = 'full') => prescribe(pete, state, { sessionKey, variant, loading })
const intervals = rx('w1-speed')
const steady = rx('steady')
const easy = rx('w1-speed', 'short')

const fields = (p: typeof intervals, over: Partial<RowFields> = {}) => ({ ...initialRowFields(p, null), ...over })
const none = { avgPace: null, meters: null, avgHr: null, rpe: null }

describe('intervals', () => {
    it('starts finished, with nothing typed', () => {
        expect(initialRowFields(intervals, null)).toEqual({
            finished: true, pace: '', minutes: null, meters: '', time: '', hr: '', effort: '',
        })
    })
    it('fills in the minutes once the pace is valid, and follows the pace', () => {
        expect(shownMinutes(intervals, fields(intervals, { pace: '2:0' }))).toBe('')
        expect(shownMinutes(intervals, fields(intervals, { pace: '2:00.0' }))).toBe('40.5')
        expect(shownMinutes(intervals, fields(intervals, { pace: '1:45,0' }))).toBe('38.5')
    })
    it('never overwrites minutes he edited, even when he emptied the field', () => {
        expect(shownMinutes(intervals, fields(intervals, { pace: '2:00.0', minutes: '44' }))).toBe('44')
        expect(shownMinutes(intervals, fields(intervals, { pace: '2:00.0', minutes: '' }))).toBe('')
    })
    it('does not fill in the minutes of a whole session that was not finished', () => {
        const off = fields(intervals, { pace: '2:00.0', finished: false })
        expect(shownMinutes(intervals, off)).toBe('')
        expect(shownMinutes(intervals, { ...off, finished: true })).toBe('40.5')
    })
    it('builds the input', () => {
        expect(buildRowInput(intervals, fields(intervals, { pace: '1:57,3', hr: '152', effort: '7,5' }))).toEqual({
            input: { finished: true, avgPace: 117.3, minutes: 40.1, meters: null, avgHr: 152, rpe: 7.5 },
        })
    })
    it('needs a pace when finished', () => {
        expect(buildRowInput(intervals, fields(intervals, { minutes: '40' }))).toEqual({ errors: { pace: 'Enter your average pace.' } })
    })
    it('takes the pace limits from parsePace', () => {
        const wrong = 'That pace is not realistic. Use minutes and seconds, like 1:57.3.'
        for (const pace of ['0:50.0', '5:00.0', '157']) {
            expect(buildRowInput(intervals, fields(intervals, { pace, minutes: '40' }))).toEqual({ errors: { pace: wrong } })
        }
    })
    it('not finished: the pace is optional and the distance may be given', () => {
        const off = fields(intervals, { finished: false, minutes: '20' })
        expect(buildRowInput(intervals, off)).toEqual({ input: { ...none, finished: false, minutes: 20 } })
        expect(buildRowInput(intervals, { ...off, pace: '2:01.0', meters: '2,500' })).toEqual({
            input: { ...none, finished: false, minutes: 20, avgPace: 121, meters: 2500 },
        })
    })
    it('not finished: minutes cannot be filled in, so they are asked for as well', () => {
        expect(buildRowInput(intervals, fields(intervals, { finished: false, pace: 'x' }))).toEqual({
            errors: {
                pace: 'That pace is not realistic. Use minutes and seconds, like 1:57.3.',
                minutes: 'Minutes must be between 1 and 300.',
            },
        })
    })
    it('a distance typed before switching back to finished is kept but not sent or checked', () => {
        const f = fields(intervals, { pace: '2:00.0', meters: 'abc' })
        expect(buildRowInput(intervals, f)).toEqual({ input: { ...none, finished: true, avgPace: 120, minutes: 40.5 } })
        expect(buildRowInput(intervals, { ...f, finished: false, minutes: '20' })).toEqual({
            errors: { meters: 'The distance must be between 100 and 100,000 m.' },
        })
    })
    it('gives one error for each wrong field at once', () => {
        expect(buildRowInput(intervals, fields(intervals, { pace: 'x', minutes: '0', hr: '20', effort: '11' }))).toEqual({
            errors: {
                pace: 'That pace is not realistic. Use minutes and seconds, like 1:57.3.',
                minutes: 'Minutes must be between 1 and 300.',
                hr: 'Heart rate must be a whole number from 30 to 230.',
                effort: 'Effort must be from 1 to 10.',
            },
        })
    })
})

describe('firstWrongRowField', () => {
    it('is the first one on the screen, not the first one found', () => {
        expect(firstWrongRowField({ effort: 'x', minutes: 'x', pace: 'x' })).toBe('pace')
        expect(firstWrongRowField({ effort: 'x', hr: 'x' })).toBe('hr')
        expect(firstWrongRowField({ time: 'x', meters: 'x' })).toBe('meters')
        expect(firstWrongRowField({})).toBeNull()
    })
})

describe('distance pieces', () => {
    it('works out the pace from metres and time, as m:ss, h:mm:ss or plain minutes', () => {
        const paceFor = (meters: string, time: string) => workedOutPace(steady, fields(steady, { meters, time }))
        expect(paceFor('10000', '41:17')).toBe(123.8)
        expect(paceFor('15,000', '1:02:30')).toBe(125)
        expect(paceFor('10000', '40')).toBe(120)
        expect(paceFor('10000', '')).toBeNull()
        expect(paceFor('', '40')).toBeNull()
    })
    it('sends metres and minutes, never a pace', () => {
        expect(buildRowInput(steady, fields(steady, { meters: '10000', time: '41:17' }))).toEqual({
            input: { ...none, finished: true, meters: 10000, minutes: 41.28 },
        })
    })
    it('needs both, and a pace that can be rowed', () => {
        expect(buildRowInput(steady, fields(steady))).toEqual({
            errors: {
                meters: 'Enter the distance in metres, like 10000.',
                time: 'Enter the time as m:ss, h:mm:ss or plain minutes.',
            },
        })
        expect(buildRowInput(steady, fields(steady, { meters: '10000', time: '10:00' }))).toEqual({
            errors: { time: 'Check the distance and the time: that pace is not realistic.' },
        })
    })
})

describe('easy', () => {
    it('asks for minutes only, starting at the prescribed ones', () => {
        expect(shownMinutes(easy, fields(easy))).toBe('15')
        expect(buildRowInput(easy, fields(easy))).toEqual({ input: { ...none, finished: true, minutes: 15 } })
        expect(buildRowInput(easy, fields(easy, { minutes: '22,5' }))).toEqual({ input: { ...none, finished: true, minutes: 22.5 } })
    })
})

describe('correcting', () => {
    /** Through the server's own rules and back, as a saved session comes. */
    const reopened = (p: typeof intervals, input: RowInput) => {
        const out = outcomeFrom(p, { kind: 'row', ...input }, [])
        if (!out.ok || !out.cardio) throw new Error('refused')
        return initialRowFields(p, rowInputFrom(p, out.result, out.cardio))
    }

    it.each([
        ['finished intervals', intervals, { ...none, finished: true, avgPace: 117.3, minutes: 40.1, avgHr: 150, rpe: 8 }],
        ['intervals with edited minutes', intervals, { ...none, finished: true, avgPace: 117.3, minutes: 52 }],
        ['unfinished intervals', intervals, { ...none, finished: false, minutes: 20, meters: 2500 }],
        ['a distance', steady, { ...none, finished: true, minutes: 41.28, meters: 10000 }],
        ['a long distance', steady, { ...none, finished: true, minutes: 62.5, meters: 15000 }],
        ['an easy row', easy, { ...none, finished: true, minutes: 18 }],
    ])('%s opened and saved untouched sends the same thing', (_, p, input) => {
        expect(buildRowInput(p, reopened(p, input))).toEqual({ input })
    })
    it('minutes that came from the pace still follow it; edited ones do not', () => {
        const auto = reopened(intervals, { ...none, finished: true, avgPace: 120, minutes: 40.5 })
        expect(shownMinutes(intervals, { ...auto, pace: '1:45.0' })).toBe('38.5')
        const edited = reopened(intervals, { ...none, finished: true, avgPace: 120, minutes: 50 })
        expect(shownMinutes(intervals, { ...edited, pace: '1:45.0' })).toBe('50')
    })
    it('shows a time as it would be typed', () => {
        expect(reopened(steady, { ...none, finished: true, minutes: 41.28, meters: 10000 }).time).toBe('41:17')
        expect(reopened(steady, { ...none, finished: true, minutes: 62.5, meters: 15000 }).time).toBe('1:02:30')
    })
})

describe('rowLogLines', () => {
    it('says what was rowed', () => {
        expect(rowLogLines(intervals, { ...none, finished: true, avgPace: 117.3, minutes: 40.1, avgHr: 150, rpe: 8 })).toEqual([
            'Finished every rep', 'Average 1:57.3 per 500 m', '40.1 minutes', 'Heart rate 150', 'Effort 8 of 10',
        ])
        expect(rowLogLines(intervals, { ...none, finished: false, minutes: 20, meters: 2500 })).toEqual([
            'Stopped early', '20 minutes', '2,500 m',
        ])
        expect(rowLogLines(steady, { ...none, finished: true, minutes: 41.28, meters: 10000 })).toEqual([
            '10,000 m in 41:17', 'Average 2:03.8 per 500 m',
        ])
        expect(rowLogLines(easy, { ...none, finished: true, minutes: 1 })).toEqual(['1 minute'])
    })
})

describe('timed pieces and tests', () => {
    const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
    const c2state = start(c2, { bests: {}, rowed: [] })
    const at = (i: number) => prescribe(c2, { ...c2state, cursor: i }, { variant: 'full', loading })
    const test = at(0)
    const timed = at(1)

    it('knows the kinds and the finished labels', () => {
        expect(rowKind(test)).toBe('piece')
        expect(rowKind(timed)).toBe('timed')
        expect(finishedLabel(timed)).toBe('Finished every piece')
        expect(finishedLabel(test)).toBe('Finished the test')
        expect(finishedLabel(intervals)).toBe('Finished every rep')
    })
    it('prefills the minutes of 4 x 4 / 2 with the planned total', () => {
        expect(shownMinutes(timed, fields(timed))).toBe('22')
    })
    it('needs a pace for finished timed pieces', () => {
        const built = buildRowInput(timed, fields(timed))
        expect(built).toHaveProperty('errors.pace')
    })
    it('logs a test by its time only', () => {
        expect(buildRowInput(test, fields(test, { time: '7:30.0' }))).toEqual({
            input: { finished: true, avgPace: null, minutes: 7.5, seconds: 450, meters: null, avgHr: null, rpe: null },
        })
    })
    it('needs a time for a test', () => {
        expect(buildRowInput(test, fields(test))).toHaveProperty('errors.time')
    })
})

describe('running', () => {
    const runState = start(runWalkProgram, { bests: {}, rowed: [] })
    const runRx = (sessionKey: string, variant: 'full' | 'short' = 'full') =>
        prescribe(runWalkProgram, runState, { sessionKey, variant, loading })
    const walk = runRx('w1-a')
    const test5k = runRx('w3-test')
    const byDistance = runRx('w1-easy')
    const byTime = runRx('w1-tempo')
    const reps = runRx('w1-reps')
    const runFields = (p: typeof walk, over: Partial<RowFields> = {}) => ({ ...initialRowFields(p, null), ...over })

    it('knows the kinds and the labels', () => {
        expect([walk, reps, byDistance, byTime, test5k].map(rowKind)).toEqual(['timed', 'timed', 'piece', 'piece', 'piece'])
        expect(finishedLabel(walk)).toBe('Finished the whole session')
        expect(finishedLabel(reps)).toBe('Finished every piece')
        expect(finishedLabel(test5k)).toBe('Finished the test')
        expect([walk, byDistance, runRx('w1-a', 'short'), intervals, steady].map(isRun)).toEqual([true, true, true, false, false])
    })
    it('a run/walk prefills the planned minutes and asks for no pace', () => {
        expect(initialRowFields(walk, null)).toEqual({ finished: true, pace: '', minutes: null, meters: '', time: '', hr: '', effort: '' })
        expect(shownMinutes(walk, runFields(walk))).toBe('28.5')
        expect(buildRowInput(walk, runFields(walk))).toEqual({
            input: { finished: true, avgPace: null, minutes: 28.5, meters: null, avgHr: null, rpe: null },
        })
    })
    it('builds a run/walk with its distance, finished or not', () => {
        expect(buildRowInput(walk, runFields(walk, { minutes: '28:30', meters: '3900' }))).toEqual({
            input: { finished: true, avgPace: null, minutes: 28.5, meters: 3900, avgHr: null, rpe: null },
        })
        expect(buildRowInput(walk, runFields(walk, { finished: false, minutes: '12', meters: '' }))).toEqual({
            input: { finished: false, avgPace: null, minutes: 12, meters: null, avgHr: null, rpe: null },
        })
    })
    it('checks the distance and the pace of a run/walk', () => {
        expect(buildRowInput(walk, runFields(walk, { meters: '50' }))).toHaveProperty('errors.meters')
        expect(buildRowInput(walk, runFields(walk, { meters: '3,9' }))).toHaveProperty('errors.meters')
        expect(buildRowInput(walk, runFields(walk, { meters: '12001', minutes: '30' }))).toEqual({
            errors: { minutes: 'Check the distance and the time: that pace is not realistic.' },
        })
        expect(buildRowInput(walk, runFields(walk, { meters: '12000', minutes: '30' }))).toHaveProperty('input')
    })
    it('a run/walk allows walking: 1,200 s/km is fine, 1,201 is not; a continuous run stays at 900', () => {
        expect(buildRowInput(walk, runFields(walk, { meters: '1800', minutes: '28:30' }))).toHaveProperty('input') // 950
        expect(buildRowInput(walk, runFields(walk, { meters: '1500', minutes: '30' }))).toHaveProperty('input') // 1200
        expect(buildRowInput(walk, runFields(walk, { meters: '1499', minutes: '30' }))).toEqual({
            errors: { minutes: 'Check the distance and the time: that pace is not realistic.' },
        })
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '30:00.0', meters: '2000' }))).toHaveProperty('input') // 900
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '30:00.0', meters: '1900' }))).toHaveProperty('errors.time') // 947
    })
    it('the short version of a run/walk is only minutes, with no rower copy', () => {
        const short = prescribe(runWalkProgram, start(runWalkProgram, { bests: {}, rowed: [] }), { sessionKey: 'w1-a', variant: 'short', loading })
        expect(rowKind(short)).toBe('easy')
        expect(shownMinutes(short, runFields(short))).toBe('15')
        expect(buildRowInput(short, runFields(short))).toMatchObject({ input: { minutes: 15, avgPace: null } })
    })
    it('a run by distance prefills its metres, which stay editable and optional', () => {
        expect(initialRowFields(byDistance, null)).toMatchObject({ meters: '3000', time: '' })
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '15:00.0' }))).toEqual({
            input: { finished: true, avgPace: null, minutes: 15, seconds: 900, meters: 3000, avgHr: null, rpe: null },
        })
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '15:00.0', meters: '2900' }))).toMatchObject({ input: { meters: 2900 } })
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '15:00.0', meters: '' }))).toMatchObject({ input: { meters: null } })
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '' }))).toHaveProperty('errors.time')
    })
    it('a run by time prefills its time and asks for metres only as an option', () => {
        expect(initialRowFields(byTime, null)).toMatchObject({ meters: '', time: '20:00' })
        expect(buildRowInput(byTime, runFields(byTime))).toMatchObject({ input: { seconds: 1200, meters: null } })
        expect(buildRowInput(byTime, runFields(byTime, { meters: '4000' }))).toMatchObject({ input: { meters: 4000 } })
    })
    it('a finished test hides its metres; an unfinished one asks', () => {
        expect(buildRowInput(test5k, runFields(test5k, { time: '25:00.0', meters: '4000' }))).toEqual({
            input: { finished: true, avgPace: null, minutes: 25, seconds: 1500, meters: null, avgHr: null, rpe: null },
        })
        expect(buildRowInput(test5k, runFields(test5k, { finished: false, time: '10:00.0', meters: '2000' }))).toMatchObject({ input: { meters: 2000 } })
        expect(buildRowInput(test5k, runFields(test5k, { time: '6:40.0' }))).toHaveProperty('errors.time')
    })
    it('says the pace per km, never per 500 m', () => {
        expect(paceSentence(walk, runFields(walk, { meters: '3900', minutes: '28:30' }))).toBe('That is 7:18 per km.')
        expect(paceSentence(walk, runFields(walk))).toBeNull()
        expect(paceSentence(test5k, runFields(test5k, { time: '25:00.0' }))).toBe('That is 5:00 per km.')
        expect(paceSentence(byDistance, runFields(byDistance, { time: '15:00.0', meters: '2900' }))).toBe('That is 5:10 per km.')
        expect(paceSentence(steady, runFields(steady, { meters: '10000', time: '41:17' }))).toBe('That is 2:03.8 per 500 m.')
    })
    it('a finished run by distance with its metres cleared counts the prescribed metres, as the server does', () => {
        const cleared = runFields(byDistance, { time: '15:00.0', meters: '' })
        expect(effectiveMetres(byDistance, cleared)).toBe(3000)
        expect(paceSentence(byDistance, cleared)).toBe('That is 5:00 per km.')
        // too slow for the prescribed distance: the form refuses what the server would
        expect(buildRowInput(byDistance, runFields(byDistance, { time: '60:00.0', meters: '' }))).toHaveProperty('errors.time')
        expect(buildRowInput(byDistance, cleared)).toMatchObject({ input: { meters: null } })
    })
    it('an unfinished run, or one by time, has no metres to take for granted', () => {
        expect(effectiveMetres(byDistance, runFields(byDistance, { finished: false, time: '15:00.0', meters: '' }))).toBeNull()
        expect(paceSentence(byDistance, runFields(byDistance, { finished: false, time: '15:00.0', meters: '' }))).toBeNull()
        expect(effectiveMetres(byTime, runFields(byTime, { meters: '' }))).toBeNull()
        expect(effectiveMetres(byDistance, runFields(byDistance, { time: '15:00.0', meters: '2900' }))).toBe(2900)
        expect(effectiveMetres(test5k, runFields(test5k, { time: '25:00.0', meters: '4000' }))).toBe(5000)
        expect(effectiveMetres(test5k, runFields(test5k, { finished: false, time: '10:00.0', meters: '2000' }))).toBe(2000)
    })
    it('says in one place whether the metres are asked', () => {
        expect(metresAsked(byDistance, true)).toBe(true) // a run: always optional
        expect(metresAsked(byTime, true)).toBe(true)
        expect(metresAsked(test5k, true)).toBe(false)
        expect(metresAsked(test5k, false)).toBe(true)
        const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
        const rowTest = prescribe(c2, start(c2, { bests: {}, rowed: [] }), { sessionKey: 'w1-d1', variant: 'full', loading })
        expect(metresAsked(rowTest, true)).toBe(false)
        expect(metresAsked(rowTest, false)).toBe(true)
    })

    describe('400 m repeats', () => {
        const higdon = start(higdonIntermediate5k, { bests: {}, rowed: [], targetFiveK: 1680 })
        const repeats = prescribe(higdonIntermediate5k, higdon, { sessionKey: 'w1-speed', variant: 'full', loading })
        const repFields = (over: Partial<RowFields> = {}) => ({ ...initialRowFields(repeats, null), ...over })
        it('is a timed run with no pace per km, whatever distance is typed', () => {
            expect(rowKind(repeats)).toBe('timed')
            expect(isRun(repeats)).toBe(true)
            expect(paceSentence(repeats, repFields({ minutes: '30', meters: '4000' }))).toBeNull()
        })
        it('does not refuse a distance for its pace, since the recoveries are in the minutes', () => {
            expect(buildRowInput(repeats, repFields({ minutes: '45', meters: '3200' }))).toMatchObject({ input: { minutes: 45, meters: 3200 } })
        })
        it('writes the log without a pace per km', () => {
            const row = { finished: true, avgPace: null, minutes: 30, meters: 4000, avgHr: null, rpe: null }
            expect(rowLogLines(repeats, row)).toEqual(['Finished every piece', '30 minutes', '4 km'])
        })
    })
    it('puts the time before the metres on a piece form', () => {
        expect(firstWrongRowField({ time: 'x', meters: 'x' }, 'piece')).toBe('time')
        expect(firstWrongRowField({ time: 'x', meters: 'x' }, 'distance')).toBe('meters')
    })
    it('corrects a saved run as it was typed', () => {
        const saved = { finished: true, avgPace: null, minutes: 15, seconds: 900, meters: 2900, avgHr: null, rpe: null }
        expect(initialRowFields(byDistance, saved)).toMatchObject({ time: '15:00.0', meters: '2900' })
        const savedWalk = { finished: true, avgPace: null, minutes: 31, meters: 3900, avgHr: null, rpe: null }
        const f = initialRowFields(walk, savedWalk)
        expect(f).toMatchObject({ minutes: '31', meters: '3900' })
    })
    it('labels a single run piece a run, a single row piece a piece', () => {
        expect(finishedLabel(byDistance)).toBe('Finished the whole run')
        expect(finishedLabel(byTime)).toBe('Finished the whole run')
        expect(finishedLabel(test5k)).toBe('Finished the test')
    })
    it('calls a race a race', () => {
        const higdon = getProgram('higdon-intermediate-5k')!
        const race = prescribe(higdon, start(higdon, { bests: {}, rowed: [] }), { sessionKey: 'w8-race', variant: 'full', loading })
        expect(finishedLabel(race)).toBe('Finished the race')
        const base = { avgPace: null, avgHr: null, rpe: null }
        expect(rowLogLines(race, { ...base, finished: false, minutes: 10, seconds: 600, meters: 2000 })[0]).toBe('Stopped early')
    })
    it('writes a finished run in words, per km', () => {
        const base = { avgPace: null, avgHr: null, rpe: null }
        expect(rowLogLines(walk, { ...base, finished: true, minutes: 28.5, meters: 3900 })).toEqual([
            'Finished the whole session', '28.5 minutes', '3.9 km', 'Average 7:18 per km',
        ])
        expect(rowLogLines(walk, { ...base, finished: false, minutes: 12, meters: null })).toEqual([
            'Stopped early', '12 minutes',
        ])
        expect(rowLogLines(test5k, { ...base, finished: true, minutes: 25, seconds: 1500, meters: null })).toEqual([
            'Finished the test', 'Time 25:00.0', '5 km', 'Average 5:00 per km',
        ])
        expect(rowLogLines(byTime, { ...base, finished: true, minutes: 20, seconds: 1200, meters: null })).toEqual([
            'Finished the whole run', 'Time 20:00.0',
        ])
    })
})

describe('the finished question', () => {
    const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
    const c2state = start(c2, { bests: {}, rowed: [] })
    const at = (i: number) => prescribe(c2, { ...c2state, cursor: i }, { variant: 'full', loading })
    const test = at(0)
    const timed = at(1)
    const runState = start(runWalkProgram, { bests: {}, rowed: [] })
    const runRx = (sessionKey: string) => prescribe(runWalkProgram, runState, { sessionKey, variant: 'full', loading })
    const walk = runRx('w1-a')
    const byDistance = runRx('w1-easy')
    const stopped: RowInput = { ...none, finished: false, minutes: 20 }
    const allDone: RowInput = { ...none, finished: true, avgPace: 117.3, minutes: 40 }

    it('asks about the reps by number', () => {
        const n = (intervals.items.find(i => i.kind === 'intervals') as { reps: unknown[] }).reps.length
        expect(finishedWords(intervals).question).toBe(`Did you row all ${n} reps?`)
        expect(finishedWords(intervals).yes).toBe(`Yes, all ${n}`)
    })
    it('asks about timed pieces, a session, a piece, a run and a test', () => {
        expect([finishedWords(timed).question, finishedWords(timed).yes]).toEqual(['Did you finish every piece?', 'Yes, every piece'])
        expect([finishedWords(walk).question, finishedWords(walk).yes]).toEqual(['Did you finish the whole session?', 'Yes, the whole session'])
        expect([finishedWords(byDistance).question, finishedWords(byDistance).yes]).toEqual(['Did you finish the whole run?', 'Yes, the whole run'])
        expect([finishedWords(test).question, finishedWords(test).yes]).toEqual(['Did you finish the 2,000 m test?', 'Yes'])
    })
    it('names a run test or race by its distance in km', () => {
        const higdon = getProgram('higdon-intermediate-5k')!
        const race = prescribe(higdon, start(higdon, { bests: {}, rowed: [] }), { sessionKey: 'w8-race', variant: 'full', loading })
        expect([finishedWords(race).question, finishedWords(race).yes]).toEqual(['Did you finish the 5 km race?', 'Yes'])
        expect(finishedWords(runRx('w3-test')).question).toBe('Did you finish the 5 km test?')
    })
    it('several run pieces (Higdon speed) are every piece, asked and logged the same way', () => {
        const higdon = getProgram('higdon-intermediate-5k')!
        const speed = prescribe(higdon, start(higdon, { bests: {}, rowed: [] }), { sessionKey: 'w1-speed', variant: 'full', loading })
        expect(finishedWords(speed)).toMatchObject({ question: 'Did you finish every piece?', yes: 'Yes, every piece' })
        expect(finishedLabel(speed)).toBe('Finished every piece')
    })
    it('has one fixed way to say no', () => expect(FINISHED_NO).toBe('No, I stopped early'))
    it('says stopped early in the log', () => {
        expect(rowLogLines(intervals, stopped)).toContain('Stopped early')
        expect(rowLogLines(test, { ...stopped, seconds: 1200 })).toContain('Stopped early')
    })
    it('offers Correct only when stopped', () => {
        expect(correctHint(intervals, stopped)).toBe('Rowed them all? Tap Correct to change it.')
        expect(correctHint(timed, stopped)).toBe('Rowed them all? Tap Correct to change it.')
        expect(correctHint(test, stopped)).toBe('Finished it? Tap Correct to change it.')
        expect(correctHint(walk, stopped)).toBe('Finished it? Tap Correct to change it.')
        expect(correctHint(intervals, allDone)).toBeNull()
    })
    it('tapping the chosen answer keeps it', () => {
        const start = fields(intervals)
        expect(start.finished).toBe(true)
        expect(chooseFinished(start, true).finished).toBe(true)
        const no = chooseFinished(start, false)
        expect(no.finished).toBe(false)
        expect(chooseFinished(no, false).finished).toBe(false)
        expect(chooseFinished(no, true).finished).toBe(true)
        expect(chooseFinished(start, false)).toEqual({ ...start, finished: false })
    })
})
