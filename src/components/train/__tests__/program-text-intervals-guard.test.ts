import { describe, expect, it } from 'vitest'
import { describeIntervals, describePieces } from '../program-text'

describe('describeIntervals stays the same as describePieces for metre pieces', () => {
    const cases: Record<string, { meters: number; restSec: number }[]> = {
        'equal reps': Array.from({ length: 8 }, () => ({ meters: 500, restSec: 210 })),
        pyramid: [500, 1000, 1500, 1000, 500].map((meters) => ({ meters, restSec: 120 })),
        'same size, rest changes': [
            { meters: 500, restSec: 60 },
            { meters: 500, restSec: 90 },
            { meters: 500, restSec: 90 },
        ],
        single: [{ meters: 2000, restSec: 0 }],
    }
    for (const [name, reps] of Object.entries(cases)) {
        it(name, () => expect(describeIntervals(reps)).toEqual(describePieces(reps)))
    }
    it('keeps the old wording', () => {
        expect(describeIntervals(cases.pyramid)).toEqual(['500 m, 2:00 rest', '1,000 m, 2:00 rest', '1,500 m, 2:00 rest', '1,000 m, 2:00 rest', '500 m'])
        expect(describeIntervals(cases.single)).toEqual(['2,000 m'])
    })
})
