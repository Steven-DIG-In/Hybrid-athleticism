import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * True when `weightKg` beats every previously logged weight for this exact
 * exercise_name. First logged weight counts as a PR. Bodyweight sets (null or 0)
 * never do: there is no load to compare, and `is_pr` readers filter on weight.
 *
 * A failed read returns false rather than blocking the athlete's set: the set
 * matters more than the badge.
 */
export async function isWeightPR(
    supabase: SupabaseClient,
    userId: string,
    exerciseName: string,
    weightKg: number | null,
): Promise<boolean> {
    if (weightKg == null || weightKg <= 0) return false

    const { data, error } = await supabase
        .from('exercise_sets')
        .select('actual_weight_kg')
        .eq('user_id', userId)
        .eq('exercise_name', exerciseName)
        .not('actual_weight_kg', 'is', null)
        .order('actual_weight_kg', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[isWeightPR] read failed', error)
        return false
    }
    return data ? weightKg > (data.actual_weight_kg ?? 0) : true
}
