import { describe, expect, it, vi } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import { isRealDate } from '@/lib/train/dates'
import { liftKeysOfCatalogue } from '@/lib/train/lift-keys'
import type { Equipment } from '@/lib/train/kit'
import type { ProgramDefinition } from '@/lib/train/format'
import {
    BAR_KG,
    bestFiveRep,
    cleanDays,
    defaultSettings,
    STAYS_FINISHED,
    friendlyTrainError,
    historyFrom,
    loadingFrom,
    normaliseEquipment,
    settingsFromRow,
    validateEquipment,
    validateInputs,
    validateSettings,
} from '../train-programs.helpers'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const concept2 = getProgram('concept2-2k-12-week') as ProgramDefinition
const couch = getProgram('nhs-couch-to-5k') as ProgramDefinition
const squat = madcow.lifts.squat
const press = madcow.lifts.press
const TODAY = '2026-12-16'

const set = (name: string, reps: number, weight: number, loggedAt: string) => ({
    exercise_name: name, actual_reps: reps, actual_weight_kg: weight, logged_at: loggedAt,
})

describe('bestFiveRep', () => {
    it('takes a 5-rep set from 20 days ago at face value', () => {
        const r = bestFiveRep([set('Back Squat', 5, 100, '2026-11-26T10:00:00Z')], squat, TODAY)
        expect(r).toEqual({ weight: 100, older: null })
    })

    it('estimates 5 reps from 90 x 8 and rounds down to 2.5', () => {
        const r = bestFiveRep([set('Back Squat', 8, 90, '2026-12-01T10:00:00Z')], squat, TODAY)
        expect(r.weight).toBe(97.5)
    })

    it('rounds down to the step it is given', () => {
        const r = bestFiveRep([set('Back Squat', 8, 90, '2026-12-01T10:00:00Z')], squat, TODAY, 5)
        expect(r.weight).toBe(95)
    })

    it('on his plates takes the largest total he can build, on that lift bar', () => {
        const plates = { kind: 'plates' as const, plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: {}, defaultBar: 20 }
        // 78.9 kg estimate: 77.5 is not loadable, so 75
        const r = bestFiveRep([set('Back Squat', 5, 78.9, '2026-12-01T10:00:00Z')], squat, TODAY, plates, 'squat')
        expect(r.weight).toBe(75)
        const light = bestFiveRep([set('Back Squat', 5, 10, '2026-12-01T10:00:00Z')], squat, TODAY, plates, 'squat')
        expect(light.weight).toBe(20)
    })

    it('uses the bar of the lift it is asked about: press 77.5, squat 75', () => {
        const bars = { kind: 'plates' as const, plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: { press: 15 }, defaultBar: 20 }
        const press5 = bestFiveRep([set('Overhead Press (Barbell)', 5, 78.9, '2026-12-01T10:00:00Z')], press, TODAY, bars, 'press')
        const squat5 = bestFiveRep([set('Back Squat', 5, 78.9, '2026-12-01T10:00:00Z')], squat, TODAY, bars, 'squat')
        expect(press5.weight).toBe(77.5)
        expect(squat5.weight).toBe(75)
    })

    it('with step loading gives what the plain step gives', () => {
        const r = bestFiveRep([set('Back Squat', 8, 90, '2026-12-01T10:00:00Z')], squat, TODAY, { step: 5, min: 20 }, 'squat')
        expect(r.weight).toBe(95)
    })

    it('with only an old set gives no weight and fills older with its date', () => {
        const r = bestFiveRep([set('Back Squat', 5, 100, '2026-11-06T10:00:00Z')], squat, TODAY)
        expect(r).toEqual({ weight: null, older: { weight: 100, date: '2026-11-06' } })
    })

    it('counts exactly 28 days back and not 29', () => {
        expect(bestFiveRep([set('Back Squat', 5, 100, '2026-11-18T09:00:00Z')], squat, TODAY).weight).toBe(100)
        expect(bestFiveRep([set('Back Squat', 5, 100, '2026-11-17T09:00:00Z')], squat, TODAY).weight).toBeNull()
    })

    it('ignores sets older than a year, and sets dated after today', () => {
        const r = bestFiveRep(
            [set('Back Squat', 5, 100, '2025-12-01T10:00:00Z'), set('Back Squat', 5, 120, '2026-12-20T10:00:00Z')],
            squat, TODAY,
        )
        expect(r).toEqual({ weight: null, older: null })
    })

    it('ignores sets over 10 reps, unfinished sets, zero weight, and other exercises', () => {
        const r = bestFiveRep(
            [
                set('Back Squat', 11, 100, '2026-12-10T10:00:00Z'),
                set('Back Squat (FSL)', 5, 150, '2026-12-10T10:00:00Z'),
                set('Back Squat (Warm-up)', 5, 150, '2026-12-10T10:00:00Z'),
                set('Back Squat', 5, 0, '2026-12-10T10:00:00Z'),
                { exercise_name: 'Back Squat', actual_reps: null, actual_weight_kg: 140, logged_at: '2026-12-10T10:00:00Z' },
                { exercise_name: 'Back Squat', actual_reps: 5, actual_weight_kg: 140, logged_at: null },
                set('Bench Press', 5, 150, '2026-12-10T10:00:00Z'),
            ],
            squat, TODAY,
        )
        expect(r).toEqual({ weight: null, older: null })
    })

    it('reads an alias for the press', () => {
        const r = bestFiveRep([set('Overhead Press (Barbell)', 5, 50, '2026-12-10T10:00:00Z')], press, TODAY)
        expect(r.weight).toBe(50)
    })

    it('counts a set dated one day after today (UTC ahead of the athlete), not two', () => {
        expect(bestFiveRep([set('Back Squat', 5, 100, '2026-12-17T01:00:00Z')], squat, TODAY).weight).toBe(100)
        expect(bestFiveRep([set('Back Squat', 5, 100, '2026-12-18T01:00:00Z')], squat, TODAY).weight).toBeNull()
    })

    it('takes the best of several sets', () => {
        const r = bestFiveRep(
            [set('Back Squat', 5, 100, '2026-12-10T10:00:00Z'), set('Back Squat', 3, 110, '2026-12-11T10:00:00Z')],
            squat, TODAY,
        )
        expect(r.weight).toBe(102.5) // 110 x 3 is about 103.7 for 5, so it beats 100 x 5
    })
})

