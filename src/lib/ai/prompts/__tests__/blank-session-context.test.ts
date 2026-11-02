import { describe, expect, it } from 'vitest'
import {
    formatRecentBlankSessions, MAX_BLANK_SESSIONS_SHOWN, MAX_MOVEMENTS_PER_BLANK_SESSION,
    type RecentBlankSession,
} from '../athlete-history'
import { buildMesocycleStrategyUserPrompt } from '../head-coach'
import { buildProgrammingUserPrompt, buildSingleSessionUserPrompt } from '../programming'
import { buildRecoveryAssessmentUserPrompt } from '../recovery-coach'
import type { AthleteContextPacket } from '@/lib/types/coach-context'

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

describe('formatRecentBlankSessions bounds', () => {
    const session = (i: number): RecentBlankSession => ({
        ...lift, date: `2026-10-${String(10 + i).padStart(2, '0')}`, name: `Session ${String(i).padStart(2, '0')}`,
    })

    it('keeps the most recent sessions and counts the earlier ones it leaves out', () => {
        const total = MAX_BLANK_SESSIONS_SHOWN + 3
        const text = formatRecentBlankSessions(Array.from({ length: total }, (_, i) => session(i)), now)!
        expect(text.match(/^- /gm)).toHaveLength(MAX_BLANK_SESSIONS_SHOWN)
        expect(text).toContain('3 earlier sessions not shown (2026-10-10 to 2026-10-12)')
        expect(text).toContain(`Session ${total - 1}`)
        expect(text).not.toContain('Session 00')
        expect(text).not.toContain('Session 02')
        expect(text).toContain('Session 03')
    })

    it('says "1 earlier session" in the singular', () => {
        const text = formatRecentBlankSessions(
            Array.from({ length: MAX_BLANK_SESSIONS_SHOWN + 1 }, (_, i) => session(i)), now)!
        expect(text).toContain('1 earlier session not shown (2026-10-10)')
    })

    it('says nothing about earlier sessions when all fit', () => {
        const text = formatRecentBlankSessions([session(0), session(1)], now)!
        expect(text).not.toContain('not shown')
    })

    it('caps the movements on a line, keeping those with the most sets, and counts the rest', () => {
        const movements = Array.from({ length: MAX_MOVEMENTS_PER_BLANK_SESSION + 2 }, (_, i) => (
            { name: `Lift${i}`, sets: i + 1, topWeightKg: 50, totalReps: 10 }
        ))
        const text = formatRecentBlankSessions([{ ...lift, movements }], now)!
        expect(text).toContain('+2 more movements')
        expect(text).toContain(`Lift${MAX_MOVEMENTS_PER_BLANK_SESSION + 1} `)
        expect(text).not.toContain('Lift0 ')
        expect(text).not.toContain('Lift1 ')
    })

    it('clips free-text names so a long one cannot inflate the prompt', () => {
        const text = formatRecentBlankSessions([{
            ...lift, name: 'N'.repeat(500), movements: [{ name: 'Z'.repeat(500), sets: 1, topWeightKg: null, totalReps: 5 }],
        }], now)!
        expect(text).toContain(`${'Z'.repeat(59)}…`)
        expect(text).not.toContain('Z'.repeat(60))
        expect(text).not.toContain('N'.repeat(60))
    })
})

describe('formatRecentBlankSessions wording by reader', () => {
    it('speaks of this week\'s load for the weekly programmer', () => {
        expect(formatRecentBlankSessions([lift], now)).toContain("when setting this week's load")
        expect(formatRecentBlankSessions([lift], now, 'week')).toContain("when setting this week's load")
    })

    it('speaks of recovery, not load-setting, for the recovery coach', () => {
        const text = formatRecentBlankSessions([lift], now, 'recovery')!
        expect(text).toContain('how recovered the athlete is')
        expect(text).not.toContain("this week's load")
        expect(text).toContain('not a missed or partial session')
    })

    it('speaks of the block, not the week, for the head coach', () => {
        const text = formatRecentBlankSessions([lift], now, 'block')!
        expect(text).toContain("this block's domain emphasis")
        expect(text).not.toContain("this week's load")
        expect(text).toContain('not a missed, partial or failed session')
        expect(text).toContain('COMPLETED')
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

describe('head coach strategy prompt', () => {
    function strategyCtx(mode: 'first-block' | 'post-block', extra: Record<string, unknown> = {}) {
        return {
            profile: { equipment_list: [], goal_archetype: 'hybrid_fitness', available_days: 5, session_duration_minutes: 60 },
            totalWeeks: 6, coachingTeam: [{ coach: 'strength', priority: 1 }], injuries: [], benchmarks: [],
            recentTraining: [], pendingPlannerNotes: null, aiContextJson: { mode, archetype: 'hybrid' }, ...extra,
        } as unknown as AthleteContextPacket
    }

    it.each(['first-block', 'post-block'] as const)('shows off-programme work as completed, in %s mode', mode => {
        const text = buildMesocycleStrategyUserPrompt(strategyCtx(mode, { recentBlankSessions: [lift, run] }), now)
        const section = formatRecentBlankSessions([lift, run], now, 'block')!.trimEnd()
        expect(text).toContain(section)
        expect(text).toContain('Sled Drag')
        expect(text).not.toContain("this week's load")
        expect(section).not.toMatch(/target:|targetReps|×0|x0/i)
    })

    it('adds nothing when there is none', () => {
        expect(buildMesocycleStrategyUserPrompt(strategyCtx('post-block'), now)).not.toContain('OFF-PROGRAMME')
        expect(buildMesocycleStrategyUserPrompt(strategyCtx('first-block', { recentBlankSessions: [] }), now))
            .not.toContain('OFF-PROGRAMME')
    })

    it('follows the last block\'s actuals, which count prescribed sessions only', () => {
        const retro = {
            block: { name: 'B6', startDate: '2026-09-23', endDate: '2026-10-20', closedAt: '2026-10-24T05:50:34Z', weekCount: 4 },
            adherence: { overall: { prescribed: 24, completed: 12, missed: 12, pct: 50 }, byCoachDomain: {}, byWeek: [] },
            executionQuality: { byCoachDomain: {} }, recalibrations: [], interventions: [], missedSessions: [],
        }
        const text = buildMesocycleStrategyUserPrompt(
            strategyCtx('post-block', { latestBlockRetrospective: retro, recentBlankSessions: [lift] }), now)
        expect(text.indexOf("LAST BLOCK'S ACTUALS")).toBeGreaterThan(-1)
        expect(text.indexOf('OFF-PROGRAMME WORK ALREADY COMPLETED')).toBeGreaterThan(text.indexOf("LAST BLOCK'S ACTUALS"))
        expect(text).toContain('not part of any adherence figure')
    })
})
