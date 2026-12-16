/**
 * Head Coach Prompt Builders
 *
 * The Head Coach is the strategic coordinator — the Hybrid Mediator.
 * It does NOT generate individual sessions. It produces:
 *
 * 1. MesocycleStrategy (Pipeline A Step 1) — the overarching plan
 * 2. Program Assembly validation (Pipeline A Step 3) — merge + conflict check
 * 3. AdjustmentDirective (Pipeline B Step 3) — targeted modification orders
 */

import { formatInjuries, formatRecentBlankSessions, formatRecentTraining } from './athlete-history'
import {
    HYBRID_MEDIATOR_IDENTITY,
    TRAINING_PHILOSOPHY,
    JSON_RESPONSE_RULES,
    SHARED_DEFINITIONS,
} from './system'
import {
    MESOCYCLE_STRATEGY_SCHEMA_TEXT,
    ADJUSTMENT_DIRECTIVE_SCHEMA_TEXT,
} from '../schemas/week-brief'
import type { AthleteContextPacket, CoachingTeamEntry } from '@/lib/types/coach-context'
import type { RecoveryAssessmentValidated } from '../schemas/week-brief'
import { ARCHETYPE_DEFAULTS, type Archetype } from '@/lib/wizard/archetypes'
import { CONDITIONING_TYPES } from '../schemas/programming'
import type { MainLiftKey } from '@/lib/training/exercise-key'

// ─── Head Coach Identity ────────────────────────────────────────────────────

const HEAD_COACH_IDENTITY = `You are the Head Coach for the Hybrid Athleticism platform — the strategic coordinator of a multi-coach training staff.

You do NOT generate individual sessions or exercises. You are the architect. Your job is to:
1. Design the mesocycle strategy — block emphasis, domain allocation, deload timing
2. Allocate fatigue budget across domains based on the athlete's coaching team priority ranking
3. Manage cross-domain interference — ensure coaches don't step on each other's recovery
4. Issue adjustment directives when the Recovery Coach flags concerns

You think in SYSTEMS, not movements:
- Spinal loading: squats, deadlifts, rucking, rowing share the same recovery pool
- CNS demand: heavy singles, max sprints, competition-style conditioning
- Joint stress: running volume (knees/ankles), overhead pressing (shoulders)
- Eccentric damage: long downhill runs, heavy negatives, new movements

${SHARED_DEFINITIONS}`

// ─── Mesocycle Strategy (Pipeline A Step 1) ─────────────────────────────────

const MAIN_LIFTS: readonly MainLiftKey[] = ['back_squat', 'bench_press', 'deadlift', 'overhead_press']

export function buildMesocycleStrategySystemPrompt(): string {
    return `${HEAD_COACH_IDENTITY}

${TRAINING_PHILOSOPHY}

YOUR ROLE IN THIS INTERACTION: MESOCYCLE STRATEGIST.

You are designing a multi-week training block for a hybrid athlete. The athlete has selected their coaching team and ranked them by priority. Your job is to produce a MesocycleStrategy that tells each domain coach:
- How many sessions per week they are responsible for
- What their load budget is (1-10)
- What percentage of the total recovery budget they get
- What constraints they must respect (interference management)
- What methodology to use (based on athlete preferences + experience level)

PRIORITY RANKING RULES:
- The athlete's coaching team is ranked for THIS block. Priority 1 leads the block and gets the most recovery budget.
- When the athlete gives requested session counts, those counts decide how many sessions each coach gets and the ranking follows from them. Never trade one coach's requested sessions for another's.
- Priority 1: ~40-50% of recovery budget
- Priority 2: ~25-35% of recovery budget
- Priority 3: ~15-25% of recovery budget
- Mobility is always active (primers, plus 1 session/week unless the athlete requested a different count) and does NOT count against the fatigue budget.
- Recovery Coach is always active but is advisory, not in the fatigue budget.

FATIGUE BUDGET ALLOCATION:
- Total budget is 100%. Distribute across active domain coaches.
- The sum of weeklyFatigueBudget across domainAllocations must equal 100 (excluding mobility).
- Higher priority = more budget = more volume/intensity latitude.

DELOAD PLANNING:
- Plan a deload every 3-5 weeks (shorter for beginners, longer for advanced).
- The deload week should reduce volume by ~40% and intensity across all domains.

INTERFERENCE MANAGEMENT:
- Heavy lower body strength and long runs/rucks should not be on adjacent days.
- High-CNS conditioning and heavy lifting should not be on the same day.
- Endurance volume should not compromise strength recovery for spinal loading movements.
- State these as explicit constraints in each domain's allocation.

METHODOLOGY DIRECTIVE RULES:
- Directives express INTENT — the weekly generator owns implementation. Anything concrete you write (a workout format, an example workout, a named movement pool) will be reproduced verbatim every single week of the block, so never include literal example workouts in any directive.
- For conditioning specifically: specify energy system targets, weekly dose (duration ranges), intensity ceilings, and recovery constraints — but do NOT prescribe specific workout formats (${CONDITIONING_TYPES.join(', ')}). The weekly generator rotates formats for variety; pinning a format here locks the athlete into the same workout for the whole block.
- Movement/equipment constraints for recovery reasons (e.g. "low eccentric load near heavy lifting days") belong in constraints, phrased as the reason plus the property to preserve — not as a fixed 2-3 item equipment list to use every week.

RESPONSE SCHEMA:
${MESOCYCLE_STRATEGY_SCHEMA_TEXT}

${JSON_RESPONSE_RULES}`
}