describe('validateInputs', () => {
    const goodLifts = { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }
    it('accepts good lifting inputs, ignoring extra keys', () => {
        expect(validateInputs(madcow, { bests: { ...goodLifts, curl: 5 }, rowed: [] })).toBeNull()
    })
    it.each([undefined, 0, 19.9, 500.1, NaN, Infinity])('refuses a squat of %s with a sentence naming the lift', (v) => {
        const bests = { ...goodLifts, squat: v as number }
        expect(validateInputs(madcow, { bests, rowed: [] })).toBe(
            'Enter the most you can lift for 5 reps on Back Squat, between 20 and 500 kg.',
        )
    })
    it('allows the bounds 20 and 500', () => {
        expect(validateInputs(madcow, { bests: { ...goodLifts, squat: 20, bench: 500 }, rowed: [] })).toBeNull()
    })

    const piece = (meters: number, seconds: number) => ({ meters, seconds })
    it('accepts a rower with one 10 km piece at 2:00', () => {
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, 2400)] })).toBeNull()
    })
    it('needs one to three pieces', () => {
        expect(validateInputs(pete, { bests: {}, rowed: [] })).toBe('Enter between 1 and 3 recent rows.')
        const four = [1, 2, 3, 4].map(() => piece(5000, 1200))
        expect(validateInputs(pete, { bests: {}, rowed: four })).toBe('Enter between 1 and 3 recent rows.')
    })
    it('answers rows of the wrong type with a sentence', () => {
        for (const rowed of ['10000', 'ab', 5, {}, true]) {
            expect(validateInputs(pete, { bests: {}, rowed: rowed as never })).toBe('Enter between 1 and 3 recent rows.')
        }
        for (const rowed of [[null], [piece(10000, 2400), null], [undefined], ['10000']]) {
            expect(validateInputs(pete, { bests: {}, rowed: rowed as never })).toBe('Each row must be between 500 and 100,000 m.')
        }
    })
    it('needs a piece of 5 km or longer', () => {
        expect(validateInputs(pete, { bests: {}, rowed: [piece(4000, 960), piece(2000, 480)] })).toBe(
            'Add at least one row of 5 km or longer.',
        )
    })
    it('refuses distances outside 500 to 100,000 m and non-finite numbers', () => {
        expect(validateInputs(pete, { bests: {}, rowed: [piece(5000, 1200), piece(400, 90)] })).toBe(
            'Each row must be between 500 and 100,000 m.',
        )
        expect(validateInputs(pete, { bests: {}, rowed: [piece(NaN, 1200)] })).toBe(
            'Each row must be between 500 and 100,000 m.',
        )
    })
    it('refuses paces outside 80 to 240 s per 500 m, naming the distance', () => {
        const msg = 'Check the time for 10,000 m: that pace is not realistic.'
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, 1500)] })).toBe(msg) // 75 s
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, 4900)] })).toBe(msg) // 245 s
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, NaN)] })).toBe(msg)
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, 1600)] })).toBeNull() // 80 s
        expect(validateInputs(pete, { bests: {}, rowed: [piece(10000, 4800)] })).toBeNull() // 240 s
    })
})

