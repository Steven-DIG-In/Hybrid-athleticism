/**
 * Loads finished blank sessions for coach context, by date: they have no
 * microcycle, so every microcycle-scoped read skips them.
 */

import { createClient } from '@/lib/supabase/server'
import type { RecentBlankSession } from '@/lib/ai/prompts/athlete-history'

const MS_PER_DAY = 86_400_000

/** How far back a new block's strategy looks, at most. */
const BLOCK_LOOKBACK_DAYS = 8 * 7

/**
 * Most sessions one read returns. The prompt shows far fewer (see
 * MAX_BLANK_SESSIONS_SHOWN); this only bounds the query, and a read that hits it says so.
 */
export const MAX_BLANK_SESSIONS_FETCHED = 100

/** YYYY-MM-DD, `days` before the UTC date of `anchor`. UTC arithmetic: local-time stepping shifts across DST. */
function utcDateDaysBefore(anchor: Date, days: number): string {
    return new Date(anchor.getTime() - days * MS_PER_DAY).toISOString().slice(0, 10)
}

/** Start of the week before `weekStart` (or before today), as YYYY-MM-DD. */
export function blankSessionsSince(weekStart: string | null | undefined, now: Date = new Date()): string {
    const anchor = weekStart ? new Date(`${weekStart}T00:00:00.000Z`) : now
    return utcDateDaysBefore(anchor, 7)
}

/**
 * Where a new block's strategy starts reading: the previous block's start, never
 * more than eight weeks before today, and eight weeks before today when there is
 * no previous block. A week is too short here: the block starts today, and the
 * block retrospective only counts microcycle sessions, so blank work appears
 * nowhere else.
 *
 * @param previousBlockStart YYYY-MM-DD
 */
export function blankSessionsSinceBlockStart(
    previousBlockStart: string | null | undefined,
    now: Date = new Date(),
): string {
    const floor = utcDateDaysBefore(now, BLOCK_LOOKBACK_DAYS)
    return previousBlockStart && previousBlockStart > floor ? previousBlockStart : floor
}

interface SetRow {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
}

function summarizeMovements(sets: SetRow[]): RecentBlankSession['movements'] {
    const byName = new Map<string, RecentBlankSession['movements'][number]>()
    for (const s of sets) {
        if (s.actual_reps == null) continue
        const held = byName.get(s.exercise_name) ?? { name: s.exercise_name, sets: 0, topWeightKg: null, totalReps: 0 }
        held.sets += 1
        held.totalReps += s.actual_reps
        if (s.actual_weight_kg && s.actual_weight_kg > (held.topWeightKg ?? 0)) held.topWeightKg = s.actual_weight_kg
        byName.set(s.exercise_name, held)
    }
    return [...byName.values()]
}

/**
 * Best-effort, like the recent-metcon read in generate-pool: any failure, including
 * a thrown one, logs and returns none, because missing colour must not block a
 * week's generation. A failed score read keeps the sessions and drops only the scores.
 *
 * @param since YYYY-MM-DD, inclusive, compared to scheduled_date
 */
export async function loadRecentBlankSessions(userId: string, since: string): Promise<RecentBlankSession[]> {
    try {
        const supabase = await createClient()

        const { data, error, count } = await supabase
            .from('workouts')
            .select(
                'id, name, modality, scheduled_date, actual_duration_minutes, exercise_sets (exercise_name, actual_reps, actual_weight_kg), cardio_logs (distance_km, avg_heart_rate_bpm, perceived_effort_rpe)',
                { count: 'exact' },
            )
            .eq('user_id', userId)
            .eq('source', 'blank')
            .eq('is_completed', true)
            .gte('scheduled_date', since)
            .order('scheduled_date', { ascending: false })
            .limit(MAX_BLANK_SESSIONS_FETCHED)

        if (error) {
            console.error('[loadRecentBlankSessions] read failed', error)
            return []
        }

        const rows = data ?? []
        if (rows.length === 0) return []
        if (count != null && count > rows.length) {
            console.warn(`[loadRecentBlankSessions] ${count - rows.length} older sessions beyond the ${MAX_BLANK_SESSIONS_FETCHED}-row read limit were not loaded`)
        }

        const { data: scores, error: scoreErr } = await supabase
            .from('session_assessments')
            .select('workout_id, score')
            .in('workout_id', rows.map(r => r.id))
            .eq('user_id', userId)
        if (scoreErr) console.error('[loadRecentBlankSessions] score read failed', scoreErr)
        const scoreOf = new Map((scores ?? []).map(s => [s.workout_id, s.score]))

        return rows.map(r => {
            const log = (r.cardio_logs ?? [])[0]
            return {
                date: r.scheduled_date,
                name: r.name,
                modality: r.modality,
                durationMinutes: r.actual_duration_minutes,
                movements: summarizeMovements(r.exercise_sets ?? []),
                cardio: log
                    ? {
                        distanceKm: log.distance_km != null ? Number(log.distance_km) : null,
                        avgHeartRateBpm: log.avg_heart_rate_bpm,
                        rpe: log.perceived_effort_rpe != null ? Number(log.perceived_effort_rpe) : null,
                    }
                    : null,
                score: scoreOf.get(r.id) ?? null,
            }
        })
    } catch (err) {
        console.error('[loadRecentBlankSessions] failed', err)
        return []
    }
}
