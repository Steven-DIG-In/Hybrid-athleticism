import { describe, expect, it } from 'vitest'
import {
    computeBlankCompletion,
    escapeIlike,
    isLocalDate,
    normalizeMovementName,
    parseNumberInput,
    validateSetInput,
} from '../blank-session.helpers'

describe('parseNumberInput', () => {
    it.each([
        ['62.5', 62.5],
        ['62,5', 62.5],
        [' 100 ', 100],
        ['0', 0],
        ['.5', 0.5],
        ['62.', 62],
    ])('reads %s', (raw, expected) => {
        expect(parseNumberInput(raw)).toBe(expected)
    })

    it('reads empty as null, meaning bodyweight', () => {
        expect(parseNumberInput('   ')).toBeNull()
    })

    it.each(['abc', '1,2,3', '6 2', '-5', '1e3'])('rejects %s', raw => {
        expect(parseNumberInput(raw)).toBe('invalid')
    })
})

describe('validateSetInput', () => {
    const input = {
        clientSetId: 'c', workoutId: 'w', exerciseName: 'Squat', actualReps: 5,
        actualWeightKg: 100, rirActual: 2, localDate: '2026-11-02',
    }

    it.each([0, 9, null])('accepts RIR %s', rirActual => {
        expect(validateSetInput({ ...input, rirActual })).toBeNull()
    })

    it.each([9.5, 10, -1, NaN, Infinity, -Infinity])('rejects RIR %s', rirActual => {
        expect(validateSetInput({ ...input, rirActual })).toBe('RIR is out of range')
    })
})

describe('computeBlankCompletion', () => {
    const base = { scheduledDate: '2026-11-02' }

    it('ends at the last logged set, whatever order sets arrive in', () => {
        expect(computeBlankCompletion({
            ...base,
            setLoggedAts: ['2026-11-02T18:50:00.000Z', '2026-11-02T18:00:00.000Z', '2026-11-02T18:10:00.000Z'],
        })).toEqual({
            completedAtIso: '2026-11-02T18:50:00.000Z',
            completedDate: '2026-11-02',
            durationMinutes: 50,
        })
    })

    it('reports at least one minute for a single quick set', () => {
        expect(computeBlankCompletion({ ...base, setLoggedAts: ['2026-11-02T18:00:00.000Z'] }).durationMinutes).toBe(1)
    })
})

describe('small helpers', () => {
    it('normalizes movement names', () => {
        expect(normalizeMovementName('  Back   Squat ')).toBe('Back Squat')
    })

    it('escapes LIKE wildcards', () => {
        expect(escapeIlike('50%_a\\b')).toBe('50\\%\\_a\\\\b')
    })

    it('validates local dates', () => {
        expect(isLocalDate('2026-11-02')).toBe(true)
        expect(isLocalDate('02/11/2026')).toBe(false)
    })
})