describe('settings helpers', () => {
    it('defaults days from available_days, 4 when null, clamped 1 to 7', () => {
        expect(defaultSettings(5).daysPerWeek).toBe(5)
        expect(defaultSettings(null).daysPerWeek).toBe(4)
        expect(defaultSettings(0).daysPerWeek).toBe(1)
        expect(defaultSettings(12).daysPerWeek).toBe(7)
        expect(defaultSettings(3)).toEqual({
            daysPerWeek: 3, levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' }, weightStepKg: 2.5, equipment: null,
        })
    })
    const ok = { daysPerWeek: 4, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 2.5, equipment: null } as const
    it('accepts valid settings', () => {
        expect(validateSettings({ ...ok })).toBeNull()
    })
    it.each([
        [{ daysPerWeek: 0 }, 'Days per week must be a whole number from 1 to 7.'],
        [{ daysPerWeek: 8 }, 'Days per week must be a whole number from 1 to 7.'],
        [{ daysPerWeek: 3.5 }, 'Days per week must be a whole number from 1 to 7.'],
        [{ weightStepKg: 0.4 }, 'The weight step must be between 0.5 and 10 kg.'],
        [{ weightStepKg: 10.5 }, 'The weight step must be between 0.5 and 10 kg.'],
        [{ weightStepKg: NaN }, 'The weight step must be between 0.5 and 10 kg.'],
        [{ levels: { strength: 'expert', rower: 'advanced', run: 'intermediate' } }, 'Choose a level for each kind of training.'],
        [{ levels: { strength: 'beginner' } }, 'Choose a level for each kind of training.'],
    ])('refuses %j', (over, message) => {
        expect(validateSettings({ ...ok, ...over } as never)).toBe(message)
    })
    it('builds the loading from the step and the bar', () => {
        expect(BAR_KG).toBe(20)
        expect(loadingFrom({ ...ok, weightStepKg: 1.25 })).toEqual({ step: 1.25, min: 20 })
    })
})

describe('settingsFromRow', () => {
    it('reads an old row without run as intermediate for running', () => {
        const row = { days_per_week: 4, levels: { strength: 'beginner', rower: 'advanced' }, weight_step_kg: 2.5 }
        expect(settingsFromRow(row).levels).toEqual({ strength: 'beginner', rower: 'advanced', run: 'intermediate' })
    })
})

describe('isRealDate', () => {
    it('accepts real dates only', () => {
        expect(isRealDate('2026-12-16')).toBe(true)
        expect(isRealDate('2026-02-30')).toBe(false)
        expect(isRealDate('2026-1-5')).toBe(false)
        expect(isRealDate('')).toBe(false)
    })
})

describe('historyFrom', () => {
    const e = (program_key: string, status: string, created_at: string) => ({ program_key, status, created_at })
    it('uses the latest enrolment of each program; stopped and finished count', () => {
        expect(historyFrom([
            e('a', 'stopped', '2026-01-01'),
            e('b', 'finished', '2026-02-01'),
        ])).toEqual([
            { programKey: 'a', status: 'stopped' },
            { programKey: 'b', status: 'finished' },
        ])
    })
    it('a program started over reads as not stopped', () => {
        expect(historyFrom([e('a', 'stopped', '2026-01-01'), e('a', 'active', '2026-03-01')])).toEqual([])
        expect(historyFrom([e('a', 'stopped', '2026-01-01'), e('a', 'paused', '2026-03-01')])).toEqual([])
    })
    it('a later stop after an earlier finish reads as stopped, whatever the row order', () => {
        expect(historyFrom([e('a', 'stopped', '2026-03-01'), e('a', 'finished', '2026-01-01')])).toEqual([
            { programKey: 'a', status: 'stopped' },
        ])
    })
})