/**
 * The onboarding ranking is a standing preference; the wizard's session counts are
 * the athlete's answer for this block. Counts lead, the standing ranking breaks ties.
 */
function rankTeamForBlock(
    team: CoachingTeamEntry[],
    counts: Record<string, number> | null,
): CoachingTeamEntry[] {
    const standing = [...team].sort((a, b) => a.priority - b.priority)
    if (!counts) return standing
    return standing
        .filter(t => (counts[t.coach] ?? 0) > 0)
        .sort((a, b) => counts[b.coach] - counts[a.coach])
}

export function buildMesocycleStrategyUserPrompt(ctx: AthleteContextPacket, now: Date = new Date()): string {
    const { profile, coachingTeam, injuries, benchmarks, recentTraining } = ctx

    // Read wizard input from ai_context_json (set by createBlockShell). Spliced by runHeadCoachStrategy before passing ctx.
    const aiCtx = ((ctx as unknown) as {
        aiContextJson?: {
            archetype?: Archetype
            customCounts?: Record<string, number> | null
            carryover?: { daysPerWeek: number; sessionMinutes: number; warmupMinutes: number; cooldownMinutes: number; freeText: string }
            mode?: 'first-block' | 'post-block'
        }
    }).aiContextJson
    const requestedCounts: Record<string, number> | null = aiCtx?.archetype
        ? aiCtx.customCounts ?? (aiCtx.archetype !== 'custom' ? ARCHETYPE_DEFAULTS[aiCtx.archetype] : null)
        : null

    const teamStr = rankTeamForBlock(coachingTeam, requestedCounts)
        .map((t, i) => `  ${i + 1}. ${t.coach}`)
        .join('\n')

    const experienceStr = [
        `Lifting: ${profile.lifting_experience ?? 'unknown'}`,
        `Running: ${profile.running_experience ?? 'unknown'}`,
        `Conditioning: ${profile.conditioning_experience ?? 'unknown'}`,
        profile.rucking_experience ? `Rucking: ${profile.rucking_experience}` : null,
        profile.rowing_experience ? `Rowing: ${profile.rowing_experience}` : null,
    ].filter(Boolean).join(', ')

    const equipmentStr = profile.equipment_list?.length > 0
        ? profile.equipment_list.join(', ')
        : 'Unknown / minimal'

    // Dated, so a return-from-layoff note written weeks ago doesn't read as today.
    const injuryStr = formatInjuries(injuries, now) ?? 'None'

    // Same rendering as the weekly programming prompt — the head coach sets the
    // block's load and previously planned it without seeing current training.
    const recentTrainingStr = formatRecentTraining(recentTraining, now) ?? 'No recent training data'

    // The 5/3/1 loads are computed from these stored maxes, not from benchmarks.
    // Without them the head coach guessed ("85% of benchmarks") at a number the
    // athlete had already reset.
    const trainingMaxes = (profile.training_maxes ?? {}) as Record<string, { trainingMaxKg?: number }>
    const trainingMaxStr = MAIN_LIFTS
        .filter(k => trainingMaxes[k]?.trainingMaxKg != null)
        .map(k => `${k.replace(/_/g, ' ')}: ${trainingMaxes[k].trainingMaxKg} kg`)
        .join(', ') || 'None stored — coaches will use estimation'

    const benchmarkStr = benchmarks.length > 0
        ? benchmarks.map(b => `${b.benchmark_name}: ${b.value} ${b.unit}`).join(', ')
        : 'No benchmarks — coaches will use estimation'

    // Carryover sections from sub-project D (only present when wizard wired the data through)
    const carryoverSections: string[] = []

    // 1. Last block's actuals
    if (ctx.latestBlockRetrospective) {
        const r = ctx.latestBlockRetrospective
        const byDomain = Object.entries(r.adherence.byCoachDomain)
            .map(([coachDomain, d]) => `  - ${coachDomain}: ${d.completed}/${d.prescribed} (${d.pct}%)`)
            .join('\n')
        // Execution quality and per-lift recalibrations are the performance
        // evidence; without them the coach saw only adherence counts and fell
        // back on older injury text to judge the athlete's state.
        const execution = Object.entries(r.executionQuality?.byCoachDomain ?? {})
            .filter(([, e]) => e.sessionsWithDeltas > 0)
            .map(([coachDomain, e]) => {
                const c = e.classificationCounts
                const sign = e.meanDeltaPct > 0 ? '+' : ''
                return `  - ${coachDomain}: ${e.sessionsWithDeltas} sessions, mean ${sign}${e.meanDeltaPct}% vs prescription (over ${c.over} / on ${c.on} / under ${c.under} sets)`
            })
            .join('\n')
        // Chronological, one entry per distinct change: a per-lift first→last
        // rollup hid progress whenever a later entry started from a lower max.
        const recalStr = [...new Set(r.recalibrations
            .map(rc => `${rc.exerciseName} ${rc.fromKg}→${rc.toKg} kg (${rc.occurredAt.slice(0, 10)})`))]
            .join(', ')
        carryoverSections.push(`── LAST BLOCK'S ACTUALS ──
Block: ${r.block.name}
Dates: ${r.block.startDate} → ${r.block.endDate} (${r.block.weekCount} weeks)
Adherence: ${r.adherence.overall.completed}/${r.adherence.overall.prescribed} (${r.adherence.overall.pct}%)
By coach domain:
${byDomain || '  (none)'}
Execution vs prescription:
${execution || '  (no logged sets)'}
Training-max recalibrations: ${recalStr || 'none'}
Interventions: ${r.interventions.length}
Missed sessions: ${r.missedSessions.length}

The athlete has completed this block. It is more recent than any injury or recent-training entry recorded before ${r.block.endDate}: where they disagree, this block describes the athlete's current state — do not plan a return-to-training or re-introduction phase on the strength of older notes. Use this to inform domain emphasis and load — what worked, what didn't.`)
    }

    // 1b. Off-programme work. The retrospective above counts prescribed sessions only
    // (it reads by microcycle), so this is the part of the athlete's real load it
    // cannot show. Set for first blocks too, which have no retrospective.
    const offProgramme = formatRecentBlankSessions(ctx.recentBlankSessions ?? [], now, 'block')
    if (offProgramme) carryoverSections.push(offProgramme.trimEnd())

    // 2. Athlete's stated reality (from reality-check) — only when the wizard didn't
    // capture availability itself; the wizard prefills from these notes, so its
    // carryover is the newer answer.
    if (ctx.pendingPlannerNotes?.availability && !aiCtx?.carryover) {
        const a = ctx.pendingPlannerNotes.availability
        const effective = a.sessionMinutes - a.warmupMinutes - a.cooldownMinutes
        const free = ctx.pendingPlannerNotes.freeText
        carryoverSections.push(`── ATHLETE'S STATED REALITY (from reality-check) ──
Days/week: ${a.daysPerWeek}
Session length: ${a.sessionMinutes} min (warmup ${a.warmupMinutes}, cooldown ${a.cooldownMinutes})
Effective work time per session: ${effective} min
${free ? `Free text: ${free}` : ''}

Treat these as authoritative. Total weekly load budget is ${a.daysPerWeek * effective} effective minutes. Plan within this budget. If the free text mentions equipment or modality preferences (e.g. "no barbell", "calisthenics-focused", "swim instead of run", "open water access"), treat those as overrides to the profile-level equipment list and methodology preferences for this block.`)
    }

    // 3. Athlete's availability (from the wizard's AvailabilityForm via ai_context_json.carryover).
    // Used in both modes: gating this on first-block meant a post-block wizard's
    // days, session length and notes never reached the head coach.
    if (aiCtx?.carryover) {
        const c = aiCtx.carryover
        const effective = c.sessionMinutes - c.warmupMinutes - c.cooldownMinutes
        carryoverSections.push(`── ATHLETE'S AVAILABILITY ──
Days/week: ${c.daysPerWeek}
Session length: ${c.sessionMinutes} min (warmup ${c.warmupMinutes}, cooldown ${c.cooldownMinutes})
Effective work time per session: ${effective} min
${c.freeText ? `Free text: ${c.freeText}` : ''}

Treat these as authoritative. Total weekly load budget is ${c.daysPerWeek * effective} effective minutes. Plan within this budget. If the free text mentions equipment or modality preferences (e.g. "no barbell", "calisthenics-focused", "swim instead of run", "open water access"), treat those as overrides to the profile-level equipment list and methodology preferences for this block.`)
    }

    // 4. Athlete's requested emphasis (always present when archetype is in ai_context_json)
    if (aiCtx?.archetype && requestedCounts) {
        const distrib = Object.entries(requestedCounts)
            .map(([coach, n]) => `  - ${coach}: ${n} sessions/week`)
            .join('\n')
        carryoverSections.push(`── ATHLETE'S REQUESTED EMPHASIS ──
Archetype: ${aiCtx.archetype}
Per-coach session count request:
${distrib}

This is the athlete's choice for this block and it outranks standing profile preferences. Match these counts. Drop a coach by 1 session only if the weekly time budget cannot fit the request, and say so in strategyRationale. A coach requested at 0 stays at 0.`)
    }

    const carryoverBlock = carryoverSections.length > 0
        ? `\n\n${carryoverSections.join('\n\n')}\n`
        : ''

    return `DESIGN MESOCYCLE STRATEGY

── ATHLETE PROFILE ──
Age: ${profile.age ?? '?'} | Sex: ${profile.sex ?? '?'} | Weight: ${profile.bodyweight_kg ?? '?'} kg
Experience: ${experienceStr}
Goal Archetype: ${profile.goal_archetype ?? 'hybrid_fitness'}
Body Comp Goal: ${profile.body_comp_goal ?? 'no preference'}

── COACHING TEAM (ranked for this block) ──
${teamStr}

── BLOCK ──
Length: ${ctx.totalWeeks} weeks — totalWeeks and weeklyEmphasis must cover exactly weeks 1-${ctx.totalWeeks}; week ${ctx.totalWeeks} is the deload.

── SCHEDULE ──
Available Days: ${profile.available_days}/week
Session Duration: ${profile.session_duration_minutes} minutes
Two-a-days: ${profile.two_a_day ?? 'no'}

── EQUIPMENT ──
Environment: ${profile.primary_training_environment ?? 'Unknown'}
Equipment: ${equipmentStr}

── METHODOLOGY PREFERENCES ──
Strength: ${profile.strength_methodology ?? 'ai_decides'}
Hypertrophy: ${profile.hypertrophy_methodology ?? 'ai_decides'}
Endurance: ${profile.endurance_methodology ?? 'ai_decides'}

── LIFESTYLE ──
Work Type: ${profile.work_type ?? 'Unknown'}
Stress Level: ${profile.stress_level ?? 'Unknown'}
Travel Frequency: ${profile.travel_frequency ?? 'Unknown'}

── INJURIES ──
${injuryStr}

── RECENT TRAINING ──
${recentTrainingStr}

── CURRENT TRAINING MAXES ──
${trainingMaxStr}
These are already set for this athlete's current state. Lifting loads are computed from them — do not discount or re-derive them in your directives.

── KNOWN BENCHMARKS ──
${benchmarkStr}
${carryoverBlock}
Design a mesocycle strategy for this athlete. Allocate sessions and recovery budget based on the athlete's requested emphasis and the block ranking. Return ONLY the JSON matching the schema.`
}

