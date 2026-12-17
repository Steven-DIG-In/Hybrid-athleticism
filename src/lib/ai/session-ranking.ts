/**
 * Scores one completed session: build context, call the model, validate.
 * Persistence belongs to session-ranking.actions.ts.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { differenceInCalendarDays, parseISO, subWeeks } from 'date-fns'
import { generateStructuredResponse } from '@/lib/ai/client'
import { SessionRankingSchema, type SessionRanking } from '@/lib/ai/schemas/session-ranking'
import {
    buildRankingSystemPrompt,
    buildRankingUserPrompt,
    formatPace,
    type ActiveBlockSummary,
    type HistoryLine,
    type RankedCardio,
    type RankedSet,
    type RankingContext,
    type RecoverySignals,
} from '@/lib/ai/prompts/session-ranking'
import { garminSevenDayTrends } from '@/lib/analytics/health/garmin-trends'
import type { ActionResult } from '@/lib/types/training.types'

const HISTORY_WEEKS = 8
/** Rows read before the same-sport filter, so deliberately larger than the history a prompt shows. */
const CARDIO_HISTORY_LIMIT = 100
/** Garmin trends are a rolling 7 days from now; they only describe the session if synced near its date. */
const RECOVERY_TOLERANCE_DAYS = 2
/** Single call on a page capped at 60s: one schema retry, no more. */
const RANKING_MAX_RETRIES = 1
const RANKING_MAX_TOKENS = 600

interface SetRow {
    workout_id: string
    exercise_name: string
    set_number: number
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
    is_pr: boolean | null
    logged_at: string | null
}

const NOTHING_LOGGED = 'Nothing logged for this session, so there is nothing to score'

interface RawActivity {
    sport?: unknown
    laps?: unknown
}

function rawOf(json: unknown): RawActivity {
    return json != null && typeof json === 'object' ? (json as RawActivity) : {}
}

function sportOf(raw: RawActivity): string | null {
    return typeof raw.sport === 'string' && raw.sport !== '' ? raw.sport : null
}

function summarizeSets(rows: SetRow[]): HistoryLine[] {
    const groups = new Map<string, SetRow[]>()
    for (const r of rows) {
        if (!r.logged_at) continue
        const key = `${r.logged_at.slice(0, 10)}|${r.exercise_name}`
        groups.set(key, [...(groups.get(key) ?? []), r])
    }
    return [...groups.entries()]
        .map(([key, sets]) => {
            const [date, label] = key.split('|')
            const top = Math.max(...sets.map(s => s.actual_weight_kg ?? 0))
            const reps = sets.reduce((a, s) => a + (s.actual_reps ?? 0), 0)
            const load = top > 0 ? `top ${top}kg` : 'bodyweight'
            return { date, label, detail: `${sets.length} sets, ${reps} total reps, ${load}` }
        })
        .sort((a, b) => b.date.localeCompare(a.date))
}

async function loadBlockSummary(
    supabase: SupabaseClient,
    userId: string,
    sessionDate: string,
): Promise<ActiveBlockSummary | null> {
    const { data: block, error } = await supabase
        .from('mesocycles')
        .select('id, name, goal, week_count')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle()
    if (error) throw new Error(`Could not read active block: ${error.message}`)
    if (!block) return null

    const { data: week, error: weekErr } = await supabase
        .from('microcycles')
        .select('week_number, is_deload')
        .eq('mesocycle_id', block.id)
        .eq('user_id', userId)
        .lte('start_date', sessionDate)
        .gte('end_date', sessionDate)
        .maybeSingle()
    if (weekErr) throw new Error(`Could not read current week: ${weekErr.message}`)
    // The block is active but this session falls outside it (an old .fit upload):
    // there is no week for it to fit.
    if (!week) return null

    const { data: sessions, error: invErr } = await supabase
        .from('session_inventory')
        .select('status')
        .eq('mesocycle_id', block.id)
        .eq('week_number', week.week_number)
        .eq('user_id', userId)
    if (invErr) throw new Error(`Could not read week sessions: ${invErr.message}`)

    return {
        blockName: block.name,
        goal: block.goal,
        weekNumber: week.week_number,
        totalWeeks: block.week_count,
        isDeload: week.is_deload,
        sessionsThisWeek: sessions?.length ?? 0,
        // Never completed_at: it is null on older rows (see CLAUDE.md gotchas).
        completedThisWeek: (sessions ?? []).filter(s => s.status === 'completed').length,
    }
}