describe('friendlyTrainError', () => {
    it.each([
        ['enrolment not found', 'That program was not found.'],
        ['enrolment not active', 'That program is not active.'],
        ['enrolment changed', 'Your program changed on another screen. Reload and try again.'],
        ['program already active', 'You already have an active program for this. Reload and try again.'],
        ['session still open', 'Finish or discard your open session first.'],
        ['session not correctable', 'This session can no longer be corrected.'],
        ['session not found', 'That session was not found.'],
    ])('maps %s', (raw, text) => {
        expect(friendlyTrainError(raw)).toBe(text)
    })
    it('maps anything else to a plain sentence and logs the original', () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(friendlyTrainError('relation "x" does not exist')).toBe('Could not save. Try again.')
        expect(spy).toHaveBeenCalledWith(expect.anything(), 'relation "x" does not exist')
        spy.mockRestore()
    })
})

describe('cleanDays', () => {
    it.each([
        ['sorts', [5, 1, 3], [1, 3, 5]],
        ['drops repeats', [3, 1, 3], [1, 3]],
        ['none picked is fine', [], []],
        ['every day', [7, 6, 5, 4, 3, 2, 1], [1, 2, 3, 4, 5, 6, 7]],
    ])('%s', (_, input, days) => {
        expect(cleanDays(input)).toEqual(days)
    })
    it.each([
        [[0]], [[8]], [[1.5]], [[-1]], [[NaN]], [['1']], [[1, null]], [new Array(2)], ['123'], [null], [undefined], [{ 0: 1 }],
    ])('refuses %j', input => {
        expect(cleanDays(input)).toBeNull()
    })
    it('leaves the list it was given as it was', () => {
        const input = [3, 1]
        cleanDays(input)
        expect(input).toEqual([3, 1])
    })
})

describe('a program that ends', () => {
    it('says in plain words why a correction cannot reopen it', () => {
        expect(friendlyTrainError('program stays finished')).toBe(STAYS_FINISHED)
        expect(STAYS_FINISHED).toBe('This session finished the program, so it stays finished.')
    })

    it('Concept2 starts with no rows', () => {
        expect(validateInputs(concept2, { bests: {}, rowed: [] })).toBeNull()
    })

    it('Pete Plan still asks for rows', () => {
        expect(validateInputs(pete, { bests: {}, rowed: [] })).toBe('Enter between 1 and 3 recent rows.')
    })
})

describe('validateInputs and a target 5K', () => {
    const SENTENCE = 'Enter a 5K time between 12:00 and 60:00, like 28:00.'
    const withTarget = (targetFiveK: number | null | undefined) => validateInputs(couch, { bests: {}, rowed: [], targetFiveK })
    it('accepts none', () => {
        expect(withTarget(null)).toBeNull()
        expect(withTarget(undefined)).toBeNull()
    })
    it('accepts 12:00 to 60:00 and 28:00', () => {
        for (const t of [720, 1680, 3600]) expect(withTarget(t)).toBeNull()
    })
    it.each([600, 719, 3601, 0, -5, NaN, Infinity])('refuses %s', (t) => {
        expect(withTarget(t)).toBe(SENTENCE)
    })
    it('refuses a non-number', () => {
        expect(withTarget('1680' as never)).toBe(SENTENCE)
    })
})

const mine: Equipment = {
    bars: [15, 20],
    plates: [{ kg: 1.25, count: 4 }, { kg: 2.5, count: 2 }, { kg: 5, count: 3 }, { kg: 10, count: 4 }, { kg: 20, count: 3 }],
    liftBars: { squat: 20, press: 15 },
}

