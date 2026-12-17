import { describe, it, expect } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import { kettlebellProgram } from '@/lib/train/__tests__/fixtures/kettlebell-program'
import { start, prescribe } from '@/lib/train/runner'
import {
    describeIntervals,
    describeDistance,
    describeSession,
    describePrescribed,
    formatRest,
    daysLabel,
    minutesLabel,
    verdictLabel,
    LEVEL_LABELS,
    DOMAIN_LABELS,
    loadErrorSentence,
    safeReturnTo,
} from '../program-text'

const madcow = () => getProgram('madcow-5x5')!
const pete = () => getProgram('pete-plan')!
const sessionOf = (def: ReturnType<typeof madcow>, key: string) =>
    [...def.sessions, ...def.optional].find((s) => s.key === key)!

describe('intervals', () => {
    it('formats rests as m:ss', () => {
        expect(formatRest(210)).toBe('3:30')
        expect(formatRest(90)).toBe('1:30')
        expect(formatRest(300)).toBe('5:00')
    })

    it('groups equal pieces and ignores the empty rest after the last', () => {
        const reps = sessionOf(pete(), 'w1-speed').slots[0]
        if (reps.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(reps.reps)).toEqual(['8 × 500 m, 3:30 rest'])
        const endurance = sessionOf(pete(), 'w1-endurance').slots[0]
        if (endurance.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(endurance.reps)).toEqual(['5 × 1,500 m, 5:00 rest'])
    })

    it('lists a pyramid in order', () => {
        const s = sessionOf(pete(), 'w2-speed').slots[0]
        if (s.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(s.reps)).toEqual([
            '250 m, 1:30 rest',
            '500 m, 3:00 rest',
            '750 m, 4:30 rest',
            '1,000 m, 6:00 rest',
            '750 m, 4:30 rest',
            '500 m, 3:00 rest',
            '250 m',
        ])
    })

    it('lists unequal pieces one by one', () => {
        const s = sessionOf(pete(), 'w3-endurance').slots[0]
        if (s.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(s.reps)).toEqual(['3,000 m, 5:00 rest', '2,500 m, 5:00 rest', '2,000 m'])
    })
})

describe('distance', () => {
    it('gives the range, stroke rate and note', () => {
        const s = sessionOf(pete(), 'steady').slots[0]
        if (s.kind !== 'distance') throw new Error('not distance')
        expect(describeDistance(s)).toEqual([
            '8 to 15 km',
            '22 to 25 strokes a minute',
            'At least 10 seconds per 500 m slower than your endurance intervals.',
        ])
    })

    it('says "or more" with no top end and omits a missing stroke rate', () => {
        const s = sessionOf(pete(), 'hard-distance').slots[0]
        if (s.kind !== 'distance') throw new Error('not distance')
        expect(describeDistance(s)).toEqual(['5 km or more', 'Faster than steady. No set target.'])
    })

    it('writes a half kilometre as 7.5, and equal ends as one number', () => {
        expect(describeDistance({ minMeters: 7500, maxMeters: 7500, strokeRate: null, note: '' })[0]).toBe('7.5 km')
    })
})

describe('ramps and whole sessions', () => {
    it('writes a ramp in words, with each set and its percentage', () => {
        const a = describeSession(madcow(), sessionOf(madcow(), 'a'))
        expect(a.blocks[0].title).toBe("Back Squat: 5 sets of 5, ramping up to this week's weight")
        expect(a.blocks[0].lines).toEqual([
            '50% × 5',
            '62.5% × 5',
            '75% × 5',
            '87.5% × 5',
            "100% × 5 (the set that moves you up)",
        ])
    })

    it('says which weight each set is a share of when a slot mixes them', () => {
        const c = describeSession(madcow(), sessionOf(madcow(), 'c'))
        const squat = c.blocks[0]
        expect(squat.title).toBe("Back Squat: 6 sets, ramping up to this week's weight")
        expect(squat.lines[0]).toBe("50% × 5 of last week's weight")
        expect(squat.lines[4]).toBe("100% × 3 of this week's weight")
    })

    it('works for a program that is not in the catalogue', () => {
        const s = describeSession(kettlebellProgram, kettlebellProgram.sessions[0])
        expect(s.blocks.length).toBeGreaterThan(0)
        for (const b of s.blocks) expect(b.title).toMatch(/^Kettlebell/)
    })

    it('tags hard days and carries the session name', () => {
        const a = describeSession(madcow(), sessionOf(madcow(), 'a'))
        expect(a.name).toBe('A, medium')
        expect(a.hard).toBe(true)
        expect(describeSession(madcow(), sessionOf(madcow(), 'b')).hard).toBe(false)
    })

    it('writes a rower session as intervals', () => {
        const s = describeSession(pete(), sessionOf(pete(), 'w1-speed'))
        expect(s.blocks).toEqual([{ title: null, lines: ['8 × 500 m, 3:30 rest'] }])
    })
})

