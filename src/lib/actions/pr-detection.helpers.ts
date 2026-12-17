import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * True when `weightKg` beats every previously logged weight for this exact
 * exercise_name. First logged weight counts as a PR. Bodyweight sets (null or 0)
 * never do: there is no load to compare, and `is_pr` readers filter on weight.
 *
 * A failed read returns false rather than blocking the athlete's set: the set
 * matters more than the badge.
 *
 * Train saves over a set that is already stored, so it passes that set's id as
 * `exceptSetId`: the set is not compared with itself, and a weight that did not move
 * (0 reps) is not a best to beat. `loggedUpTo` keeps later sets out when a set is
 * judged again after the event.
 */
export async function isWeightPR(
    supabase: SupabaseClient,
    userId: string,
    exerciseName: string,
    weightKg: number | null,
    exceptSetId?: string,
    loggedUpTo?: string,
): Promise<boolean> {
    if (weightKg == null || weightKg <= 0) return false

    let history = supabase
        .from('exercise_sets')
        .select('actual_weight_kg')
        .eq('user_id', userId)
        .eq('exercise_name', exerciseName)
        .not('actual_weight_kg', 'is', null)
    if (exceptSetId !== undefined) history = history.neq('id', exceptSetId).gte('actual_reps', 1)
    if (loggedUpTo !== undefined) history = history.lte('logged_at', loggedUpTo)

    const { data, error } = await history
        .order('actual_weight_kg', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[isWeightPR] read failed', error)
        return false
    }
    return data ? weightKg > (data.actual_weight_kg ?? 0) : true
}
