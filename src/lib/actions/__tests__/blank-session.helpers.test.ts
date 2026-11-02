import { describe, expect, it } from 'vitest'
import {
    computeBlankCompletion,
    escapeIlike,
    isLocalDate,
    normalizeMovementName,
    parseNumberInput,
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
