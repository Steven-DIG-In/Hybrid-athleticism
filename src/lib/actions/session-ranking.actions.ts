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

type Supabase = Awaited<ReturnType<typeof createClient>>

async function readRanking(
    supabase: Supabase,
    userId: string,
    workoutId: string,
): Promise<ActionResult<SessionRankingView | null>> {
    const { data, error } = await supabase
        .from('session_assessments')
        .select('score, verdict, week_fit, ranked_at')
        .eq('workout_id', workoutId)
        .eq('user_id', userId)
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

export async function getSessionRanking(workoutId: string): Promise<ActionResult<SessionRankingView | null>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }
    return readRanking(supabase, user.id, workoutId)
}

/**
 * Get-or-rank. The automatic path returns a stored score untouched: Back to ?rank=1
 * remounts the card from a cached payload with no score in it, and that must not spend
 * a model call or replace the score the athlete saw. If the check cannot be read it
 * stops there, so nothing is spent on a guess. Only `force`, the card's button, scores
 * again. The upsert on `workout_id` (UNIQUE since migration 010) overwrites nothing but
 * ranking columns, so a retry cannot duplicate or disturb an existing assessment.
 */
export async function rankSession(
    workoutId: string,
    { force = false }: { force?: boolean } = {},
): Promise<ActionResult<SessionRankingView>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    if (!force) {
        const stored = await readRanking(supabase, user.id, workoutId)
        if (!stored.success) return stored
        if (stored.data) return { success: true, data: stored.data }
    }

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
