import { describe, expect, it } from 'vitest'
import { suggestMaxChanges, type LoggedSet } from '../max-suggestion'

const set = (exercise_name: string, kg: number | null, reps: number | null, rir: number | null = null): LoggedSet => ({
    exercise_name, actual_weight_kg: kg, actual_reps: reps, rir_actual: rir,
})
const maxes = { back_squat: { trainingMaxKg: 100 }, bench_press: { trainingMaxKg: 80 } }

describe('suggestMaxChanges', () => {
    it('suggests a raise when a main-lift set beats the current max', () => {
        // 120 x 3: e1RM 132, TM 118.8 rounds to 119.
        expect(suggestMaxChanges([set('Back Squat', 120, 3)], maxes)).toEqual([{
            exercise: 'Back Squat',
            liftKey: 'back_squat',
            currentKg: 100,
            suggestedKg: 119,
            evidence: { weightKg: 120, reps: 3, rirActual: null },
        }])
    })

    it('counts reps in reserve as extra reps, matching recalibration', () => {
        // 120 x 3 @ RIR 2 estimates as 5 effective reps: e1RM 140, TM 126.
        expect(suggestMaxChanges([set('Back Squat', 120, 3, 2)], maxes)[0].suggestedKg).toBe(126)
    })

    it('keeps only the strongest evidence per lift, across spelling variants', () => {
        const out = suggestMaxChanges([
            set('Squat', 115, 3),
            set('Back Squat', 125, 3),
            set('Barbell Back Squat', 120, 3),
        ], maxes)
        expect(out).toHaveLength(1)
        expect(out[0]).toMatchObject({ exercise: 'Back Squat', suggestedKg: 124 })
    })

    it('never suggests lowering a max after a light day', () => {
        expect(suggestMaxChanges([set('Back Squat', 60, 5, 4)], maxes)).toEqual([])
    })

    it('stays quiet under one 2.5kg jump', () => {
        // 82.5 x 3: e1RM 90.75, TM 81.5, only 1.5kg above the current 80.
        expect(suggestMaxChanges([set('Bench Press', 82.5, 3)], maxes)).toEqual([])
    })

    it('ignores accessories that merely contain a main-lift word', () => {
        expect(suggestMaxChanges([set('Romanian Deadlift', 200, 5), set('Front Squat', 200, 3)], {
            ...maxes, deadlift: { trainingMaxKg: 100 },
        })).toEqual([])
    })

    it('ignores high-rep sets, where the estimate is unreliable', () => {
        expect(suggestMaxChanges([set('Back Squat', 120, 12)], maxes)).toEqual([])
    })

    it('ignores bodyweight sets and unlogged values', () => {
        expect(suggestMaxChanges([set('Back Squat', null, 5), set('Back Squat', 0, 5), set('Back Squat', 120, null)], maxes)).toEqual([])
    })

    it('offers nothing for a lift with no training max to move from', () => {
        expect(suggestMaxChanges([set('Deadlift', 200, 3)], maxes)).toEqual([])
    })
})
