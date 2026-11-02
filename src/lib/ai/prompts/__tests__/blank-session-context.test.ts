import { describe, expect, it } from 'vitest'
import { formatRecentBlankSessions, type RecentBlankSession } from '../athlete-history'
import { buildProgrammingUserPrompt, buildSingleSessionUserPrompt } from '../programming'
import { buildRecoveryAssessmentUserPrompt } from '../recovery-coach'

const now = new Date('2026-11-05T12:00:00.000Z')
const lift: RecentBlankSession = {
    date: '2026-11-02', name: 'Blank session', modality: 'LIFTING', durationMinutes: 45,
    movements: [{ name: 'Sled Drag', sets: 3, topWeightKg: 80, totalReps: 30 }],
    cardio: null, score: 7,
}
const run: RecentBlankSession = {
    date: '2026-11-04', name: 'Run', modality: 'CARDIO', durationMinutes: 30, movements: [],
    cardio: { distanceKm: 5, avgHeartRateBpm: null, rpe: 6 }, score: null,
}

const profile = { lifting_experience: 'advanced' }
const programmingCtx = {
    profile, injuries: [], benchmarks: [], recentTraining: [], weekNumber: 2, totalWeeks: 6, isDeload: false,
    targetRir: 2, mesocycleGoal: 'STRENGTH', isBenchmarkDiscovery: false,
}

describe('formatRecentBlankSessions', () => {
    it('renders nothing when there are none', () => {
        expect(formatRecentBlankSessions([], now)).toBeNull()
    })

    it('dates every line and shapes it as completed work', () => {
        const text = formatRecentBlankSessions([lift, run], now)!
        expect(text).toContain('2026-11-02, 3 days ago: Blank session [LIFTING], 45 min — Sled Drag 3 sets, 30 reps, top 80kg (self-history score 7/10)')
        expect(text).toContain('2026-11-04, 1 day ago: Run [CARDIO], 30 min — 5 km, RPE 6')
        expect(text).toContain('COMPLETED')
    })

    it('counts days by calendar date whatever the server timezone', () => {
        const original = process.env.TZ
        try {
            for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'UTC']) {
                process.env.TZ = tz
                expect(formatRecentBlankSessions([lift], now)).toContain('2026-11-02, 3 days ago')
            }
        } finally {
            if (original === undefined) delete process.env.TZ
            else process.env.TZ = original
        }
    })

    it('never renders a target and omits absent heart rate', () => {
        const text = formatRecentBlankSessions([lift, run], now)!
        expect(text).not.toMatch(/target:|targetReps|×0|x0/i)
        expect(text).not.toContain('HR')
    })
})

describe('coach prompts', () => {
    it('reach the weekly programming prompt', () => {
        const text = buildProgrammingUserPrompt({ ...programmingCtx, recentBlankSessions: [lift] } as never, now)
        expect(text).toContain('OFF-PROGRAMME WORK ALREADY COMPLETED')
        expect(text).toContain('Sled Drag')
    })

    it('leave the weekly prompt unchanged when there are none', () => {
        const without = buildProgrammingUserPrompt(programmingCtx as never, now)
        expect(without).not.toContain('OFF-PROGRAMME')
    })

    it('reach the single-session prompt', () => {
        const text = buildSingleSessionUserPrompt({
            ...programmingCtx, recentBlankSessions: [lift], mode: 'add', requestedCategory: 'LIFTING', existingPool: [],
            profile: { ...profile, session_duration_minutes: 60 },
        } as never)
        expect(text).toContain('Sled Drag')
    })

    it('reach the recovery prompt as completed work, never MISSED, with counts untouched', () => {
        const text = buildRecoveryAssessmentUserPrompt({
            profile, previousWeekSessions: [], recentBlankSessions: [lift], mesocycleGoal: 'STRENGTH',
            weekNumber: 2, totalWeeks: 6, targetRir: 2, isDeload: false,
            previousWeekLoadSummary: {
                sessionCount: 4, completedCount: 4, missedCount: 0, totalSpinalLoad: 1, totalCnsLoad: 1,
                totalLowerBodySets: 1, totalUpperBodySets: 1, avgDailyLoad: 1, peakDayLoad: 1,
            },
        } as never)
        expect(text).toContain('Sled Drag')
        expect(text).toContain('4 total, 4 completed, 0 missed')
        expect(text).not.toContain('MISSED')
    })
})
