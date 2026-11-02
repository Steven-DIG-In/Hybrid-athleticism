import { describe, expect, it } from 'vitest'
import { completedMaxSuggestions, resolveSessionPage } from '../blank-session.view'

const blank = { source: 'blank', is_completed: true, modality: 'LIFTING' }

describe('resolveSessionPage', () => {
    it('sends a programmed workout to its own route', () => {
        expect(resolveSessionPage({ ...blank, source: 'programmed' }, '1')).toEqual({ kind: 'programmed' })
    })

    it('shows the logger for an open session, whatever the query says', () => {
        expect(resolveSessionPage({ ...blank, is_completed: false }, '1')).toEqual({ kind: 'logger' })
    })

    it('ranks and offers maxes on the arrival from End Protocol', () => {
        expect(resolveSessionPage(blank, '1')).toEqual({ kind: 'completed', autoRank: true, offerMaxes: true })
    })

    it('stays quiet on a normal revisit: no paid call, no declined prompt coming back', () => {
        expect(resolveSessionPage(blank, undefined)).toEqual({ kind: 'completed', autoRank: false, offerMaxes: false })
    })

    it('ranks cardio on the same route but never offers a max', () => {
        expect(resolveSessionPage({ ...blank, modality: 'CARDIO' }, '1'))
            .toEqual({ kind: 'completed', autoRank: true, offerMaxes: false })
    })

    it.each(['0', 'true', '', ['1', '1']])('treats rank=%j as a revisit', rank => {
        expect(resolveSessionPage(blank, rank)).toEqual({ kind: 'completed', autoRank: false, offerMaxes: false })
    })
})

describe('completedMaxSuggestions', () => {
    const set = (over: Record<string, unknown> = {}) => ({
        exercise_name: 'Back Squat', actual_reps: 3, actual_weight_kg: 120, rir_actual: 2,
        logged_at: '2026-11-02T18:40:00.000Z', ...over,
    })
    const bench = set({ exercise_name: 'Bench Press', actual_weight_kg: 100 })
    const maxes = { back_squat: { trainingMaxKg: 100 }, bench_press: { trainingMaxKg: 80 } }

    it('builds a prompt per lift from the saved sets and current maxes', () => {
        expect(completedMaxSuggestions([set(), bench], maxes).map(s => s.liftKey))
            .toEqual(['back_squat', 'bench_press'])
    })

    it('drops an accepted lift by itself and keeps the other', () => {
        const [squat] = completedMaxSuggestions([set()], maxes)
        const afterAccept = { ...maxes, back_squat: { trainingMaxKg: squat.suggestedKg } }
        expect(completedMaxSuggestions([set(), bench], afterAccept).map(s => s.liftKey)).toEqual(['bench_press'])
    })

    it('ignores rows the athlete never logged', () => {
        expect(completedMaxSuggestions([set({ logged_at: null }), set({ actual_reps: null })], maxes)).toEqual([])
    })

    it('asks nothing of a lift with no training max', () => {
        expect(completedMaxSuggestions([set()], {})).toEqual([])
    })
})