describe('validateEquipment', () => {
    it('accepts his kit', () => expect(validateEquipment(mine)).toBeNull())
    it('needs a bar', () => expect(validateEquipment({ ...mine, bars: [] })).toBe('Pick at least one bar.'))
    it('refuses a bar that is not offered', () => expect(validateEquipment({ ...mine, bars: [12] })).not.toBeNull())
    it('refuses a plate size that is not offered', () => {
        expect(validateEquipment({ ...mine, plates: [{ kg: 3, count: 2 }] })).not.toBeNull()
    })
    it.each([-1, 21, 1.5, NaN])('refuses a plate count of %s', (count) => {
        expect(validateEquipment({ ...mine, plates: [{ kg: 5, count }] })).toBe('Plate counts are 0 to 20.')
    })
    it('refuses a plate size listed twice', () => {
        expect(validateEquipment({ ...mine, plates: [{ kg: 5, count: 2 }, { kg: 5, count: 4 }] })).toBe('Each plate size once.')
    })
    it('refuses a longer plate list than there are sizes', () => {
        const long = Array.from({ length: 8 }, () => ({ kg: 5, count: 2 }))
        expect(validateEquipment({ ...mine, plates: long })).toBe('Each plate size once.')
    })
    it.each([0, '', false, 'x', 7])('treats %s as not equipment', (bad) => {
        expect(validateEquipment(bad as never)).not.toBeNull()
    })
})

describe('normaliseEquipment', () => {
    it('moves a lift off a bar that is no longer ticked, and fills lifts with none', () => {
        const out = normaliseEquipment({ ...mine, bars: [15], liftBars: { squat: 20 } }, ['squat', 'press'])
        expect(out.liftBars).toEqual({ squat: 15, press: 15 })
    })
    it('keeps a ticked bar, uses 20 when ticked, else the heaviest', () => {
        expect(normaliseEquipment({ ...mine, liftBars: { press: 15 } }, ['press', 'squat']).liftBars).toEqual({ press: 15, squat: 20 })
        expect(normaliseEquipment({ ...mine, bars: [10, 15], liftBars: {} }, ['squat']).liftBars).toEqual({ squat: 15 })
    })
})

describe('liftKeysOfCatalogue', () => {
    it('is the lifting programs lift keys, once each', () => {
        const keys = liftKeysOfCatalogue()
        expect(keys).toEqual(expect.arrayContaining(['squat', 'bench', 'row', 'press', 'deadlift']))
        expect(new Set(keys).size).toBe(keys.length)
    })
})

describe('loadingFrom with equipment', () => {
    const base = { daysPerWeek: 4, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 2.5 } as const
    it('gives plate loading with a pair per side', () => {
        expect(loadingFrom({ ...base, equipment: mine })).toEqual({
            kind: 'plates',
            plates: [{ kg: 1.25, perSide: 2 }, { kg: 2.5, perSide: 1 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 2 }, { kg: 20, perSide: 1 }],
            bars: { squat: 20, press: 15 },
            defaultBar: 20,
        })
    })
    it('default bar is the heaviest when 20 is not ticked', () => {
        const l = loadingFrom({ ...base, equipment: { ...mine, bars: [10, 15] } })
        expect(l).toMatchObject({ defaultBar: 15 })
    })
    it('uses step loading with none saved', () => {
        expect(loadingFrom({ ...base, equipment: null })).toEqual({ step: 2.5, min: 20 })
    })
})

describe('settingsFromRow equipment', () => {
    const row = { days_per_week: 4, levels: {}, weight_step_kg: 2.5 }
    it('reads saved equipment, every other lift on the default bar', () => {
        expect(settingsFromRow({ ...row, equipment: mine }).equipment).toEqual({
            ...mine,
            liftBars: { squat: 20, press: 15, bench: 20, row: 20, deadlift: 20 },
        })
    })
    it('null or missing is null', () => {
        expect(settingsFromRow({ ...row, equipment: null }).equipment).toBeNull()
        expect(settingsFromRow(row).equipment).toBeNull()
    })
    it('reads a stored bar that is not ticked as a ticked one', () => {
        const stored = { bars: [15, 20], plates: [{ kg: 5, count: 2 }], liftBars: { squat: 12, press: 0, bench: 15 } }
        const eq = settingsFromRow({ ...row, equipment: stored }).equipment
        expect(eq?.liftBars.squat).toBe(20)
        expect(eq?.liftBars.press).toBe(20)
        expect(eq?.liftBars.bench).toBe(15)
        expect(loadingFrom(settingsFromRow({ ...row, equipment: stored }))).toMatchObject({ bars: { squat: 20, press: 20, bench: 15 } })
    })
    it('a malformed value is null and logged', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(settingsFromRow({ ...row, equipment: { bars: 'x' } }).equipment).toBeNull()
        expect(err).toHaveBeenCalled()
        err.mockRestore()
    })
})
