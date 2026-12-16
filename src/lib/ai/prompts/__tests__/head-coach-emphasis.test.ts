import { describe, expect, it } from 'vitest'
import { buildMesocycleStrategySystemPrompt, buildMesocycleStrategyUserPrompt } from '../head-coach'
import type { AthleteContextPacket } from '@/lib/types/coach-context'

// 2026-12-16: the athlete picked a hypertrophy block and got a strength-led one,
// because the onboarding coach ranking was the rule and the wizard choice a "hint".
function prompt(aiContextJson: Record<string, unknown>): string {
    return buildMesocycleStrategyUserPrompt({
        profile: { equipment_list: [], available_days: 5, session_duration_minutes: 60 },
        totalWeeks: 6,
        coachingTeam: [
            { coach: 'strength', priority: 1 },
            { coach: 'endurance', priority: 2 },
            { coach: 'conditioning', priority: 3 },
            { coach: 'hypertrophy', priority: 4 },
        ],
        injuries: [], benchmarks: [], recentTraining: [], pendingPlannerNotes: null, aiContextJson,
    } as unknown as AthleteContextPacket)
}

describe('head-coach strategy — block choice vs onboarding ranking', () => {
    it('ranks coaches by the sessions requested for this block', () => {
        const p = prompt({ archetype: 'hypertrophy' })
        expect(p).toContain('  1. hypertrophy\n  2. strength\n  3. conditioning\n')
    })

    it('leaves coaches with zero requested sessions out of the ranking', () => {
        const p = prompt({ archetype: 'hypertrophy' })
        expect(p).not.toContain('. endurance')
        expect(p).toContain('endurance: 0 sessions/week')
    })

    it('breaks ties with the onboarding ranking', () => {
        const p = prompt({
            archetype: 'custom',
            customCounts: { hypertrophy: 2, strength: 2, conditioning: 1, endurance: 1, mobility: 0, recovery: 0 },
        })
        expect(p).toContain('  1. strength\n  2. hypertrophy\n  3. endurance\n  4. conditioning\n')
    })

    it('keeps the onboarding ranking when the block has no requested counts', () => {
        expect(prompt({})).toContain('  1. strength\n  2. endurance\n  3. conditioning\n  4. hypertrophy\n')
    })

    it('treats the request as binding, not as a hint', () => {
        const p = prompt({ archetype: 'hypertrophy' })
        expect(p).not.toContain('Use this as a hint')
        expect(p).toContain('A coach requested at 0 stays at 0')
        expect(buildMesocycleStrategySystemPrompt()).toContain('requested session counts')
    })
})
