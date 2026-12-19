import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { Prescription, ProgramDefinition } from '@/lib/train/format'
import { prescribe, start } from '@/lib/train/runner'
import { runWalkProgram } from '@/lib/train/__tests__/fixtures/run-walk-program'
import {
    estimateRowMinutes,
    PACE_ERROR,
    outcomeFrom,
    parsePace,
    plannedMinutes,
    plannedSets,
    rowInputFrom,
    sameRow,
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

describe('rower sessions by time and tests', () => {
    const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
    const c2State = start(c2, { bests: {}, rowed: [] })
    const c2Rx = (sessionKey: string) => prescribe(c2, c2State, { sessionKey, variant: 'full', loading })
    const timed = c2Rx('w1-d2')
    const test2k = c2Rx('w1-d1')
    const steady = c2Rx('w1-steady')
    const noEffort = { avgHr: null, rpe: null }
    const typed = (over: Partial<RowLog> = {}): RowLog =>
        ({ kind: 'row', finished: true, avgPace: null, minutes: 0, meters: null, ...noEffort, ...over }) as RowLog

    it('logs timed intervals at the typed average of the work pieces', () => {
        const r = valueOf(timed, typed({ finished: true, avgPace: 112.5, minutes: 22 }))
        expect(r.result).toEqual({ kind: 'cardio', finished: true, avgPace: 112.5, seconds: 1320, meters: 4267 })
        expect(r.cardio).toMatchObject({ cardio_type: 'INTERVALS', duration_minutes: 22, distance_km: 4.267, avg_pace_sec_per_km: 225 })
    })
    it('refuses finished intervals without an average pace', () => {
        expect(errorOf(timed, typed({ minutes: 22 }))).toBe('Enter your average pace.')
    })
    it('refuses in the stated order', () => {
        expect(errorOf(test2k, typed({ finished: undefined as unknown as boolean }))).toBe('Say whether you finished the session.')
        expect(errorOf(test2k, typed({}))).toBe('Enter your time.')
        expect(errorOf(timed, typed({ avgPace: 300, minutes: 22 }))).toBe(PACE_ERROR)
    })
    it('logs a test to the tenth of a second', () => {
        const r = valueOf(test2k, typed({ finished: true, seconds: 450, minutes: 7.5, meters: null }))
        expect(r.result).toEqual({ kind: 'cardio', finished: true, avgPace: 112.5, seconds: 450, meters: 2000 })
        expect(r.cardio).toMatchObject({ cardio_type: 'TEST', duration_minutes: 7.5, distance_km: 2, avg_pace_sec_per_km: 225 })
    })
    it('sets minutes from seconds on the server', () => {
        const r = valueOf(test2k, typed({ seconds: 451.3, minutes: 1 }))
        expect(r.cardio?.duration_minutes).toBe(7.52)
        expect(r.result).toMatchObject({ seconds: 451.3 })
    })
    it('an unfinished test keeps the distance typed', () => {
        const r = valueOf(test2k, typed({ finished: false, seconds: 240, meters: 1000 }))
        expect(r.result).toEqual({ kind: 'cardio', finished: false, avgPace: 120, seconds: 240, meters: 1000 })
    })
    it('a steady row by time needs its distance when finished', () => {
        const byTime = { ...steady, items: [{ kind: 'pieces' as const, sport: 'row' as const, pieces: [{ seconds: 1800, restSec: 0 }], targetPace: null, racePace: null, note: '', why: '' }] }
        expect(errorOf(byTime, typed({ seconds: 1800 }))).toBe('Enter the distance you rowed.')
        const r = valueOf(byTime, typed({ seconds: 1800, meters: 7000 }))
        expect(r.cardio).toMatchObject({ cardio_type: 'STEADY', distance_km: 7 })
    })
    it('a steady row by distance takes the prescribed metres', () => {
        const r = valueOf(steady, typed({ seconds: 1800 }))
        expect(r.result).toMatchObject({ kind: 'cardio', meters: 5000, avgPace: 180 })
        expect(r.cardio?.cardio_type).toBe('STEADY')
    })
    it('plannedMinutes', () => {
        expect(plannedMinutes(timed)).toBe(22)
        expect(plannedMinutes(steady)).toBeNull()
    })
    it.each([
        ['intervals', () => timed, () => typed({ avgPace: 112.5, minutes: 22 })],
        ['unfinished intervals', () => timed, () => typed({ finished: false, minutes: 10, meters: 2000 })],
        ['a test', () => test2k, () => typed({ seconds: 451.3, minutes: 7.52 })],
        ['an unfinished test', () => test2k, () => typed({ finished: false, seconds: 240, minutes: 4, meters: 1000 })],
        ['a steady row', () => steady, () => typed({ seconds: 1800, minutes: 30 })],
    ])('rowInputFrom round-trips %s', (_n, rxOf, inputOf) => {
        const rx = rxOf()
        const input = inputOf()
        const r = valueOf(rx, input)
        const back = rowInputFrom(rx, r.result, r.cardio!)
        expect(sameRow(rx, input, back)).toBe(true)
    })
    it('rowInputFrom leaves out what the app worked out', () => {
        const r = valueOf(test2k, typed({ seconds: 450 }))
        expect(rowInputFrom(test2k, r.result, r.cardio!)).toMatchObject({ finished: true, seconds: 450, avgPace: null, meters: null })
        const t = valueOf(timed, typed({ avgPace: 112.5, minutes: 22 }))
        expect(rowInputFrom(timed, t.result, t.cardio!)).toMatchObject({ avgPace: 112.5, meters: null, minutes: 22 })
    })
})

describe('running sessions', () => {
    const RUN_PACE_ERROR = 'That pace is not realistic. Check the distance and the time.'
    const runState = start(runWalkProgram, { bests: {}, rowed: [] })
    const runRx = (sessionKey: string) => prescribe(runWalkProgram, runState, { sessionKey, variant: 'full', loading })
    const walk = runRx('w1-a')
    const test5k = runRx('w3-test')
    const byDistance = runRx('w1-easy')
    const byTime = runRx('w1-tempo')
    const reps = runRx('w1-reps')
    const typed = (over: Partial<RowLog> = {}): RowLog =>
        ({ kind: 'row', finished: true, avgPace: null, minutes: 0, meters: null, avgHr: null, rpe: null, ...over }) as RowLog

    it('logs a run/walk with its distance and a pace per km', () => {
        const r = valueOf(walk, typed({ minutes: 28.5, meters: 3900 }))
        expect(r.result).toEqual({ kind: 'cardio', finished: true, avgPace: null, seconds: 1710, meters: 3900 })
        expect(r.cardio).toMatchObject({ cardio_type: 'RUN_WALK', duration_minutes: 28.5, distance_km: 3.9, avg_pace_sec_per_km: 438.5 })
    })
    it('a run with no distance has no pace', () => {
        const r = valueOf(walk, typed({ minutes: 28.5 }))
        expect(r.cardio).toMatchObject({ cardio_type: 'RUN_WALK', distance_km: null, avg_pace_sec_per_km: null })
    })
    it('an unfinished run/walk is logged as such', () => {
        const r = valueOf(walk, typed({ finished: false, minutes: 12 }))
        expect(r.result).toMatchObject({ kind: 'cardio', finished: false, meters: null })
    })
    it('refuses a pace outside 150 to 900 seconds per km, and takes the edges', () => {
        expect(errorOf(walk, typed({ minutes: 28.5, meters: 12000 }))).toBe(RUN_PACE_ERROR) // 142.5 s/km
        expect(errorOf(walk, typed({ minutes: 28.5, meters: 1400 }))).toBe(RUN_PACE_ERROR) // 1221 s/km
        expect(errorOf(walk, typed({ minutes: 30, meters: 12000 }))).toBeNull() // 150 s/km
        expect(errorOf(walk, typed({ minutes: 30, meters: 2000 }))).toBeNull() // 900 s/km
        expect(errorOf(walk, typed({ minutes: 30, meters: 12001 }))).toBe(RUN_PACE_ERROR)
    })
    it('a run/walk allows walking: up to 1,200 s/km, but a continuous run stays at 900', () => {
        expect(errorOf(walk, typed({ minutes: 28.5, meters: 1800 }))).toBeNull() // 950 s/km, a slow beginner
        expect(errorOf(walk, typed({ minutes: 30, meters: 1500 }))).toBeNull() // 1200 s/km
        expect(errorOf(walk, typed({ minutes: 30, meters: 1499 }))).toBe(RUN_PACE_ERROR) // 1200.8 s/km
        expect(errorOf(byDistance, typed({ seconds: 1800, meters: 2000 }))).toBeNull() // 900 s/km
        expect(errorOf(byDistance, typed({ seconds: 1800, meters: 1900 }))).toBe(RUN_PACE_ERROR) // 947 s/km
    })
    it('the short version of a run/walk is an easy walk, logged as EASY', () => {
        const short = prescribe(runWalkProgram, runState, { sessionKey: 'w1-a', variant: 'short', loading })
        expect(short.items).toEqual([{ kind: 'easy', minutes: 15, sport: 'walk', why: 'Short version: 15 minutes of brisk walking.' }])
        const r = valueOf(short, typed({ minutes: 15 }))
        expect(r.cardio).toMatchObject({ cardio_type: 'EASY', duration_minutes: 15, avg_pace_sec_per_km: null })
    })
    it('refuses a missing or silly time, and the general checks still hold', () => {
        expect(errorOf(walk, typed({}))).toBe('Minutes must be between 1 and 300.')
        expect(errorOf(walk, typed({ minutes: 28, meters: 50 }))).toBe('The distance must be between 100 and 100,000 m.')
        expect(errorOf(walk, typed({ minutes: 28, avgHr: 10 }))).toBe('Heart rate must be a whole number from 30 to 230.')
        expect(errorOf(byDistance, typed({}))).toBe('Enter your time.')
    })
    it('a finished 5K test takes the prescribed metres, whatever was typed', () => {
        const r = valueOf(test5k, typed({ seconds: 1500, minutes: 25, meters: 4000 }))
        expect(r.result).toEqual({ kind: 'cardio', finished: true, avgPace: null, seconds: 1500, meters: 5000 })
        expect(r.cardio).toMatchObject({ cardio_type: 'TEST', duration_minutes: 25, distance_km: 5, avg_pace_sec_per_km: 300 })
    })
    it('an unfinished test keeps the distance typed, and a race is a RACE', () => {
        const r = valueOf(test5k, typed({ finished: false, seconds: 600, meters: 2000 }))
        expect(r.result).toMatchObject({ finished: false, meters: 2000 })
        expect(r.cardio).toMatchObject({ distance_km: 2, avg_pace_sec_per_km: 300 })
        const race = { ...test5k, items: [{ ...test5k.items[0], label: 'race' as const }] } as Prescription
        expect(valueOf(race, typed({ seconds: 1500 })).cardio?.cardio_type).toBe('RACE')
    })
    it('refuses an unrealistic test time', () => {
        expect(errorOf(test5k, typed({ seconds: 400 }))).toBe(RUN_PACE_ERROR)
    })
    it('a single run by distance: typed metres count, blank ones are the prescribed', () => {
        expect(valueOf(byDistance, typed({ seconds: 900 })).result).toMatchObject({ meters: 3000 })
        const r = valueOf(byDistance, typed({ seconds: 900, meters: 2900 }))
        expect(r.result).toMatchObject({ meters: 2900 })
        expect(r.cardio).toMatchObject({ cardio_type: 'STEADY', distance_km: 2.9, avg_pace_sec_per_km: 310.3 })
    })
    it('a hard single run is TEMPO, and one by time has distance only if typed', () => {
        expect(valueOf(byTime, typed({ seconds: 1200 })).cardio).toMatchObject({ cardio_type: 'TEMPO', distance_km: null, avg_pace_sec_per_km: null })
        expect(valueOf(byTime, typed({ seconds: 1200, meters: 4000 })).cardio).toMatchObject({ cardio_type: 'TEMPO', distance_km: 4, avg_pace_sec_per_km: 300 })
    })
    it('several run pieces are INTERVALS, with no pace asked', () => {
        const r = valueOf(reps, typed({ minutes: 8 }))
        expect(r.cardio).toMatchObject({ cardio_type: 'INTERVALS', duration_minutes: 8, distance_km: null, avg_pace_sec_per_km: null })
        // The minutes hold the rests, so a pace per km would mislead: the distance is kept, the pace is not.
        expect(valueOf(reps, typed({ minutes: 8, meters: 1600 })).cardio).toMatchObject({ distance_km: 1.6, avg_pace_sec_per_km: null })
    })
    it('plannedMinutes of a run/walk is its total', () => {
        expect(plannedMinutes(walk)).toBe(28.5)
    })
    it.each([
        ['a run/walk', () => walk, () => typed({ minutes: 28.5, meters: 3900 })],
        ['a run/walk without distance', () => walk, () => typed({ minutes: 28.5 })],
        ['an unfinished run/walk', () => walk, () => typed({ finished: false, minutes: 12, meters: 1500 })],
        ['a 5K test', () => test5k, () => typed({ seconds: 1503.4, minutes: 25.06 })],
        ['a run by distance', () => byDistance, () => typed({ seconds: 900, minutes: 15, meters: 2900 })],
        ['a run by time', () => byTime, () => typed({ seconds: 1200, minutes: 20 })],
        ['run pieces', () => reps, () => typed({ minutes: 8, meters: 1600 })],
    ])('rowInputFrom round-trips %s', (_n, rxOf, inputOf) => {
        const rx = rxOf()
        const input = inputOf()
        const r = valueOf(rx, input)
        expect(sameRow(rx, input, rowInputFrom(rx, r.result, r.cardio!))).toBe(true)
    })
    it('rowInputFrom keeps the metres of a run by distance, and leaves out a test`s', () => {
        const d = valueOf(byDistance, typed({ seconds: 900, meters: 2900 }))
        expect(rowInputFrom(byDistance, d.result, d.cardio!)).toMatchObject({ meters: 2900, seconds: 900 })
        const t = valueOf(test5k, typed({ seconds: 1500 }))
        expect(rowInputFrom(test5k, t.result, t.cardio!)).toMatchObject({ meters: null, seconds: 1500 })
    })
})