describe('describePrescribed', () => {
    const LOADING = { step: 2.5, min: 20 }

    it('lists a lift with its weights and marks the top set', () => {
        const def = madcow()
        const state = start(def, { bests: { squat: 85, bench: 60, row: 60, press: 40, deadlift: 100 }, rowed: [] })
        const rx = prescribe(def, state, { variant: 'full', loading: LOADING })
        const text = describePrescribed(rx.items[0])
        expect(text.title).toBe('Back Squat')
        expect(text.lines.at(-1)).toBe('77.5 kg × 5 (top set)')
        expect(text.why).toBe(rx.items[0].why)
    })

    it('gives intervals a target and rests', () => {
        const def = pete()
        const state = start(def, { bests: {}, rowed: [{ meters: 10000, seconds: 2476.9 }] })
        const rx = prescribe(def, state, { variant: 'full', loading: LOADING })
        const text = describePrescribed(rx.items[0])
        expect(text.lines).toEqual(['8 × 500 m, 3:30 rest', 'Target: 2:03.8 per 500 m'])
    })

    it('describes easy rowing and a distance limit', () => {
        expect(describePrescribed({ kind: 'easy', minutes: 15, why: 'w' }).lines).toEqual(['15 minutes, easy'])
        const d = describePrescribed({
            kind: 'distance', minMeters: 8000, maxMeters: 15000, strokeRate: [22, 25], noFasterThan: 132, why: 'w',
        })
        expect(d.lines).toEqual(['8 to 15 km', '22 to 25 strokes a minute', 'No faster than 2:12.0 per 500 m'])
    })
})

describe('card labels', () => {
    it('writes days a week, and a range when core and max differ', () => {
        expect(daysLabel({ coreDaysPerWeek: 3, maxDaysPerWeek: 3 })).toBe('3 days a week')
        expect(daysLabel({ coreDaysPerWeek: 2, maxDaysPerWeek: 6 })).toBe('2 to 6 days a week')
        expect(daysLabel({ coreDaysPerWeek: 1, maxDaysPerWeek: 1 })).toBe('1 day a week')
    })
    it('words minutes, verdicts, levels and domains', () => {
        expect(minutesLabel(60)).toBe('About 60 minutes')
        expect(verdictLabel('recommended')).toBe('Recommended')
        expect(verdictLabel('fits')).toBe('Also fits')
        expect(verdictLabel('not-now')).toBe('Not a fit right now')
        expect(LEVEL_LABELS).toEqual({ beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' })
        expect(DOMAIN_LABELS).toEqual({ strength: 'Strength', rower: 'Rower' })
    })
})

describe('error sentences', () => {
    it('turns a dropped connection into a sentence', () => {
        expect(loadErrorSentence('No connection')).toBe('Could not reach the server. Check your connection and try again.')
    })
    it('passes a real message through', () => {
        expect(loadErrorSentence('Could not save. Try again.')).toBe('Could not save. Try again.')
    })
})

describe('safeReturnTo', () => {
    it('keeps paths inside Train and defaults to /train', () => {
        expect(safeReturnTo('/train/programs/abc')).toBe('/train/programs/abc')
        expect(safeReturnTo('/train')).toBe('/train')
        for (const bad of [undefined, '', 'https://evil.com', '//evil.com', '/dashboard', '/trainer', ['a']]) {
            expect(safeReturnTo(bad as string | undefined)).toBe('/train')
        }
    })
})
