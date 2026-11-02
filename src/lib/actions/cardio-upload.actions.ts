'use server'

/**
 * .fit upload, bare or in Garmin's .zip export: validate, parse, dedupe, create the
 * workout and its cardio log.
 * Ranking is triggered by the client after the optional RPE step.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { unwrapFitArchive } from '@/lib/ingestion/fit-archive'
import { FitImportError, parseFitFile, type ParsedActivity } from '@/lib/ingestion/fit-import'
import type { ActionResult } from '@/lib/types/training.types'
import {
    MAX_FIT_BYTES,
    OVERSIZE_MESSAGE,
    buildCardioLogRow,
    buildCardioWorkoutRow,
    summarizeActivity,
    type UploadResult,
} from './cardio-upload.helpers'

const UNIQUE_VIOLATION = '23505'
const DUPLICATE_MESSAGE = 'That file is already uploaded.'

export async function uploadCardioFile(formData: FormData): Promise<UploadResult> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
        return { success: false, error: 'Choose a .fit or .zip file to upload.' }
    }
    if (file.size > MAX_FIT_BYTES) return { success: false, error: OVERSIZE_MESSAGE }

    let activity: ParsedActivity
    try {
        const upload = new Uint8Array(await file.arrayBuffer())
        activity = await parseFitFile(Buffer.from(unwrapFitArchive(upload)))
    } catch (err) {
        if (err instanceof FitImportError) return { success: false, error: err.message }
        console.error('[uploadCardioFile] parse failed', err)
        return { success: false, error: 'Could not read that file.' }
    }

    const { data: existing, error: dupErr } = await supabase
        .from('cardio_logs')
        .select('workout_id')
        .eq('user_id', user.id)
        .eq('source_file_id', activity.fileId)
        .maybeSingle()
    if (dupErr) return { success: false, error: dupErr.message }
    if (existing) {
        return { success: false, error: DUPLICATE_MESSAGE, existingWorkoutId: existing.workout_id }
    }

    const { data: workout, error: workoutErr } = await supabase
        .from('workouts')
        .insert(buildCardioWorkoutRow(activity, user.id))
        .select('id')
        .single()
    if (workoutErr || !workout) {
        return { success: false, error: workoutErr?.message ?? 'Could not save the session' }
    }

    const { error: logErr } = await supabase
        .from('cardio_logs')
        .insert(buildCardioLogRow(activity, user.id, workout.id))

    if (logErr) {
        // A workout with no log is a hollow session. Remove it either way.
        const { error: cleanupErr } = await supabase
            .from('workouts')
            .delete()
            .eq('id', workout.id)
            .eq('user_id', user.id)
        if (cleanupErr) console.error('[uploadCardioFile] cleanup failed', cleanupErr)

        if (logErr.code === UNIQUE_VIOLATION) {
            // Two uploads raced past the read above; the index caught the second.
            const { data: winner } = await supabase
                .from('cardio_logs')
                .select('workout_id')
                .eq('user_id', user.id)
                .eq('source_file_id', activity.fileId)
                .maybeSingle()
            return { success: false, error: DUPLICATE_MESSAGE, existingWorkoutId: winner?.workout_id }
        }
        return { success: false, error: logErr.message }
    }

    revalidatePath('/dashboard')
    revalidatePath('/data')
    return { success: true, data: { workoutId: workout.id, summary: summarizeActivity(activity) } }
}

export async function setCardioEffort(
    workoutId: string,
    rpe: number,
): Promise<ActionResult<null>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) {
        return { success: false, error: 'RPE must be between 1 and 10' }
    }

    const { error } = await supabase
        .from('cardio_logs')
        .update({ perceived_effort_rpe: rpe })
        .eq('workout_id', workoutId)
        .eq('user_id', user.id)

    if (error) return { success: false, error: error.message }
    return { success: true, data: null }
}
