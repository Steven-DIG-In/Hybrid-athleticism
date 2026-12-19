import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { Prescription, ProgramDefinition } from '@/lib/train/format'
import { prescribe, start } from '@/lib/train/runner'
import {
    estimateRowMinutes,
    outcomeFrom,
    parsePace,
    plannedSets,
    resultFromSets,
    sameJson,
    validateSet,
    type LoggedSet,
    type TrainSessionInput,
} from '../train-sessions.helpers'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const loading = { step: 2.5, min: 20 }
const lifter = start(madcow, { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [] })
const rower = start(pete, { bests: {}, rowed: [{ meters: 10000, seconds: 2400 }] })
const lift = (sessionKey: string, variant: 'full' | 'short' = 'full') =>
    prescribe(madcow, lifter, { sessionKey, variant, loading })
const row = (sessionKey: string, variant: 'full' | 'short' = 'full') =>
    prescribe(pete, rower, { sessionKey, variant, loading })

const logged = (exercise_name: string, set_number: number, reps: number | null, weight: number | null): LoggedSet => ({
    exercise_name, set_number, actual_reps: reps, actual_weight_kg: weight,
})
type RowLog = Extract<TrainSessionInput, { kind: 'row' }>
const rowed = (over: Partial<RowLog> = {}): RowLog => ({
    kind: 'row', avgPace: 118, finished: true, minutes: 41, meters: null, avgHr: null, rpe: null, ...over,
})
const errorOf = (rx: Prescription, input: TrainSessionInput, sets: LoggedSet[] = []) => {
    const r = outcomeFrom(rx, input, sets)
    return r.ok ? null : r.error
}
const valueOf = (rx: Prescription, input: TrainSessionInput, sets: LoggedSet[] = []) => {
    const r = outcomeFrom(rx, input, sets)
    if (!r.ok) throw new Error(r.error)
    return r
}

describe('parsePace', () => {
    it('reads m:ss.t, with a comma as a decimal point', () => {
        expect(parsePace('1:57.3')).toBe(117.3)
        expect(parsePace('1:57,3')).toBe(117.3)
        expect(parsePace(' 2:05 ')).toBe(125)
    })
    it('accepts exactly 80 to 240 seconds', () => {
        expect(parsePace('1:20.0')).toBe(80)
        expect(parsePace('4:00.0')).toBe(240)
        expect(parsePace('1:19.9')).toBe('invalid')
        expect(parsePace('4:00.1')).toBe('invalid')
    })
    it.each(['157', '1:75', '0:50', '5:00', '', '1:5', '1:57.35', '-1:57', '1:57.3x'])('refuses %j', bad => {
        expect(parsePace(bad)).toBe('invalid')
    })
})

