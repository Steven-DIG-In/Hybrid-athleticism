import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { ProgramDefinition } from '@/lib/train/format'
import { start } from '@/lib/train/runner'
import { runWalkProgram } from '@/lib/train/__tests__/fixtures/run-walk-program'
import type { TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import {
    currentNumbers,
    progressLine,
    weekLabel,
    dayLabel,
    dropKey,
    dropSentence,
    lastDoneSentence,
    pastLabel,
    queuedSessionLabel,
    restartKey,
    restartQuestion,
    repeatWeekOffer,
    repeatQuestion,
    restartSentence,
    resumeSentence,
    startLabels,
    statusLabel,
    stopQuestion,
} from '../train-home.state'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition

describe('lastDoneSentence', () => {
    it.each([
        [null, '2026-12-16', 'Not started yet.'],
        ['2026-12-16', '2026-12-16', 'Last done today.'],
        ['2026-12-15', '2026-12-16', 'Last done yesterday.'],
        ['2026-12-14', '2026-12-16', 'Last done 2 days ago.'],
        ['2026-11-30', '2026-12-01', 'Last done yesterday.'],
        ['2026-02-27', '2026-03-02', 'Last done 3 days ago.'],
        ['2028-02-28', '2028-03-01', 'Last done 2 days ago.'],
        // Clock changes: 23 and 25 hour days in Europe.
        ['2026-03-28', '2026-03-30', 'Last done 2 days ago.'],
        ['2026-10-24', '2026-10-26', 'Last done 2 days ago.'],
        // A phone that flew west can be a day behind its last session.
        ['2026-12-17', '2026-12-16', 'Last done today.'],
    ])('%s seen on %s', (last, today, sentence) => {
        expect(lastDoneSentence(last, today)).toBe(sentence)
    })
})

describe('startLabels', () => {
    it('what the Start button shows and how it is read aloud, which always begin the same', () => {
        expect(startLabels('Madcow 5x5: A, medium', false)).toEqual({ text: 'Start', spoken: 'Start Madcow 5x5: A, medium' })
        expect(startLabels('Madcow 5x5: A, medium', true)).toEqual({ text: 'Starting...', spoken: 'Starting... Madcow 5x5: A, medium' })
    })
})

describe('queuedSessionLabel', () => {
    it('does not call the interval session the planned one on a day planned as steady', () => {
        expect(queuedSessionLabel(null)).toBe('Show the planned session')
        expect(queuedSessionLabel('steady')).toBe('Show the interval session')
    })
})

describe('offers', () => {
    it('restart', () => {
        expect(restartSentence(24)).toBe('You have not done this for 24 days. Start over at 90% of your last weights?')
    })
    it('drop, with the lift in lower case', () => {
        const drop = { lift: 'squat', name: 'Back Squat', from: 100, to: 80, misses: 3 }
        expect(dropSentence(drop)).toBe('Three misses in a row on back squat. Drop from 100 to 80 kg?')
        expect(dropSentence({ ...drop, misses: 4, from: 62.5 })).toBe('Four misses in a row on back squat. Drop from 62.5 to 80 kg?')
        expect(dropSentence({ ...drop, misses: 12 })).toBe('12 misses in a row on back squat. Drop from 100 to 80 kg?')
    })
    it('a hidden offer is its own: another program, lift or weight shows again', () => {
        expect(restartKey('e1')).not.toBe(restartKey('e2'))
        const drop = { lift: 'squat', name: 'Back Squat', from: 100, to: 80, misses: 3 }
        expect(dropKey('e1', drop)).not.toBe(dropKey('e1', { ...drop, lift: 'bench' }))
        expect(dropKey('e1', drop)).not.toBe(dropKey('e2', drop))
    })
})

describe('resumeSentence', () => {
    const home = (openEnrolmentId: string | null, name: string) => ({
        openEnrolmentId, programs: [{ enrolmentId: 'e1', name }] as TrainHomeProgram[], paused: [],
    })
    it.each(['Madcow 5x5', 'The Pete Plan'])('names %s', name => {
        expect(resumeSentence(home('e1', name))).toBe(
            `${name}: you have a session open. Finish or discard it before you start another.`)
    })
    it('leaves the name out if the program is not in the list', () => {
        expect(resumeSentence(home('gone', 'Madcow 5x5'))).toBe(
            'You have a session open. Finish or discard it before you start another.')
    })
})

describe('pastLabel', () => {
    const past = (startedOn: string, endedOn: string | null) => pastLabel({ name: 'Madcow 5x5', startedOn, endedOn }, '2026-12-16')
    it('gives the dates, with years only when not this year', () => {
        expect(past('2026-11-03', '2026-12-14')).toBe('Madcow 5x5, 3 Nov to 14 Dec')
        expect(past('2025-11-03', '2026-01-14')).toBe('Madcow 5x5, 3 Nov 2025 to 14 Jan')
        expect(past('2025-03-03', '2025-06-14')).toBe('Madcow 5x5, 3 Mar 2025 to 14 Jun 2025')
        expect(past('2026-11-03', null)).toBe('Madcow 5x5, from 3 Nov')
    })
})

describe('program page', () => {
    const loading = { step: 2.5, min: 20 }
    it('lifts: the next top weight, as the bar will show it', () => {
        const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
        state.lifts.bench.next = 77.5
        state.lifts.row.next = 66.25
        expect(currentNumbers({ def: madcow, state, status: 'active', loading }, '2026-12-16')).toEqual({
            note: null,
            rows: [
                { label: 'Back Squat', value: '92.5 kg' },
                { label: 'Bench Press', value: '77.5 kg' },
                { label: 'Barbell Row', value: '65 kg' },
                { label: 'Overhead Press', value: '45 kg' },
                { label: 'Deadlift', value: '112.5 kg' },
            ],
        })
    })
    it('lifts on his plates: an exact 77.5 squat shows as the nearest total he can build (80 kg)', () => {
        const plates = { kind: 'plates' as const, plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: {}, defaultBar: 20 }
        const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
        state.lifts.squat.next = 77.5
        const rows = currentNumbers({ def: madcow, state, status: 'active', loading: plates }, '2026-12-16').rows
        // 80 on the 20 kg bar: 30 a side
        expect(rows[0]).toEqual({ label: 'Back Squat', value: '80 kg', detail: '20 + 10 a side' })
    })
    it('lifts on his plates: a next weight past the heaviest total says where his plates stop', () => {
        const plates = { kind: 'plates' as const, plates: [{ kg: 10, perSide: 1 }], bars: {}, defaultBar: 20 }
        const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
        const rows = currentNumbers({ def: madcow, state, status: 'active', loading: plates }, '2026-12-16').rows
        expect(rows[0]).toEqual({ label: 'Back Squat', value: '40 kg', detail: 'Your plates stop at 40 kg.' })
    })
    it('lifts on the old step loading: no second line', () => {
        const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
        const rows = currentNumbers({ def: madcow, state, status: 'active', loading }, '2026-12-16').rows
        expect(rows.every(r => !('detail' in r))).toBe(true)
    })
    it('lifts: each next weight is rounded on that lift\'s own bar', () => {
        const bars = { kind: 'plates' as const, plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: { press: 15 }, defaultBar: 20 }
        const state = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
        state.lifts.squat.next = 77.5
        state.lifts.press.next = 77.5
        const rows = currentNumbers({ def: madcow, state, status: 'active', loading: bars }, '2026-12-16').rows
        expect(rows.find(r => r.label === 'Back Squat')?.value).toBe('80 kg')
        expect(rows.find(r => r.label === 'Overhead Press')?.value).toBe('77.5 kg')
        expect(rows.find(r => r.label === 'Overhead Press')?.detail).toBe('20 + 10 + 1.25 a side')
    })
    it('rower: a target for each session in the cycle, slowed for time off as on the home screen', () => {
        const state = {
            ...start(pete, { bests: {}, rowed: [{ meters: 10000, seconds: 2400 }] }),
            paces: { 'w1-speed': 110 }, lastSessionOn: '2026-11-28',
        }
        const active = currentNumbers({ def: pete, state, status: 'active', loading }, '2026-12-14')
        expect(active.rows).toHaveLength(6)
        expect(active.rows[0]).toEqual({ label: 'Week 1 speed: 8 x 500 m', value: '1:52.0 per 500 m' })
        expect(active.rows[1].value).toBe('Not set yet')
        expect(active.note).toBe('2 full weeks away, so targets are 2.0 s per 500 m slower.')
        const stopped = currentNumbers({ def: pete, state, status: 'stopped', loading }, '2026-12-14')
        expect(stopped.rows[0].value).toBe('1:50.0 per 500 m')
        expect(stopped.note).toBeNull()
    })
    it('asks before starting over or stopping, and says what really happens', () => {
        expect(restartQuestion(madcow)).toBe('Start over at 90% of your last weights?')
        expect(restartQuestion(pete)).toBe(
            'Start over from the first session? Your targets are cleared. New ones come from the rows you entered at the start, slowed for any full weeks away.')
        expect(stopQuestion('Madcow 5x5')).toBe('Stop Madcow 5x5? Its history stays. You can start it again from the catalogue.')
    })
    it('labels statuses and days', () => {
        expect(['active', 'paused', 'stopped', 'finished'].map(statusLabel)).toEqual(['Active', 'Paused', 'Stopped', 'Finished'])
        expect(dayLabel('2026-10-12', '2026-12-16')).toBe('12 Oct')
        expect(dayLabel('2025-10-12', '2026-12-16')).toBe('12 Oct 2025')
        expect(dayLabel('', '2026-12-16')).toBe('')
    })
})

describe('programs with weeks', () => {
    const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
    const loading = { step: 2.5, min: 20 }
    const fresh = start(c2, { bests: {}, rowed: [] })
    const rx = (week?: number) => ({ cycle: 1, week }) as never

    it('labels the week, else the cycle', () => {
        expect(weekLabel(rx(2), 12)).toBe('Week 2 of 12')
        expect(weekLabel(rx(undefined), null)).toBe('Cycle 1')
        expect(weekLabel(rx(2), null)).toBe('Cycle 1')
    })
    it('says where he is, and when it is over', () => {
        const state = { ...fresh, cursor: 3 }
        expect(progressLine(c2, fresh, 'active')).toBe(`Week 1 of 12. Next: ${c2.sessions[0].name}.`)
        expect(progressLine(c2, state, 'active')).toBe('Week 2 of 12. Next: Week 2: 4 x 4 min.')
        expect(progressLine(c2, { ...state, finished: true }, 'finished')).toBe('Finished all 12 weeks.')
        expect(progressLine(madcow, start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] }), 'active')).toBeNull()
    })
    it('shows the last test and each shape', () => {
        const state = { ...fresh, lastTest: { meters: 2000, seconds: 450 }, shapes: { 't240/r120': { pace: 112.5, reps: 4 } } }
        expect(currentNumbers({ def: c2, state, status: 'active', loading }, '2026-12-16').rows).toEqual([
            { label: '2,000 m test', value: '7:30.0' },
            { label: '4:00 pieces, 2:00 rest', value: '1:52.5 per 500 m' },
        ])
        expect(currentNumbers({ def: c2, state: fresh, status: 'active', loading }, '2026-12-16').rows).toEqual([])
    })
    it('asks before starting over', () => {
        expect(restartQuestion(c2)).toBe('Start over from week 1? Your targets are cleared; your history stays.')
    })
})

