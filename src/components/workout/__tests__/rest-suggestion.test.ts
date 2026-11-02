import { describe, expect, it } from 'vitest'
import { suggestRestSeconds } from '../RestTimer'

// BlankSessionLogger feeds this the reps and RIR of the set just logged. RIR is
// optional there, so a missing RIR has to read as "no information", not as failure.
describe('suggestRestSeconds for a blank-session set', () => {
    it('keeps the 90s default when nothing is known', () => {
        expect(suggestRestSeconds(null, null)).toBe(90)
    })

    it('gives 90s for a typical hypertrophy set with no RIR entered', () => {
        expect(suggestRestSeconds(10, null)).toBe(90)
    })

    it('does not treat a missing RIR as a failure set', () => {
        // RIR 0 is a grinder and earns the long rest; null must not.
        expect(suggestRestSeconds(10, 0)).toBe(180)
        expect(suggestRestSeconds(10, null)).toBe(90)
    })

    it.each<[number, number]>([[3, 180], [5, 180], [6, 120], [8, 120], [9, 90], [12, 90], [13, 60], [20, 60]])(
        'rests by reps when RIR is empty: %i reps -> %is', (reps, seconds) => {
            expect(suggestRestSeconds(reps, null)).toBe(seconds)
        })
})
