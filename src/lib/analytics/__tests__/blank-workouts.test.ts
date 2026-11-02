import { describe, expect, it } from 'vitest'
import { assignBlankToMicrocycles, blockWindow } from '../blank-workouts'

const weeks = [
    { id: 'w2', start_date: '2026-10-08', end_date: '2026-10-14' },
    { id: 'w1', start_date: '2026-10-01', end_date: '2026-10-07' },
]

describe('blockWindow', () => {
    it('spans first start to last end, whatever the order', () => {
        expect(blockWindow(weeks)).toEqual({ start: '2026-10-01', end: '2026-10-14' })
    })

    it('is null for a block with no weeks', () => {
        expect(blockWindow([])).toBeNull()
    })
})

describe('assignBlankToMicrocycles', () => {
    it('places a session in the week holding its date, boundaries included', () => {
        expect(assignBlankToMicrocycles([
            { id: 'a', scheduled_date: '2026-10-07' },
            { id: 'b', scheduled_date: '2026-10-08' },
        ], weeks)).toEqual([
            { id: 'a', microcycle_id: 'w1' },
            { id: 'b', microcycle_id: 'w2' },
        ])
    })

    it('drops a session in a gap between weeks', () => {
        expect(assignBlankToMicrocycles([{ id: 'a', scheduled_date: '2026-12-25' }], weeks)).toEqual([])
    })
})