describe('a run program never shows lift or rower copy', () => {
    const loading = { step: 2.5, min: 20 }
    const open: ProgramDefinition = {
        ...runWalkProgram,
        weeks: undefined,
        extraByWeek: undefined,
        sessions: runWalkProgram.sessions.map(s => ({ ...s, week: undefined })),
        optional: runWalkProgram.optional.map(s => ({ ...s, week: undefined })),
    }
    it('reaches the cardio numbers, with none of a lift or a pace per 500 m', () => {
        const fresh = start(runWalkProgram, { bests: {}, rowed: [] })
        expect(currentNumbers({ def: runWalkProgram, state: fresh, status: 'active', loading }, '2026-12-19')).toEqual({ note: null, rows: [] })
        const tested = { ...fresh, lastTest: { meters: 5000, seconds: 1500 } }
        const { rows } = currentNumbers({ def: runWalkProgram, state: tested, status: 'active', loading }, '2026-12-19')
        expect(rows).toEqual([{ label: 'Last 5 km', value: '25:00' }])
    })
    it('asks about starting over without weights or rows', () => {
        expect(restartQuestion(runWalkProgram)).toBe('Start over from week 1? Your history stays.')
        expect(restartQuestion(open)).toBe('Start over from the first session? Your history stays.')
    })
    it('offers a restart after time off without weights', () => {
        expect(restartSentence(24, 'run')).toBe('You have not done this for 24 days. Start over from the first session?')
        expect(restartSentence(24, 'rower')).toBe('You have not done this for 24 days. Start over from the first session?')
        expect(restartSentence(24, 'strength')).toBe('You have not done this for 24 days. Start over at 90% of your last weights?')
    })
})