// ─── Adjustment Directive (Pipeline B Step 3) ───────────────────────────────

export function buildAdjustmentDirectiveSystemPrompt(): string {
    return `${HEAD_COACH_IDENTITY}

YOUR ROLE IN THIS INTERACTION: ADJUSTMENT COORDINATOR.

The Recovery Coach has reviewed last week's training data and flagged concerns. Your job is to issue targeted modification orders to the affected domain coaches.

CRITICAL RULES:
1. PRESERVE PROGRAM CONTINUITY. Modifications adjust intensity/volume, they do NOT rewrite programs.
2. Only modify the coaches that need changing. If the issue is "legs are fatigued," only the Strength Coach's lower body session needs adjustment — don't touch Endurance Coach's rowing session.
3. Modifications should be SPECIFIC: "Reduce squat working weight by 10%, keep exercises the same" NOT "redesign the lower body session."
4. If triggerDeload is true, ALL coaches get a deload modification (reduce volume by 40%, intensity by 20%).
5. Respect priority ranking — higher-priority coaches should be protected. If something has to give, reduce the lower-priority domain first.

RESPONSE SCHEMA:
${ADJUSTMENT_DIRECTIVE_SCHEMA_TEXT}

${JSON_RESPONSE_RULES}`
}

export function buildAdjustmentDirectiveUserPrompt(
    recovery: RecoveryAssessmentValidated,
    nextWeekSessions: Array<{ coach: string; sessionName: string; exercises?: string[] }>,
    coachingTeam: CoachingTeamEntry[],
    weekNumber: number
): string {
    const teamStr = coachingTeam
        .sort((a, b) => a.priority - b.priority)
        .map(t => `  ${t.priority}. ${t.coach}`)
        .join('\n')

    const sessionsStr = nextWeekSessions
        .map(s => `  [${s.coach}] ${s.sessionName}${s.exercises ? ': ' + s.exercises.join(', ') : ''}`)
        .join('\n')

    const recommendationsStr = recovery.recommendations
        ? recovery.recommendations
            .map(r => `  - ${r.targetDomain}: ${r.type} — ${r.description}${r.magnitude ? ` (${r.magnitude}%)` : ''}`)
            .join('\n')
        : '  (none)'

    return `ISSUE ADJUSTMENT DIRECTIVE — Week ${weekNumber}

── RECOVERY ASSESSMENT ──
Status: ${recovery.status}
Rationale: ${recovery.rationale}
Trigger Deload: ${recovery.triggerDeload}

Signals:
  RIR Deviation: ${recovery.signals.avgRirDeviation.toFixed(2)}
  RPE Spikes: ${recovery.signals.rpeSpikes.length > 0 ? recovery.signals.rpeSpikes.join(', ') : 'None'}
  Missed Sessions: ${recovery.signals.missedSessions}
  Completion Rate: ${(recovery.signals.completionRate * 100).toFixed(0)}%
  High Fatigue Event: ${recovery.signals.hadHighFatigueEvent}

Recommendations from Recovery Coach:
${recommendationsStr}

── COACHING TEAM (priority order) ──
${teamStr}

── NEXT WEEK'S PRE-PROGRAMMED SESSIONS ──
${sessionsStr}

Issue targeted modification orders for the affected coaches. Preserve program continuity — modify intensity/volume, do NOT rewrite sessions. Return ONLY the JSON matching the schema.`
}
