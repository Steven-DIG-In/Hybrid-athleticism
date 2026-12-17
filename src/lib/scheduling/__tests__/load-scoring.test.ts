// src/lib/scheduling/__tests__/load-scoring.test.ts
import { describe, it, expect } from 'vitest'
import type { WorkoutWithSets } from '@/lib/types/training.types'
import { computeDayLoad, computeWeekLoad, type DayLoadInput } from '../load-scoring'

describe('computeDayLoad — aggregation by calendar date', () => {
    it('sums cns + muscular load for sessions sharing a scheduled_date', () => {
        const sessions: DayLoadInput[] = [
            { scheduled_date: '2026-04-14', training_day: 1, cns_load: 8, muscular_load: 6 },
            { scheduled_date: '2026-04-14', training_day: 2, cns_load: 4, muscular_load: 5 }
        ]
        const result = computeDayLoad(sessions)
        expect(result['2026-04-14']).toEqual({ cns: 12, muscular: 11 })
    })

    it('does not merge sessions with same training_day on different dates', () => {
        const sessions: DayLoadInput[] = [
            { scheduled_date: '2026-04-14', training_day: 1, cns_load: 8, muscular_load: 6 },
            { scheduled_date: '2026-04-15', training_day: 1, cns_load: 4, muscular_load: 5 }
        ]
        const result = computeDayLoad(sessions)
        expect(result['2026-04-14']).toEqual({ cns: 8, muscular: 6 })
        expect(result['2026-04-15']).toEqual({ cns: 4, muscular: 5 })
    })

    it('skips sessions with null scheduled_date', () => {
        const sessions: DayLoadInput[] = [
            { scheduled_date: null, training_day: 1, cns_load: 8, muscular_load: 6 },
            { scheduled_date: '2026-04-14', training_day: 2, cns_load: 4, muscular_load: 5 }
        ]
        const result = computeDayLoad(sessions)
        expect(Object.keys(result)).toEqual(['2026-04-14'])
        expect(result['2026-04-14']).toEqual({ cns: 4, muscular: 5 })
    })

    it('treats missing cns_load and muscular_load as 0', () => {
        const sessions: DayLoadInput[] = [
            { scheduled_date: '2026-04-14', training_day: 1 }
        ]
        const result = computeDayLoad(sessions)
        expect(result['2026-04-14']).toEqual({ cns: 0, muscular: 0 })
    })

    it('returns empty object for empty input', () => {
        expect(computeDayLoad([])).toEqual({})
    })
})

describe('computeWeekLoad', () => {
    const workout = (id: string, scheduled_date: string, modality: string, over: Record<string, unknown> = {}) =>
        ({ id, name: id, scheduled_date, modality, coach_notes: null, exercise_sets: [], is_allocated: true, ...over }) as unknown as WorkoutWithSets
    const squat = { exercise_name: 'Back Squat', muscle_group: 'Quads' }
    const bench = { exercise_name: 'Bench Press', muscle_group: 'Chest' }

    it('adds up each day, leaves out what is not allocated or outside the week, and warns about what meets', () => {
        const heavy = { exercise_sets: [squat, bench] }
        const week = computeWeekLoad([
            workout('lift', '2026-12-14', 'LIFTING', heavy),
            workout('metcon', '2026-12-14', 'METCON'),
            workout('lift 2', '2026-12-15', 'LIFTING', heavy),
            workout('easy run', '2026-12-20', 'CARDIO'),
            workout('loose', '2026-12-16', 'LIFTING', { is_allocated: false }),
            workout('next week', '2026-12-21', 'LIFTING'),
        ], '2026-12-14', '2026-12-20')

        expect(week.map(d => [d.date, d.dayOfWeek, d.totalLoad, d.status, d.conflicts.map(c => c.type)])).toEqual([
            ['2026-12-14', 'Mon', 13, 'overloaded', ['high_cns_stack']],
            ['2026-12-15', 'Tue', 7, 'heavy', ['adjacent_heavy']],
            ['2026-12-16', 'Wed', 0, 'rest', []],
            ['2026-12-17', 'Thu', 0, 'rest', []],
            ['2026-12-18', 'Fri', 0, 'rest', []],
            ['2026-12-19', 'Sat', 0, 'rest', []],
            ['2026-12-20', 'Sun', 2, 'light', []],
        ])
        expect(week[0].sessions.map(s => s.sessionId)).toEqual(['lift', 'metcon'])
        expect(week[1].conflicts[0].sessionIds).toEqual(['lift', 'lift 2'])
    })
})
