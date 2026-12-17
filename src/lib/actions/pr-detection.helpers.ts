import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * True when `weightKg` beats every previously logged weight for this exact
 * exercise_name. First logged weight counts as a PR. Bodyweight sets (null or 0)
 * never do: there is no load to compare, and `is_pr` readers filter on weight.
 * Train passes a lift's name with its aliases, and the weight must beat them all.
 *
 * A failed read is logged and returns null, so that a caller can leave a badge alone.
 *
 * Train saves over a set that is already stored, so it passes that set's id in
 * `exceptSetIds`: the set is not compared with itself, and a weight that did not move
 * (0 reps) is not a best to beat. `loggedUpTo` keeps later sets out when a set is
 * judged again after the event.
 */
export async function judgeWeightPR(
    supabase: SupabaseClient,
    userId: string,
    exerciseName: string | string[],
    weightKg: number | null,
    exceptSetIds?: string | string[],
    loggedUpTo?: string,
): Promise<boolean | null> {
    if (weightKg == null || weightKg <= 0) return false

    let history = supabase
        .from('exercise_sets')
        .select('actual_weight_kg')
        .eq('user_id', userId)
        .not('actual_weight_kg', 'is', null)
    history = Array.isArray(exerciseName)
        ? history.in('exercise_name', exerciseName)
        : history.eq('exercise_name', exerciseName)
    if (exceptSetIds !== undefined) {
        history = history.gte('actual_reps', 1)
        for (const id of [exceptSetIds].flat()) history = history.neq('id', id)
    }
    if (loggedUpTo !== undefined) history = history.lte('logged_at', loggedUpTo)

    const { data, error } = await history
        .order('actual_weight_kg', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[judgeWeightPR] read failed', error)
        return null
    }
    return data ? weightKg > (data.actual_weight_kg ?? 0) : true
}

/**
 * judgeWeightPR for a set that is being saved. A failed read counts as no rather than
 * blocking the athlete's set: the set matters more than the badge.
 */
export async function isWeightPR(...args: Parameters<typeof judgeWeightPR>): Promise<boolean> {
    return (await judgeWeightPR(...args)) ?? false
}
