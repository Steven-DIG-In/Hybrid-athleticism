import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Train sessions share the `workouts` table with the old planner but belong to neither
 * its blocks nor its training maxes. The old actions refuse them with this text.
 */
export const TRAIN_REFUSAL = 'Open this session in Train.'

/**
 * Checked before the first write, so a refused call changes nothing. Returns the error
 * to hand back, or null when the workout may go on. A failed read refuses too: not
 * knowing the source is not a reason to write.
 */
export async function trainRefusal(
    supabase: SupabaseClient,
    userId: string,
    workoutId: string,
): Promise<string | null> {
    const { data, error } = await supabase
        .from('workouts')
        .select('source')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (error) return error.message
    return data?.source === 'train' ? TRAIN_REFUSAL : null
}