/**
 * garminSevenDayTrends is always the 7 days up to now. For a back-dated session
 * those trends describe a different week, so they are dropped unless they were
 * last synced within a couple of days of the session.
 */
async function loadRecovery(userId: string, sessionDate: string): Promise<RecoverySignals | null> {
    try {
        const t = await garminSevenDayTrends(userId)
        if (!t.last_synced) return null
        const gap = Math.abs(differenceInCalendarDays(parseISO(t.last_synced), parseISO(sessionDate)))
        if (Number.isNaN(gap) || gap > RECOVERY_TOLERANCE_DAYS) return null
        return {
            lastSynced: t.last_synced,
            sleepTrend: t.sleep_trend,
            hrvTrend: t.hrv_trend,
            restingHrTrend: t.rhr_trend,
        }
    } catch (err) {
        console.error('[session-ranking] recovery read failed', err)
        return null
    }
}

export async function loadRankingContext(
    supabase: SupabaseClient,
    userId: string,
    workoutId: string,
): Promise<RankingContext> {
    const { data: workout, error } = await supabase
        .from('workouts')
        .select('id, name, modality, scheduled_date, is_completed, source')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (error) throw new Error(`Could not read session: ${error.message}`)
    if (!workout) throw new Error('Session not found')
    // Scored against "off-programme" in the prompt, so a programmed session must never get here.
    if (workout.source !== 'blank') throw new Error('Only off-programme sessions can be ranked')
    if (!workout.is_completed) throw new Error('Session is not finished')
    if (workout.modality !== 'LIFTING' && workout.modality !== 'CARDIO') {
        throw new Error(`Cannot rank a ${workout.modality} session`)
    }

    // History is the 8 weeks up to the end of the session's own date, however long ago that was.
    const since = subWeeks(new Date(`${workout.scheduled_date}T00:00:00.000Z`), HISTORY_WEEKS).toISOString()
    const until = `${workout.scheduled_date}T23:59:59.999Z`
    let sets: RankedSet[] = []
    let cardio: RankedCardio | null = null
    let history: HistoryLine[] = []

    if (workout.modality === 'LIFTING') {
        const { data: rows, error: setErr } = await supabase
            .from('exercise_sets')
            .select('workout_id, exercise_name, set_number, actual_reps, actual_weight_kg, rir_actual, is_pr, logged_at')
            .eq('workout_id', workoutId)
            .eq('user_id', userId)
            .order('logged_at', { ascending: true })
        if (setErr) throw new Error(`Could not read sets: ${setErr.message}`)

        sets = (rows ?? []).map(r => ({
            exerciseName: r.exercise_name,
            setNumber: r.set_number,
            reps: r.actual_reps,
            weightKg: r.actual_weight_kg,
            rirActual: r.rir_actual,
            isPr: r.is_pr === true,
        }))
        if (sets.length === 0) throw new Error(NOTHING_LOGGED)

        const names = [...new Set(sets.map(s => s.exerciseName))]
        const { data: past, error: pastErr } = await supabase
            .from('exercise_sets')
            .select('workout_id, exercise_name, set_number, actual_reps, actual_weight_kg, rir_actual, is_pr, logged_at, workouts!inner(source)')
            .eq('user_id', userId)
            // Train work is its own programme: it is not this athlete's off-programme history,
            // and filtering here keeps it from using up the row limit.
            .neq('workouts.source', 'train')
            .in('exercise_name', names)
            .neq('workout_id', workoutId)
            .not('actual_reps', 'is', null)
            .gte('logged_at', since)
            .lte('logged_at', until)
            .order('logged_at', { ascending: false })
            .limit(500)
        if (pastErr) throw new Error(`Could not read history: ${pastErr.message}`)

        history = summarizeSets((past ?? []) as SetRow[])
    } else {
        const { data: log, error: logErr } = await supabase
            .from('cardio_logs')
            .select('duration_minutes, distance_km, avg_pace_sec_per_km, avg_heart_rate_bpm, max_heart_rate_bpm, perceived_effort_rpe, raw_data_json')
            .eq('workout_id', workoutId)
            .eq('user_id', userId)
            .maybeSingle()
        if (logErr) throw new Error(`Could not read cardio log: ${logErr.message}`)
        if (!log) throw new Error(NOTHING_LOGGED)
        const raw = rawOf(log.raw_data_json)
        const sport = sportOf(raw) ?? 'cardio'
        cardio = {
            sport,
            durationMinutes: Number(log.duration_minutes),
            distanceKm: log.distance_km != null ? Number(log.distance_km) : null,
            avgPaceSecPerKm: log.avg_pace_sec_per_km != null ? Number(log.avg_pace_sec_per_km) : null,
            avgHeartRateBpm: log.avg_heart_rate_bpm,
            maxHeartRateBpm: log.max_heart_rate_bpm,
            perceivedEffortRpe: log.perceived_effort_rpe != null ? Number(log.perceived_effort_rpe) : null,
            lapCount: Array.isArray(raw.laps) ? raw.laps.length : 0,
        }

        const { data: past, error: pastErr } = await supabase
            .from('cardio_logs')
            .select('logged_at, duration_minutes, distance_km, avg_pace_sec_per_km, avg_heart_rate_bpm, raw_data_json, workouts!inner(source)')
            .eq('user_id', userId)
            .neq('workouts.source', 'train')
            .neq('workout_id', workoutId)
            .gte('logged_at', since)
            .lte('logged_at', until)
            .order('logged_at', { ascending: false })
            .limit(CARDIO_HISTORY_LIMIT)
        if (pastErr) throw new Error(`Could not read history: ${pastErr.message}`)

        // Like for like: a ride or a row is not a run. Logs that never recorded a sport
        // (programmed cardio) cannot be matched, so they are left out rather than guessed.
        history = (past ?? [])
            .filter(p => sportOf(rawOf(p.raw_data_json)) === sport)
            .map(p => ({
                date: String(p.logged_at).slice(0, 10),
                label: sport,
                detail: [
                    `${Number(p.duration_minutes).toFixed(0)} min`,
                    p.distance_km != null ? `${Number(p.distance_km)} km` : null,
                    p.avg_pace_sec_per_km != null ? formatPace(Number(p.avg_pace_sec_per_km)) : null,
                    p.avg_heart_rate_bpm != null ? `avg HR ${p.avg_heart_rate_bpm}` : null,
                ].filter(Boolean).join(', '),
            }))
    }

    return {
        workoutName: workout.name,
        modality: workout.modality,
        sessionDate: workout.scheduled_date,
        sets,
        cardio,
        history,
        recovery: await loadRecovery(userId, workout.scheduled_date),
        block: await loadBlockSummary(supabase, userId, workout.scheduled_date),
    }
}

export async function scoreSession(
    ctx: RankingContext,
    now: Date = new Date(),
): Promise<ActionResult<SessionRanking & { model: string }>> {
    const result = await generateStructuredResponse({
        systemPrompt: buildRankingSystemPrompt(),
        userPrompt: buildRankingUserPrompt(ctx, now),
        schema: SessionRankingSchema,
        maxRetries: RANKING_MAX_RETRIES,
        maxTokens: RANKING_MAX_TOKENS,
    })
    if (!result.success) return { success: false, error: result.error }

    return {
        success: true,
        data: {
            ...result.data,
            // Enforced here, not trusted to the prompt: no block means no week to fit.
            weekFit: ctx.block ? result.data.weekFit : null,
            model: result.metadata?.model ?? 'unknown',
        },
    }
}
