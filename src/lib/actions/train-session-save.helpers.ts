/**
 * Saving what a Train session did: its result through the train_save_result database function,
 * then the bests of corrected sets. Server code: no component may import it.
 */

import { revalidatePath } from 'next/cache'
import type { ActionResult } from '@/lib/types/training.types'
import type { ExerciseSet, Json } from '@/lib/types/database.types'
import { getProgram } from '@/lib/train/catalogue'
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
 * Judges corrected sets again, against what had been lifted by then. Sets first logged in the
 * correction all got the same time, so each leaves out the new ones after it in the session.
 * `changed` is in plan order and carries `logged_at` as it was before the correction.
 * The badge is not worth an error: a failure is logged and the badge stays as it was.
 */
export async function rejudgeBests(ctx: Ctx, workoutId: string, changed: ExerciseSet[]): Promise<void> {
    for (const [i, set] of changed.entries()) {
        try {
            const notYet = changed.slice(i + 1).filter(s => s.logged_at === null).map(s => s.id)
            const isPr =
                (set.actual_reps ?? 0) > 0 &&
                (await judgeWeightPR(
                    ctx.supabase, ctx.userId, set.exercise_name, set.actual_weight_kg,
                    [set.id, ...notYet], set.logged_at ?? undefined,
                ))
            if (isPr === null) continue // the read failed, and was logged
            const { error } = await ctx.supabase
                .from('exercise_sets')
                .update({ is_pr: isPr })
                .eq('id', set.id)
                .eq('workout_id', workoutId)
                .eq('user_id', ctx.userId)
            if (error) throw new Error(error.message)
        } catch (e) {
            console.error(`Train: could not update the best on set ${set.id}:`, e)
        }
    }
}
