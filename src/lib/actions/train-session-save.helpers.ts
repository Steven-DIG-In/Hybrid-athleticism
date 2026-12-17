/**
 * Saving what a Train session did: its result through the train_save_result database function,
 * and the bests of sets that changed. Server code: no component may import it.
 */

import { revalidatePath } from 'next/cache'
import type { ActionResult } from '@/lib/types/training.types'
import type { ExerciseSet, Json } from '@/lib/types/database.types'
import { getProgram, liftNames } from '@/lib/train/catalogue'
import { programStateSchema } from '@/lib/train/format'
import { advance } from '@/lib/train/runner'
import { judgeWeightPR } from './pr-detection.helpers'
import type { Ctx } from './train-db.helpers'
import { dbFail, fail } from './train-programs.helpers'
import type { LoadedSession } from './train-session-reads.helpers'
import { outcomeFrom, type TrainSessionInput } from './train-sessions.helpers'

export function refreshAfterResult() {
    revalidatePath('/train')
    revalidatePath('/data')
    revalidatePath('/dashboard')
}

/** `duration_minutes` is for lifting only: a row takes its minutes from the log saved with it. */
export type Completion = { completed_at: string; completed_date: string; duration_minutes: number | null }

/**
 * Works out what the session did to the program and saves it in one step. `on` is the day the
 * program counts it on. The answer to show is storedReasons, not anything worked out here.
 */
export async function saveResult(
    ctx: Ctx,
    session: LoadedSession,
    args: {
        input: TrainSessionInput
        /** The sets as they count, saved or about to be. */
        sets: ExerciseSet[]
        changes: { id: string; reps: number; weight_kg: number }[]
        on: string
        /** Given when finishing; a correction keeps when the session was done. */
        completion: Completion | null
    },
): Promise<ActionResult<null>> {
    const { row, rx, workout, enrolment } = session
    const def = getProgram(enrolment.program_key, enrolment.program_version)
    if (!def) return dbFail('enrolment not found')
    const outcome = outcomeFrom(rx, args.input, args.sets)
    if (!outcome.ok) return fail(outcome.error)
    const after = advance(def, programStateSchema.parse(row.state_before), rx, outcome.result, args.on)

    const { error } = await ctx.supabase.rpc('train_save_result', {
        p_workout_id: workout.id,
        p_mode: args.completion ? 'finish' : 'correct',
        p_sets: args.changes,
        p_cardio: outcome.cardio,
        p_outcome: outcome.result as unknown as Json,
        p_state_after: after.state as unknown as Json,
        p_reasons: after.reasons,
        p_completion: args.completion && {
            ...args.completion,
            duration_minutes: outcome.cardio?.duration_minutes ?? args.completion.duration_minutes,
        },
    })
    if (error) return dbFail(error.message)
    refreshAfterResult()
    return { success: true, data: null }
}

/**
 * Judges every logged set of these exercises in the session again, in set order: each against the
 * sets before it here and what had been lifted elsewhere by then. A changed set can give a badge to
 * another one or take it away. Reads the sets itself, so call it once the change is saved.
 *
 * Returns the badges it could judge, by set id. A badge is not worth an error: a failure is logged
 * and the badge stays as it was.
 */
export async function rejudgeBests(ctx: Ctx, workoutId: string, exercises: string[]): Promise<Record<string, boolean>> {
    const judged = await Promise.all([...new Set(exercises)].map(name =>
        rejudgeExercise(ctx, workoutId, name).catch(e => {
            console.error(`Train: could not judge the bests of ${name}:`, e)
            return {}
        }),
    ))
    return Object.assign({}, ...judged)
}

async function rejudgeExercise(ctx: Ctx, workoutId: string, exercise: string): Promise<Record<string, boolean>> {
    const { data, error } = await ctx.supabase
        .from('exercise_sets')
        .select('id, actual_reps, actual_weight_kg, logged_at, is_pr')
        .eq('workout_id', workoutId)
        .eq('user_id', ctx.userId)
        .eq('exercise_name', exercise)
        .not('logged_at', 'is', null)
        .order('set_number', { ascending: true })
    if (error) {
        console.error(`Train: could not read the sets of ${exercise} to judge the bests:`, error)
        return {}
    }

    const sets = data ?? []
    const ids = sets.map(s => s.id)
    let heaviest = 0
    const judged = await Promise.all(sets.map(async (set): Promise<[string, boolean][]> => {
        const weight = (set.actual_reps ?? 0) > 0 ? set.actual_weight_kg ?? 0 : 0
        const beatsSession = weight > heaviest
        heaviest = Math.max(heaviest, weight)
        const isPr =
            beatsSession &&
            (await judgeWeightPR(ctx.supabase, ctx.userId, liftNames(exercise), weight, ids, set.logged_at ?? undefined))
        if (isPr === null) return [] // the read failed, and was logged
        if (isPr !== (set.is_pr === true)) {
            const { error: writeError } = await ctx.supabase
                .from('exercise_sets')
                .update({ is_pr: isPr })
                .eq('id', set.id)
                .eq('workout_id', workoutId)
                .eq('user_id', ctx.userId)
            if (writeError) {
                console.error(`Train: could not update the best on set ${set.id}:`, writeError)
                return []
            }
        }
        return [[set.id, isPr]]
    }))
    return Object.fromEntries(judged.flat())
}