describe('plannedSets', () => {
    it('numbers from 1 within each exercise and marks the top set', () => {
        const sets = plannedSets(lift('a'))
        expect(sets).toHaveLength(15)
        expect(sets.slice(0, 6).map(s => [s.exerciseName, s.setNumber, s.reps, s.weight, s.progresses])).toEqual([
            ['Back Squat', 1, 5, 45, false],
            ['Back Squat', 2, 5, 57.5, false],
            ['Back Squat', 3, 5, 70, false],
            ['Back Squat', 4, 5, 80, false],
            ['Back Squat', 5, 5, 92.5, true],
            ['Bench Press', 1, 5, 37.5, false],
        ])
    })
    it('keeps counting when an exercise comes up twice', () => {
        const rx = lift('a', 'short')
        const twice = { ...rx, items: [...rx.items, ...rx.items] }
        expect(plannedSets(twice).map(s => s.setNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    })
    it('is empty for a row', () => {
        expect(plannedSets(row('w1-speed'))).toEqual([])
    })
})

describe('resultFromSets', () => {
    it('takes the set with the number of the progressing one, whatever the order', () => {
        const sets = [
            logged('Back Squat', 5, 5, 92.5), logged('Back Squat', 4, 12, 200),
            logged('Bench Press', 5, 3, 75), logged('Bench Press', 1, 5, 37.5),
        ]
        expect(resultFromSets(lift('a'), sets)).toEqual({
            kind: 'lifting',
            tops: { squat: { reps: 5, weight: 92.5 }, bench: { reps: 3, weight: 75 }, row: null },
        })
    })
    it('counts a top set of 0 reps as tried, and one without reps or weight as not done', () => {
        const sets = [logged('Back Squat', 5, 0, 92.5), logged('Bench Press', 5, null, 75), logged('Barbell Row', 5, 5, null)]
        expect(resultFromSets(lift('a'), sets)).toEqual({
            kind: 'lifting', tops: { squat: { reps: 0, weight: 92.5 }, bench: null, row: null },
        })
    })
    it('lists no lift without a top set', () => {
        expect(resultFromSets(lift('c'), [logged('Back Squat', 5, 3, 95)])).toEqual({ kind: 'lifting', tops: {} })
    })
    it('reads the weight back as planned when only the column rounded it', () => {
        const rx = prescribe(madcow, lifter, { sessionKey: 'a', variant: 'short', loading: { step: 0.625, min: 20 } })
        const top = plannedSets(rx)[4]
        const odd = { ...rx, items: rx.items.map(i => i.kind === 'lift'
            ? { ...i, sets: i.sets.map(s => (s.progresses ? { ...s, weight: 91.875 } : s)) } : i) }
        expect(top.weight).toBe(92.5)
        expect(resultFromSets(odd, [logged('Back Squat', 5, 5, 91.88)])).toEqual({
            kind: 'lifting', tops: { squat: { reps: 5, weight: 91.875 } },
        })
        expect(resultFromSets(odd, [logged('Back Squat', 5, 5, 91.5)])).toEqual({
            kind: 'lifting', tops: { squat: { reps: 5, weight: 91.5 } },
        })
    })
})

describe('outcomeFrom: lifting', () => {
    it('needs at least one logged set', () => {
        expect(errorOf(lift('a'), { kind: 'lifting' })).toBe('Log at least one set, or discard this session.')
        expect(errorOf(lift('a'), { kind: 'lifting' }, [logged('Back Squat', 1, null, null)]))
            .toBe('Log at least one set, or discard this session.')
    })
    it('refuses the wrong kind of log', () => {
        expect(errorOf(lift('a'), rowed())).toBe('That log does not match this session.')
        expect(errorOf(row('w1-speed'), { kind: 'lifting' })).toBe('That log does not match this session.')
    })
    it('has no cardio log', () => {
        expect(valueOf(lift('a'), { kind: 'lifting' }, [logged('Back Squat', 1, 5, 45)]).cardio).toBeNull()
    })
})

describe('outcomeFrom: rowing', () => {
    it('finished intervals: the prescribed metres, pace doubled per km', () => {
        expect(valueOf(row('w1-speed'), rowed({ avgPace: 117.3, meters: 3900, avgHr: 165, rpe: 8.5 }))).toEqual({
            ok: true,
            result: { kind: 'intervals', avgPace: 117.3, finished: true },
            cardio: {
                cardio_type: 'INTERVALS', duration_minutes: 41, distance_km: 4, avg_pace_sec_per_km: 234.6,
                avg_heart_rate_bpm: 165, perceived_effort_rpe: 8.5,
            },
        })
    })
    it('finished intervals need a pace; unfinished ones do not', () => {
        expect(errorOf(row('w1-speed'), rowed({ avgPace: null }))).toBe('Enter your average pace.')
        const r = valueOf(row('w1-speed'), rowed({ avgPace: null, finished: false, meters: 2000 }))
        expect(r.result).toEqual({ kind: 'intervals', avgPace: null, finished: false })
        expect(r.cardio).toMatchObject({ distance_km: 2, avg_pace_sec_per_km: null })
        expect(valueOf(row('w1-speed'), rowed({ avgPace: null, finished: false })).cardio).toMatchObject({ distance_km: null })
    })
    it.each(['hard-distance', 'steady'])('%s needs metres and minutes', key => {
        const message = 'Enter the distance and your time.'
        expect(errorOf(row(key), rowed({ avgPace: null, meters: null, minutes: 40 }))).toBe(message)
        expect(errorOf(row(key), rowed({ avgPace: null, meters: 8000, minutes: NaN }))).toBe(message)
        expect(errorOf(row(key), rowed({ avgPace: null, meters: 8000, minutes: 0 }))).toBe(message)
    })
    it('a distance piece works its pace out and ignores one sent with it', () => {
        const r = valueOf(row('hard-distance'), rowed({ avgPace: 999, meters: 10000, minutes: 39 }))
        expect(r.result).toEqual({ kind: 'untimed' })
        expect(r.cardio).toEqual({
            cardio_type: 'HARD_DISTANCE', duration_minutes: 39, distance_km: 10, avg_pace_sec_per_km: 234,
            avg_heart_rate_bpm: null, perceived_effort_rpe: null,
        })
    })
    it('tells steady from hard by the pace limit, not the session key', () => {
        const steady = row('steady')
        const log = rowed({ avgPace: null, meters: 10000, minutes: 45 })
        expect(valueOf(steady, log).cardio?.cardio_type).toBe('STEADY')
        expect(valueOf({ ...steady, sessionKey: 'hard-distance' }, log).cardio?.cardio_type).toBe('STEADY')
        const noLimit = { ...steady, items: steady.items.map(i => (i.kind === 'distance' ? { ...i, noFasterThan: null } : i)) }
        expect(valueOf(noLimit, log).cardio?.cardio_type).toBe('HARD_DISTANCE')
    })
    it('the short version needs only minutes', () => {
        const r = valueOf(row('w1-speed', 'short'), rowed({ avgPace: null, minutes: 15 }))
        expect(r.result).toEqual({ kind: 'untimed' })
        expect(r.cardio).toMatchObject({ cardio_type: 'EASY', duration_minutes: 15, distance_km: null, avg_pace_sec_per_km: null })
    })
    it.each(['false', 'true', 0, 1, null, undefined])('refuses %j as an answer to finished', finished => {
        const message = 'Say whether you finished the session.'
        expect(errorOf(row('w1-speed'), rowed({ finished: finished as never }))).toBe(message)
        expect(errorOf(row('steady'), rowed({ finished: finished as never, meters: 10000, minutes: 45 }))).toBe(message)
    })
    it('rounds as the columns do before working out the pace, so stored values give the same answer', () => {
        const first = valueOf(row('steady'), rowed({ avgPace: null, meters: 8000.4, minutes: 36.337, rpe: 6.04 })).cardio!
        expect(first).toMatchObject({ distance_km: 8, duration_minutes: 36.34, perceived_effort_rpe: 6 })
        expect(valueOf(row('steady'), rowed({ avgPace: null, meters: 8000, minutes: 36.34, rpe: 6 })).cardio).toEqual(first)
    })
    it('refuses an unrealistic pace, typed or worked out', () => {
        const message = 'That pace is not realistic. Use minutes and seconds, like 1:57.3.'
        for (const avgPace of [79.9, 240.1, NaN, -1]) expect(errorOf(row('w1-speed'), rowed({ avgPace }))).toBe(message)
        expect(errorOf(row('w1-speed'), rowed({ avgPace: 500, finished: false }))).toBe(message)
        expect(errorOf(row('steady'), rowed({ avgPace: null, meters: 10000, minutes: 10 }))).toBe(message)
        for (const avgPace of [80, 240]) expect(errorOf(row('w1-speed'), rowed({ avgPace }))).toBeNull()
    })
    it.each([
        [{ minutes: 0.5 }, 'Minutes must be between 1 and 300.'],
        [{ minutes: 301 }, 'Minutes must be between 1 and 300.'],
        [{ minutes: NaN }, 'Minutes must be between 1 and 300.'],
        [{ meters: 99, finished: false }, 'The distance must be between 100 and 100,000 m.'],
        [{ meters: 100_001, finished: false }, 'The distance must be between 100 and 100,000 m.'],
        [{ avgHr: 29 }, 'Heart rate must be a whole number from 30 to 230.'],
        [{ avgHr: 231 }, 'Heart rate must be a whole number from 30 to 230.'],
        [{ avgHr: 150.5 }, 'Heart rate must be a whole number from 30 to 230.'],
        [{ rpe: 0 }, 'Effort must be from 1 to 10.'],
        [{ rpe: 11 }, 'Effort must be from 1 to 10.'],
    ])('refuses %j', (over, message) => {
        expect(errorOf(row('w1-speed'), rowed(over))).toBe(message)
    })
    it.each([{ minutes: 1 }, { minutes: 300 }, { avgHr: 30 }, { avgHr: 230 }, { rpe: 1 }, { rpe: 10 }])('accepts %j', over => {
        expect(errorOf(row('w1-speed'), rowed(over))).toBeNull()
    })
})

describe('estimateRowMinutes', () => {
    it('adds the rests to the work', () => {
        // 4,000 m at 2:00 is 16 min, plus 7 rests of 3:30.
        expect(estimateRowMinutes(row('w1-speed'), 120)).toBe(40.5)
        // 7,500 m at 1:57.3 is 1759.5 s, plus 4 rests of 5:00 = 2959.5 s.
        expect(estimateRowMinutes(row('w1-endurance'), 117.3)).toBe(49.3)
    })
    it('uses the shortest distance of a range, and the minutes of an easy row', () => {
        expect(estimateRowMinutes(row('steady'), 135)).toBe(36)
        expect(estimateRowMinutes(row('w1-speed', 'short'), 120)).toBe(15)
    })
})

describe('validateSet', () => {
    it('takes whole reps 0-100 and 0-500 kg', () => {
        for (const [reps, kg] of [[0, 100], [100, 0], [5, 500], [5, 61.25]]) expect(validateSet(reps, kg)).toBeNull()
        for (const reps of [-1, 101, 4.5, NaN]) expect(validateSet(reps, 100)).toBe('Reps must be a whole number from 0 to 100.')
        for (const kg of [-1, 500.5, NaN, Infinity]) expect(validateSet(5, kg)).toBe('Weight must be between 0 and 500 kg.')
    })
})

describe('sameJson', () => {
    it('ignores key order but not values, missing keys or array order', () => {
        expect(sameJson({ a: 1, b: { c: [1, 2], d: null } }, { b: { d: null, c: [1, 2] }, a: 1 })).toBe(true)
        expect(sameJson({ a: 1 }, { a: 2 })).toBe(false)
        expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false)
        expect(sameJson({ a: undefined }, { b: 1 })).toBe(false)
        expect(sameJson([1, 2], [2, 1])).toBe(false)
        expect(sameJson([], {})).toBe(false)
        expect(sameJson(null, {})).toBe(false)
    })
})
