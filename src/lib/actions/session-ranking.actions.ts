'use server'

/**
 * Persists AI session scores. Best-effort by design: the workout is already saved
 * before this runs, so nothing here touches `workouts`, and every failure comes
 * back as a result for SessionRankingCard to offer a retry.
 */

import { createClient } from '@/lib/supabase/server'
import { loadRankingContext, scoreSession } from '@/lib/ai/session-ranking'
import type { ActionResult } from '@/lib/types/training.types'

export interface SessionRankingView {
    score: number
    verdict: string
    weekFit: string | null
    rankedAt: string
}

export async function getSessionRanking(workoutId: string): Promise<ActionResult<SessionRankingView | null>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    const { data, error } = await supabase
        .from('session_assessments')
        .select('score, verdict, week_fit, ranked_at')
        .eq('workout_id', workoutId)
        .eq('user_id', user.id)
        .maybeSingle()

    if (error) return { success: false, error: error.message }
    if (!data || data.score == null || !data.verdict || !data.ranked_at) {
        return { success: true, data: null }
    }
    return {
        success: true,
        data: { score: data.score, verdict: data.verdict, weekFit: data.week_fit, rankedAt: data.ranked_at },
    }
}

/**
 * Scores a finished session and stores it. Also the retry entry point: the upsert
 * on `workout_id` (UNIQUE since migration 010) overwrites nothing but ranking
 * columns, so a retry cannot duplicate or disturb an existing assessment.
 */
export async function rankSession(workoutId: string): Promise<ActionResult<SessionRankingView>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    let scored: Awaited<ReturnType<typeof scoreSession>>
    try {
        const ctx = await loadRankingContext(supabase, user.id, workoutId)
        scored = await scoreSession(ctx)
    } catch (err) {
        console.error('[rankSession]', err)
        return { success: false, error: err instanceof Error ? err.message : 'Could not score this session' }
    }
    if (!scored.success) return { success: false, error: scored.error }

    const rankedAt = new Date().toISOString()
    const { error } = await supabase
        .from('session_assessments')
        .upsert(
            {
                workout_id: workoutId,
                user_id: user.id,
                score: scored.data.score,
                verdict: scored.data.verdict,
                week_fit: scored.data.weekFit,
                ranked_at: rankedAt,
                ranking_model: scored.data.model,
            },
            { onConflict: 'workout_id' },
        )
    if (error) {
        console.error('[rankSession] save failed', error)
        return { success: false, error: error.message }
    }

    return {
        success: true,
        data: {
            score: scored.data.score,
            verdict: scored.data.verdict,
            weekFit: scored.data.weekFit,
            rankedAt,
        },
    }
}
