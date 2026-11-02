import { describe, expect, it } from 'vitest'
import {
    canEndSession,
    filterSuggestions,
    fromServerSets,
    groupByMovement,
    localDateString,
    setsReducer,
    type LocalSet,
} from '../blank-session.state'

const draft = { clientSetId: 'a', exerciseName: 'Squat', reps: 5, weightKg: 100, rir: 2 }
const saved: LocalSet = { ...draft, status: 'saved' }

describe('setsReducer', () => {
    it('shows a set as saving before any network call resolves', () => {
        expect(setsReducer([], { type: 'add', set: draft })).toEqual([{ ...draft, status: 'saving' }])
    })

    it('adopts the stored spelling on save', () => {
        const out = setsReducer([{ ...saved, status: 'saving', exerciseName: 'squat' }], {
            type: 'saved', clientSetId: 'a', exerciseName: 'Squat',
        })
        expect(out[0]).toMatchObject({ exerciseName: 'Squat', status: 'saved' })
    })

    it('keeps a failed set on screen with its values and reason', () => {
        const out = setsReducer([{ ...saved, status: 'saving' }], { type: 'failed', clientSetId: 'a', error: 'network' })
        expect(out).toEqual([{ ...draft, status: 'failed', error: 'network' }])
    })

    it('retries under the same id, so the server can recognise a repeat', () => {
        const out = setsReducer([{ ...saved, status: 'failed', error: 'x' }], { type: 'retry', clientSetId: 'a' })
        expect(out[0]).toMatchObject({ clientSetId: 'a', status: 'saving' })
        expect(out[0].error).toBeUndefined()
    })

    it('removes a set only when told', () => {
        expect(setsReducer([saved], { type: 'removed', clientSetId: 'a' })).toEqual([])
    })
})

describe('fromServerSets', () => {
    it('restores an open session in logged order, using the row id', () => {
        const out = fromServerSets([
            { id: '2', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 100, rir_actual: 1, logged_at: '2026-11-02T18:10:00Z' },
            { id: '1', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 90, rir_actual: null, logged_at: '2026-11-02T18:05:00Z' },
        ])
        expect(out.map(s => s.clientSetId)).toEqual(['1', '2'])
        expect(out[0].status).toBe('saved')
    })
})

describe('groupByMovement', () => {
    it('groups by movement in first-seen order', () => {
        const out = groupByMovement([saved, { ...saved, clientSetId: 'b', exerciseName: 'Row' }, { ...saved, clientSetId: 'c' }])
        expect(out.map(g => [g.name, g.sets.length])).toEqual([['Squat', 2], ['Row', 1]])
    })
})

describe('canEndSession', () => {
    it('allows ending when every set is saved', () => {
        expect(canEndSession([saved])).toEqual({ ok: true })
    })

    it.each<[LocalSet['status']]>([['saving'], ['failed']])('blocks ending with a %s set', status => {
        expect(canEndSession([{ ...saved, status }]).ok).toBe(false)
    })

    it('blocks ending an empty session', () => {
        expect(canEndSession([]).ok).toBe(false)
    })
})

describe('filterSuggestions', () => {
    const list = [{ name: 'Bench Press' }, { name: 'Back Squat' }, { name: 'Incline Bench' }]

    it('matches any part of the name, ignoring case, in recency order', () => {
        expect(filterSuggestions(list, 'BENCH').map(s => s.name)).toEqual(['Bench Press', 'Incline Bench'])
    })

    it('shows the most recent for an empty query, up to the limit', () => {
        expect(filterSuggestions(list, '', 2).map(s => s.name)).toEqual(['Bench Press', 'Back Squat'])
    })

    it('returns nothing for a new movement, which free text still allows', () => {
        expect(filterSuggestions(list, 'sled')).toEqual([])
    })
})

describe('localDateString', () => {
    it('uses local calendar fields, not UTC', () => {
        expect(localDateString(new Date(2026, 10, 2, 0, 30))).toBe('2026-11-02')
    })
})
