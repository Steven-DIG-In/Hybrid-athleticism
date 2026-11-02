/**
 * Prompt for scoring one off-programme session against the athlete's own history.
 *
 * States intent only, no sample verdicts: literal examples in a directive get
 * reproduced (the 2026-07-26 conditioning-variety bug). Every history line carries
 * a date so the model never treats old training as current.
 */

export interface RankedSet {
    exerciseName: string
    setNumber: number
    reps: number | null
    weightKg: number | null
    rirActual: number | null
    isPr: boolean
}

export interface RankedCardio {
    sport: string
    durationMinutes: number
    distanceKm: number | null
    avgPaceSecPerKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
    perceivedEffortRpe: number | null
    lapCount: number
}

export interface HistoryLine {
    date: string
    label: string
    detail: string
}

export interface ActiveBlockSummary {
    blockName: string
    goal: string
    weekNumber: number
    totalWeeks: number
    isDeload: boolean
    sessionsThisWeek: number
    completedThisWeek: number
}

export interface RecoverySignals {
    lastSynced: string
    sleepTrend: string
    hrvTrend: string
    restingHrTrend: string
}

export interface RankingContext {
    workoutName: string
    modality: 'LIFTING' | 'CARDIO'
    sessionDate: string
    sets: RankedSet[]
    cardio: RankedCardio | null
    history: HistoryLine[]
    recovery: RecoverySignals | null
    block: ActiveBlockSummary | null
}

export function buildRankingSystemPrompt(): string {
    return `You score a single training session for one athlete, out of 10, against that athlete's own recent history. There is no league table and no comparison with anyone else.

Scoring intent:
- Judge the work done relative to what this athlete has recently done for the same movements or the same modality: load, volume, pace, heart rate cost, and effort reported.
- If the history is thin, say so in the verdict and score conservatively around the middle. Never invent history.
- The history supplied is limited to like-for-like sessions before this one: the same movements for lifting, the same sport for cardio. Nothing after the session date is included, and today's date is given only so you can tell how old the session is.
- Use only the numbers supplied. If a measure is absent, do not guess it. If heart rate is absent, do not comment on heart rate.

Verdict: one or two plain sentences on how the session compares, naming the specific measure that drove the score.

weekFit: one line on how this session sits with the current training week. It must be null when no active block is supplied.

Respond with ONLY a JSON object:
{ "score": integer 1-10, "verdict": string, "weekFit": string or null }`
}

/** m:ss per km. Rounds the whole pace first so 359.6 reads 6:00, never 5:60. */
export function formatPace(secPerKm: number): string {
    const total = Math.round(secPerKm)
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}/km`
}

function setLine(s: RankedSet): string {
    const load = s.weightKg ? `${s.weightKg}kg` : 'bodyweight'
    const rir = s.rirActual != null ? `, RIR ${s.rirActual}` : ''
    return `  ${s.exerciseName} set ${s.setNumber}: ${s.reps ?? '?'} reps @ ${load}${rir}${s.isPr ? ' (heaviest ever for this movement)' : ''}`
}

function cardioLines(c: RankedCardio): string[] {
    return [
        `  Sport: ${c.sport}`,
        `  Duration: ${c.durationMinutes.toFixed(0)} min`,
        `  Distance: ${c.distanceKm != null ? `${c.distanceKm} km` : 'not recorded'}`,
        `  Pace: ${c.avgPaceSecPerKm != null ? formatPace(c.avgPaceSecPerKm) : 'not recorded'}`,
        c.avgHeartRateBpm != null
            ? `  Heart rate: avg ${c.avgHeartRateBpm}, max ${c.maxHeartRateBpm ?? '?'} bpm`
            : '  Heart rate: not recorded in this file',
        `  Reported effort: ${c.perceivedEffortRpe != null ? `RPE ${c.perceivedEffortRpe}/10` : 'not reported'}`,
        `  Laps: ${c.lapCount}`,
    ]
}

export function buildRankingUserPrompt(ctx: RankingContext, now: Date = new Date()): string {
    const body = ctx.modality === 'LIFTING' ? ctx.sets.map(setLine) : ctx.cardio ? cardioLines(ctx.cardio) : []

    const history = ctx.history.length > 0
        ? ctx.history.map(h => `  ${h.date} ${h.label}: ${h.detail}`).join('\n')
        : '  No comparable sessions on record in the 8 weeks before this one.'

    const recovery = ctx.recovery
        ? `Garmin 7-day trends, last synced ${ctx.recovery.lastSynced}: sleep ${ctx.recovery.sleepTrend}, HRV ${ctx.recovery.hrvTrend}, resting HR ${ctx.recovery.restingHrTrend}.`
        : 'No recovery data available.'

    const block = ctx.block
        ? `${ctx.block.blockName} (${ctx.block.goal}), week ${ctx.block.weekNumber} of ${ctx.block.totalWeeks}${ctx.block.isDeload ? ', deload week' : ''}. ${ctx.block.completedThisWeek} of ${ctx.block.sessionsThisWeek} programmed sessions done this week.`
        : 'No active training block. weekFit must be null.'

    return `Today is ${now.toISOString().slice(0, 10)}.

── SESSION (${ctx.sessionDate}) ──
${ctx.workoutName} [${ctx.modality}], off-programme
${body.join('\n')}

── OWN HISTORY, 8 WEEKS BEFORE THIS SESSION ──
${history}

── RECOVERY ──
${recovery}

── CURRENT WEEK ──
${block}`
}