describe('a target 5K on the program page', () => {
    const loading = { step: 2.5, min: 20 }
    it('shows the time and its pace per km first', () => {
        const state = { ...start(runWalkProgram, { bests: {}, rowed: [], targetFiveK: 1680 }), lastTest: { meters: 5000, seconds: 1500 } }
        const { rows } = currentNumbers({ def: runWalkProgram, state, status: 'active', loading }, '2026-12-19')
        expect(rows[0]).toEqual({ label: 'Target 5K', value: '28:00 (5:36 per km)' })
        expect(rows).toHaveLength(2)
    })
    it('shows nothing without one', () => {
        const state = start(runWalkProgram, { bests: {}, rowed: [] })
        expect(currentNumbers({ def: runWalkProgram, state, status: 'active', loading }, '2026-12-19').rows).toEqual([])
    })
})

describe('repeatWeekOffer', () => {
    const sessions = [1, 2].flatMap(week =>
        [1, 2, 3].map(n => ({ ...runWalkProgram.sessions[0], key: `w${week}-r${n}`, name: `W${week} R${n}`, week })))
    const rep = { ...runWalkProgram, weeks: 2, sessions, optional: [], extraByWeek: undefined, repeatWeek: true } as ProgramDefinition
    const page = (over: Record<string, unknown> = {}) => ({
        def: rep, state: { ...start(rep, { bests: {}, rowed: [] }), cursor: 4 }, status: 'active', ...over,
    }) as never
    it('offers the week just worked on', () => {
        expect(repeatWeekOffer(page())).toEqual({ week: 2 })
        expect(repeatWeekOffer(page({ status: 'paused' }))).toEqual({ week: 2 })
    })
    it('offers nothing at the start', () => {
        expect(repeatWeekOffer(page({ state: { ...start(rep, { bests: {}, rowed: [] }), cursor: 0 } }))).toBeNull()
    })
    it('offers nothing once finished or ended', () => {
        expect(repeatWeekOffer(page({ state: { ...start(rep, { bests: {}, rowed: [] }), cursor: 6, finished: true } }))).toBeNull()
        expect(repeatWeekOffer(page({ status: 'finished' }))).toBeNull()
        expect(repeatWeekOffer(page({ status: 'stopped' }))).toBeNull()
    })
    it('offers nothing without the flag, and never for the lifting and rower programs', () => {
        expect(repeatWeekOffer(page({ def: { ...rep, repeatWeek: undefined } }))).toBeNull()
        for (const key of ['madcow-5x5', 'pete-plan', 'concept2-2k-12-week']) {
            const def = getProgram(key) as ProgramDefinition
            expect(def.repeatWeek).toBeUndefined()
            expect(repeatWeekOffer(page({ def, state: { ...start(def, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [{ meters: 10000, seconds: 2400 }] }), cursor: 2 } }))).toBeNull()
        }
    })
    it('words the question', () => {
        expect(repeatQuestion(2)).toBe('Go back to the first run of week 2? Nothing you logged changes.')
    })
})
